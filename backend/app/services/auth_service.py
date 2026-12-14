"""Authentication and Profile management business logic service.

RULE-BE04: All business logic MUST live inside service classes.
RULE-SEC10: Audit logs created for sensitive events (login, register).
"""

import re
import secrets
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import status

from app.core.database import get_database

from app.core.constants import ErrorCode
from app.middleware.error_handler import AppException
from app.repositories.audit_log_repository import AuditLogRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import UserMeResponse, UserRegisterRequest
from app.schemas.profile import ProfileUpdateRequest
from app.utils.email import send_otp_email
from app.utils.security import hash_password, verify_password, create_jwt_token


class AuthService:
    """Authentication and profile manager service."""

    def __init__(self):
        self.user_repo = UserRepository()
        self.audit_repo = AuditLogRepository()

    @staticmethod
    def _generate_otp() -> str:
        """Generate a cryptographically secure 6-digit OTP code (SEC-11)."""
        return str(secrets.randbelow(900000) + 100000)


    async def register(self, request: UserRegisterRequest, ip_address: str | None = None) -> dict:
        """Register a new unverified user and send an OTP code."""
        # Check if email is already taken
        existing_user = await self.user_repo.find_by_email(request.email)
        if existing_user:
            if existing_user.get("is_verified", False):
                raise AppException(
                    code=ErrorCode.EMAIL_ALREADY_EXISTS,
                    message="Institutional email is already registered",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            
            # Unverified account retry: update password, regenerate OTP, and resend
            password_hash = hash_password(request.password)
            otp = self._generate_otp()
            otp_expiry = datetime.now(timezone.utc) + timedelta(minutes=10)
            
            await self.user_repo.update_by_id(
                existing_user["id"],
                {
                    "$set": {
                        "password_hash": password_hash,
                        "otp": otp,
                        "otp_expires_at": otp_expiry,
                        "updatedAt": datetime.now(timezone.utc),
                    }
                }
            )
            
            await send_otp_email(request.email, otp)
            return {"userId": existing_user["id"], "email": request.email}

        password_hash = hash_password(request.password)
        otp = self._generate_otp()
        otp_expiry = datetime.now(timezone.utc) + timedelta(minutes=10)

        user_doc = {
            "email": request.email.lower().strip(),
            "password_hash": password_hash,
            "role": request.role,
            "is_verified": False,
            "is_profile_complete": False,
            "otp": otp,
            "otp_expires_at": otp_expiry,
            "profile": {
                "name": None,
                "department": None,
                "program": None,
                "semester": None,
                "division": None,
                "enrollmentNumber": None,
                "facultyId": None,
                "designation": None,
                "college": None,
                "university": None,
                "profilePhoto": None,
            },
            "createdAt": datetime.now(timezone.utc),
            "updatedAt": datetime.now(timezone.utc),
        }

        user_id = await self.user_repo.insert_one(user_doc)

        # Dispatch OTP
        await send_otp_email(request.email, otp)

        # Log audit trail (RULE-LOG03 / RULE-SEC10)
        await self.audit_repo.log_event(
            user_id=user_id,
            action="USER_REGISTERED",
            entity="users",
            entity_id=user_id,
            ip_address=ip_address,
        )

        return {"userId": user_id, "email": request.email}

    async def verify_otp(self, email: str, otp_code: str, ip_address: str | None = None) -> str:
        """Verify the OTP code, activate account, and return access token."""
        user = await self.user_repo.find_by_email(email)
        if not user:
            raise AppException(
                code=ErrorCode.USER_NOT_FOUND,
                message="User not found",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        if user.get("is_verified", False):
            raise AppException(
                code=ErrorCode.VALIDATION_ERROR,
                message="Account already verified",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        stored_otp = user.get("otp")
        expiry = user.get("otp_expires_at")
        failed_attempts = user.get("otp_failed_attempts", 0)

        # Brute force protection: lock after 5 failed attempts (SEC-05)
        if failed_attempts >= 5:
            # Clear invalid OTP so user must explicitly request a new one
            await self.user_repo.reset_otp_credentials(user["id"], clear_all=True)
            raise AppException(
                code=ErrorCode.VALIDATION_ERROR,
                message="Too many failed attempts. Verification code has been invalidated. Please request a new one.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if not stored_otp or stored_otp != otp_code:
            await self.user_repo.record_otp_failure(user["id"])
            raise AppException(
                code=ErrorCode.INVALID_OTP,
                message="Verification code is invalid",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # Handle explicit timezone comparison safely
        if expiry:
            # Pymongo might return naive datetime. Treat as UTC.
            expiry_utc = expiry.replace(tzinfo=timezone.utc) if expiry.tzinfo is None else expiry
            if datetime.now(timezone.utc) > expiry_utc:
                raise AppException(
                    code=ErrorCode.INVALID_OTP,
                    message="Verification code expired",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )

        # Verify and activate (RULE-AUTH04, SEC-05: verify_user clears OTP and resets failed attempts)
        await self.user_repo.verify_user(user["id"])

        # Create JWT access token
        access_token = create_jwt_token(
            data={
                "sub": user["email"],
                "role": user["role"],
                "token_version": user.get("token_version", 1),
                "is_profile_complete": user.get("is_profile_complete", False),
            }
        )

        # Log audit trail
        await self.audit_repo.log_event(
            user_id=user["id"],
            action="EMAIL_VERIFIED",
            entity="users",
            entity_id=user["id"],
            ip_address=ip_address,
        )

        return access_token

    async def resend_otp(self, email: str) -> None:
        """Regenerate verification code and resend email with rate limiting cooldown."""
        user = await self.user_repo.find_by_email(email)
        if not user:
            raise AppException(
                code=ErrorCode.USER_NOT_FOUND,
                message="User not found",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        if user.get("is_verified", False):
            raise AppException(
                code=ErrorCode.VALIDATION_ERROR,
                message="Account already verified",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # 30-second cooldown check to prevent mail quota exhaustion (SEC-05)
        now = datetime.now(timezone.utc)
        last_sent = user.get("otp_sent_at")
        if last_sent:
            last_sent_utc = last_sent.replace(tzinfo=timezone.utc) if last_sent.tzinfo is None else last_sent
            if (now - last_sent_utc).total_seconds() < 30:
                raise AppException(
                    code=ErrorCode.VALIDATION_ERROR,
                    message="Please wait 30 seconds before requesting another verification code",
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                )

        otp = self._generate_otp()
        otp_expiry = now + timedelta(minutes=10)

        await self.user_repo.update_by_id(
            user["id"],
            {
                "$set": {
                    "otp": otp,
                    "otp_expires_at": otp_expiry,
                    "otp_sent_at": now,
                    "otp_failed_attempts": 0,
                    "updatedAt": now,
                }
            }
        )
        await send_otp_email(user["email"], otp)


    async def login(self, email: str, password: str, ip_address: str | None = None) -> tuple[str, dict]:
        """Validate credentials, enforce account lockout protection, and return token + user details."""
        clean_email = email.lower().strip()
        lockout_key = f"failed_login_lockout:{clean_email}"
        attempts_key = f"failed_login_attempts:{clean_email}"

        from app.core.redis import get_redis
        redis_client = None
        try:
            redis_client = get_redis()
        except Exception:
            redis_client = None

        if redis_client:
            try:
                is_locked = await redis_client.get(lockout_key)
                if is_locked:
                    raise AppException(
                        code=ErrorCode.TOO_MANY_REQUESTS,
                        message="Account temporarily locked due to repeated failed login attempts. Please try again after 15 minutes.",
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    )
            except AppException:
                raise
            except Exception:
                pass

        user = await self.user_repo.find_by_email(clean_email)
        if not user or not verify_password(password, user.get("password_hash", "")):
            if redis_client:
                try:
                    pipe = redis_client.pipeline()
                    pipe.incr(attempts_key)
                    pipe.expire(attempts_key, 900)  # 15 min rolling window
                    res = await pipe.execute()
                    attempts = res[0]
                    if attempts >= 5:
                        await redis_client.set(lockout_key, "locked", ex=900)  # 15 min lockout
                        await redis_client.delete(attempts_key)
                        raise AppException(
                            code=ErrorCode.TOO_MANY_REQUESTS,
                            message="Too many failed login attempts. Account temporarily locked for 15 minutes to protect your credentials.",
                            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        )
                except AppException:
                    raise
                except Exception:
                    pass

            raise AppException(
                code=ErrorCode.INVALID_CREDENTIALS,
                message="Invalid email or password",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        # On successful credential verification, clear any recorded failed attempts
        if redis_client:
            try:
                await redis_client.delete(attempts_key)
                await redis_client.delete(lockout_key)
            except Exception:
                pass

        # Check verification state
        if not user.get("is_verified", False):
            raise AppException(
                code=ErrorCode.UNAUTHORIZED,
                message="Email address not verified",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        # Check account suspension
        if user.get("status") == "suspended":
            raise AppException(
                code=ErrorCode.FORBIDDEN,
                message="Account suspended by institutional administrator. Please contact your department.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        # Create access token with role, token_version, and password change flag
        access_token = create_jwt_token(
            data={
                "sub": user["email"],
                "role": user["role"],
                "token_version": user.get("token_version", 1),
                "is_admin": user.get("is_admin", False) or user["role"] == "admin",
                "is_profile_complete": user.get("is_profile_complete", False),
                "must_change_password": user.get("must_change_password", False),
            }
        )


        # Log audit trail
        await self.audit_repo.log_event(
            user_id=user["id"],
            action="USER_LOGGED_IN",
            entity="users",
            entity_id=user["id"],
            ip_address=ip_address,
        )

        return access_token, user

    async def change_password(
        self, user: dict, current_password: str, new_password: str, ip_address: str | None = None
    ) -> dict:
        """Change password for an authenticated user and clear must_change_password flag."""
        if not verify_password(current_password, user.get("password_hash", "")):
            raise AppException(
                code=ErrorCode.INVALID_CREDENTIALS,
                message="Current password verification failed",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        if len(new_password) < 8:
            raise AppException(
                code=ErrorCode.VALIDATION_ERROR,
                message="New password must be at least 8 characters long",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        hashed = hash_password(new_password)
        new_token_version = user.get("token_version", 1) + 1

        await self.user_repo.update_by_id(
            user["id"],
            {
                "$set": {
                    "password_hash": hashed,
                    "token_version": new_token_version,
                    "must_change_password": False,
                    "updatedAt": datetime.now(timezone.utc),
                }
            },
        )

        await self.audit_repo.log_event(
            user_id=user["id"],
            action="PASSWORD_CHANGED",
            entity="users",
            entity_id=user["id"],
            ip_address=ip_address,
        )

        # Generate a fresh access token with the incremented token_version and without must_change_password
        fresh_token = create_jwt_token(
            data={
                "sub": user["email"],
                "role": user["role"],
                "token_version": new_token_version,
                "is_profile_complete": user.get("is_profile_complete", False),
                "must_change_password": False,
            }
        )

        return {"access_token": fresh_token, "message": "Password changed successfully."}

    async def check_enrollment_available(self, current_user_id: str, enrollment_number: str) -> bool:
        """Check if an enrollment number is available or claimed by another student."""
        clean_num = enrollment_number.strip().upper()
        if not clean_num:
            return True
        db = get_database()
        query: dict = {
            "profile.enrollmentNumber": clean_num,
        }
        if ObjectId.is_valid(current_user_id):
            query["_id"] = {"$ne": ObjectId(current_user_id)}
        existing = db.users.find_one(query)
        return existing is None

    async def update_profile(self, user: dict, update: ProfileUpdateRequest) -> dict:
        """Update user profile academic details and enforce profile locking rules."""
        profile_dict = update.model_dump(exclude_unset=True)
        if not profile_dict:
            return user

        current_profile = user.get("profile", {})

        # Enforce institutional credential mutability rules once profile is complete (RULE-AUTH06)
        if user.get("is_profile_complete", False):
            if user["role"] == "student":
                locked_student_fields = {"enrollmentNumber", "college", "university", "department", "name"}
                for f in locked_student_fields:
                    if f in profile_dict:
                        existing_val = str(current_profile.get(f) or "").strip()
                        new_val = str(profile_dict.get(f) or "").strip()
                        if existing_val and new_val and existing_val.upper() != new_val.upper():
                            raise AppException(
                                code=ErrorCode.FORBIDDEN,
                                message=f"Direct modification of locked credential '{f}' is prohibited. Please submit a Profile Correction Request.",
                                status_code=status.HTTP_403_FORBIDDEN,
                            )
            elif user["role"] == "teacher":
                locked_teacher_fields = {"facultyId", "college", "university", "department", "name"}
                for f in locked_teacher_fields:
                    if f in profile_dict:
                        existing_val = str(current_profile.get(f) or "").strip()
                        new_val = str(profile_dict.get(f) or "").strip()
                        if existing_val and new_val and existing_val.upper() != new_val.upper():
                            raise AppException(
                                code=ErrorCode.FORBIDDEN,
                                message=f"Direct modification of faculty appointment credential '{f}' is prohibited. Contact university administration.",
                                status_code=status.HTTP_403_FORBIDDEN,
                            )

        # Student specific formatting and validations
        if user["role"] == "student":
            if "enrollmentNumber" in profile_dict and profile_dict["enrollmentNumber"]:
                clean_enr = str(profile_dict["enrollmentNumber"]).strip().upper()
                if not re.match(r"^[A-Z0-9]+$", clean_enr):
                    raise AppException(
                        code=ErrorCode.VALIDATION_ERROR,
                        message="Enrollment number must be alphanumeric (letters and numbers only)",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                # Check uniqueness across students
                if not await self.check_enrollment_available(user["id"], clean_enr):
                    raise AppException(
                        code=ErrorCode.VALIDATION_ERROR,
                        message="This enrollment number is already registered by another student",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                profile_dict["enrollmentNumber"] = clean_enr

            if "division" in profile_dict and profile_dict["division"]:
                clean_div = str(profile_dict["division"]).strip()
                if not re.match(r"^\d+$", clean_div):
                    raise AppException(
                        code=ErrorCode.VALIDATION_ERROR,
                        message="Division must contain only numeric digits (e.g. 1, 2, 3)",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                profile_dict["division"] = clean_div

            if "batch" in profile_dict and profile_dict["batch"]:
                clean_batch = str(profile_dict["batch"]).strip().upper()
                if not re.match(r"^[A-Z0-9]+$", clean_batch):
                    raise AppException(
                        code=ErrorCode.VALIDATION_ERROR,
                        message="Batch must be uppercase alphanumeric (e.g. A1, B2)",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                profile_dict["batch"] = clean_batch

            if "program" in profile_dict:
                clean_prog = str(profile_dict["program"] or "").strip()
                profile_dict["program"] = clean_prog or None

        # Construct merged profile dictionary to validate completeness
        current_profile = user.get("profile", {})


        merged_profile = {**current_profile, **profile_dict}

        # Check profile completeness based on user role (RULE-AUTH06)
        is_complete = False
        if user["role"] == "student":
            required_student_fields = [
                "name",
                "department",
                "semester",
                "division",
                "enrollmentNumber",
                "college",
                "university",
            ]
            is_complete = all(
                merged_profile.get(f) is not None
                and str(merged_profile.get(f)).strip() != ""
                for f in required_student_fields
            )
        elif user["role"] == "teacher":
            required_teacher_fields = [
                "name",
                "department",
                "facultyId",
                "designation",
                "college",
                "university",
            ]
            is_complete = all(
                merged_profile.get(f) is not None
                and str(merged_profile.get(f)).strip() != ""
                for f in required_teacher_fields
            )

        # Commit updates
        await self.user_repo.update_profile(user["id"], profile_dict, is_complete)

        # Fetch updated user object
        updated_user = await self.user_repo.find_by_id(user["id"])

        # Audit log event
        await self.audit_repo.log_event(
            user_id=user["id"],
            action="PROFILE_UPDATED",
            entity="users",
            entity_id=user["id"],
        )

        return updated_user
