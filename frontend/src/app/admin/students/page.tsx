"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  GraduationCap,
  Search,
  KeyRound,
  Loader2,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  AlertTriangle,
  AlertCircle,
  Clock,
  UserPlus,
  UserCheck,
  UserX,
  FileEdit,
} from "lucide-react";

import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/ui/custom-select";
import { CHARUSAT_DEPARTMENTS } from "@/lib/academic-constants";
import { BulkStudentImportModal } from "@/components/admin/bulk-student-import-modal";
import { AdminProfileEditorModal } from "@/components/admin/admin-profile-editor-modal";

const DEPARTMENT_OPTIONS = [
  { value: "", label: "All Academic Departments" },
  ...CHARUSAT_DEPARTMENTS,
];

const STATUS_OPTIONS = [
  { value: "", label: "All Account Statuses" },
  { value: "pending_correction", label: "Correction Requested (Profile)" },
  { value: "active", label: "Active" },
  { value: "pending_setup", label: "Setup Pending (Incomplete Profile)" },
  { value: "unverified", label: "Unverified (Pending OTP)" },
  { value: "suspended", label: "Suspended" },
];

export default function AdminStudentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [showResetModal, setShowResetModal] = useState<any>(null);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<any>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);

  // Profile Editor modal states
  const [selectedStudentForEdit, setSelectedStudentForEdit] = useState<any>(null);
  const [selectedPendingRequest, setSelectedPendingRequest] = useState<any>(null);
  const [showProfileEditorModal, setShowProfileEditorModal] = useState(false);

  const searchParams = useSearchParams();
  const requestIdParam = searchParams.get("requestId");
  const handledRequestIdRef = useRef<string | null>(null);

  // Helper to cleanly purge requestId from browser URL state
  const clearRequestIdFromUrl = useCallback(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("requestId")) {
      url.searchParams.delete("requestId");
      window.history.replaceState(null, "", url.pathname + (url.search ? url.search : ""));
    }
  }, []);

  // Fetch pending correction requests
  const { data: pendingRequestsData } = useQuery<any>({
    queryKey: ["admin-pending-profile-requests"],
    queryFn: () => api.get("/admin/profile-requests"),
  });

  const pendingRequestsList: any[] = pendingRequestsData?.items || [];
  const pendingRequestByUserId = useMemo(() => {
    const map = new Map<string, any>();
    for (const req of pendingRequestsList) {
      if (req.userId) map.set(req.userId, req);
    }
    return map;
  }, [pendingRequestsList]);

  // Fetch students
  const { data, isLoading, refetch, isRefetching } = useQuery<any>({
    queryKey: ["admin-students", search, department, statusFilter === "pending_correction" ? "" : statusFilter, page],
    queryFn: () => {
      const params = new URLSearchParams({
        role: "student",
        page: page.toString(),
        limit: "15",
      });
      if (search) params.set("search", search);
      if (department) params.set("department", department);
      if (statusFilter && statusFilter !== "pending_correction") {
        params.set("status", statusFilter);
      }
      return api.get(`/admin/users?${params.toString()}`);
    },
  });

  // Auto-open modal if requestId is passed in URL (fires once per requestId, never on search typing)
  useEffect(() => {
    if (!requestIdParam) return;
    if (handledRequestIdRef.current === requestIdParam) return;

    if (pendingRequestsList.length > 0) {
      const match = pendingRequestsList.find((r) => r.id === requestIdParam);
      if (match) {
        handledRequestIdRef.current = requestIdParam;
        setSelectedPendingRequest(match);
        const matchingUser = data?.users?.find((u: any) => u.id === match.userId);
        setSelectedStudentForEdit(
          matchingUser || {
            id: match.userId,
            email: match.studentEmail || "",
            profile: {
              name: match.studentName || "",
              enrollmentNumber: match.currentEnrollmentNumber || "",
              department: match.department || "",
              college: match.college || "",
              semester: match.semester || "",
              division: match.division || "",
              batch: match.batch || "",
            },
          }
        );
        setShowProfileEditorModal(true);
        clearRequestIdFromUrl();
      }
    }
  }, [requestIdParam, pendingRequestsList, data?.users, clearRequestIdFromUrl]);

  // Filter users client-side if pending_correction is selected
  const displayedUsers = useMemo(() => {
    const users = data?.users || [];
    if (statusFilter === "pending_correction") {
      return users.filter((u: any) => pendingRequestByUserId.has(u.id));
    }
    return users;
  }, [data?.users, statusFilter, pendingRequestByUserId]);

  // Toggle Status Mutation
  const statusMutation = useMutation({
    mutationFn: ({ id, newStatus }: { id: string; newStatus: string }) =>
      api.patch<any>(`/admin/users/${id}/status`, { status: newStatus }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["admin-students"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
      toast.info(`Student account status set to '${vars.newStatus}'.`);
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to update student status");
    },
  });

  // Delete User Mutation (Cascade purge MongoDB + Cloudinary)
  const deleteMutation = useMutation({
    mutationFn: (userId: string) => api.delete<any>(`/admin/users/${userId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-students"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
      toast.success("Student and all associated records permanently purged.", { title: "User Deleted" });
      setDeleteConfirmUser(null);
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to delete student");
    },
  });

  // Reset Password Mutation
  const resetMutation = useMutation({
    mutationFn: (userId: string) => api.post<any>(`/admin/users/${userId}/reset-password`, {}),
    onSuccess: (res) => {
      setShowResetModal(res);
      toast.success("Student password reset successfully. Notification sent via email.", { title: "Temporary Key Issued" });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to reset password");
    },
  });

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
    toast.success("Temporary password copied to clipboard!");
  };


  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/60">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground font-serif">University Student Directory</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Supervise enrolled students, inspect academic profiles, and manage disciplinary status
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button
            size="sm"
            onClick={() => setShowBulkModal(true)}
            className="rounded-xl h-10 sm:h-8 px-3.5 text-xs font-bold gap-1.5 cursor-pointer shadow-xs"
          >
            <UserPlus className="size-3.5" />
            <span>Bulk Onboard Students</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isRefetching}
            className="rounded-xl h-10 sm:h-8 px-3 text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${isRefetching ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Search, Department & Status Filters */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, email, or roll number..."
            className="w-full pl-10 pr-4 py-2 rounded-2xl bg-card border border-border text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <CustomSelect
            value={department}
            onChange={(val) => {
              setDepartment(val);
              setPage(1);
            }}
            options={DEPARTMENT_OPTIONS}
            placeholder="All Academic Departments"
            className="w-full sm:w-60 shrink-0"
          />

          <CustomSelect
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              setPage(1);
            }}
            options={STATUS_OPTIONS}
            placeholder="All Account Statuses"
            className="w-full sm:w-56 shrink-0"
          />
        </div>
      </div>

      {/* Students Directory (Flat Mobile Cards < 1024px, Unified Table >= 1024px — Zero Box-in-Box) */}
      <div className="lg:rounded-3xl lg:bg-card lg:border lg:border-border/80 lg:overflow-hidden lg:shadow-xs">
        {/* Mobile & Tablet Adaptive Cards (<1024px) */}
        <div className="lg:hidden space-y-3">
          {isLoading ? (
            <div className="py-12 rounded-2xl bg-card border border-border/80 text-center text-muted-foreground text-xs">
              <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
              Loading student directory...
            </div>
          ) : !displayedUsers || displayedUsers.length === 0 ? (
            <div className="py-12 rounded-2xl bg-card border border-border/80 text-center text-muted-foreground text-xs">
              No students found matching your search.
            </div>
          ) : (
            displayedUsers.map((s: any) => {
              const isSuspended = s.status === "suspended";
              const isUnverified = s.is_verified === false;
              const profile = s.profile || {};
              const isPendingSetup =
                !isUnverified &&
                (s.status === "pending_setup" ||
                  s.must_change_password === true ||
                  s.is_profile_complete === false ||
                  !profile.enrollmentNumber);
              const pendingReq = pendingRequestByUserId.get(s.id);

              return (
                <div
                  key={s.id}
                  className={`p-4 rounded-2xl border border-border/80 bg-card shadow-xs flex flex-col gap-3 transition-colors ${
                    isPendingSetup ? "bg-amber-500/[0.02] border-amber-500/30" : ""
                  }`}
                >
                  {/* Top Bar: Identity & Status Badge */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex flex-col min-w-0">
                      <span className="font-bold text-foreground text-sm tracking-tight truncate">
                        {profile.name || "Enrolled Student"}
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5 min-w-0">
                        {(profile.enrollmentNumber || profile.rollNumber) && (
                          <span className="font-mono font-semibold text-foreground/90 shrink-0">
                            {profile.enrollmentNumber || profile.rollNumber}
                          </span>
                        )}
                        {(profile.enrollmentNumber || profile.rollNumber) && s.email && (
                          <span aria-hidden="true">·</span>
                        )}
                        <span className="truncate">{s.email}</span>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isUnverified ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25">
                          <Clock className="size-3" />
                          Unverified
                        </span>
                      ) : isSuspended ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20">
                          Suspended
                        </span>
                      ) : isPendingSetup ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 whitespace-nowrap">
                          <Clock className="size-3" />
                          Pending Setup
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                          Active
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Academic Cohort Metadata Line (Flat Typography — Zero Inner Box) */}
                  <div className="flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground pt-2 border-t border-border/50">
                    <span className="font-semibold text-foreground">
                      {profile.department || "General"}
                    </span>
                    {(profile.semester || profile.division || profile.batch) && <span aria-hidden="true">·</span>}
                    {profile.semester && <span>Sem {profile.semester}</span>}
                    {profile.division && <span>Div {profile.division}</span>}
                    {profile.batch && <span>Batch {profile.batch}</span>}
                  </div>

                  {/* Active Correction Request Banner */}
                  {pendingReq && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStudentForEdit(s);
                        setSelectedPendingRequest(pendingReq);
                        setShowProfileEditorModal(true);
                      }}
                      className="inline-flex items-center justify-between w-full p-2.5 rounded-xl border bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border-amber-500/30 transition-all text-xs font-semibold cursor-pointer active:scale-[0.98] tap-feedback"
                    >
                      <div className="flex items-center gap-2">
                        <Clock className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>Correction Requested: <strong>{pendingReq.field}</strong></span>
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        Review &gt;
                      </span>
                    </button>
                  )}

                  {/* Actions Grid (Oversized 44px Touch Targets) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-border/60">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedStudentForEdit(s);
                        setSelectedPendingRequest(pendingReq || null);
                        setShowProfileEditorModal(true);
                      }}
                      className="h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer justify-center tap-feedback"
                      title="Edit Academic Profile"
                    >
                      <FileEdit className="size-3.5 mr-1.5 text-primary" />
                      <span>Edit</span>
                    </Button>

                    {!isUnverified && (
                      <Button
                        variant="outline"
                        color={isSuspended ? "emerald" : "amber"}
                        size="sm"
                        onClick={() =>
                          statusMutation.mutate({
                            id: s.id,
                            newStatus: isSuspended ? "active" : "suspended",
                          })
                        }
                        disabled={statusMutation.isPending}
                        className="h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer justify-center tap-feedback"
                      >
                        {isSuspended ? (
                          <UserCheck className="size-3.5 mr-1.5" />
                        ) : (
                          <UserX className="size-3.5 mr-1.5" />
                        )}
                        <span>{isSuspended ? "Reactivate" : "Suspend"}</span>
                      </Button>
                    )}

                    {!isUnverified && (
                      <Button
                        variant="outline"
                        color="indigo"
                        size="sm"
                        onClick={() => resetMutation.mutate(s.id)}
                        disabled={resetMutation.isPending}
                        className="h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer justify-center tap-feedback"
                        title="Reset Password"
                      >
                        <KeyRound className="size-3.5 mr-1.5" />
                        <span>Reset</span>
                      </Button>
                    )}

                    <Button
                      variant="outline"
                      color="rose"
                      size="sm"
                      onClick={() => setDeleteConfirmUser(s)}
                      disabled={deleteMutation.isPending}
                      className="h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer justify-center tap-feedback"
                      title="Permanently Delete Student"
                    >
                      <Trash2 className="size-3.5 mr-1.5" />
                      <span>Delete</span>
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Data Grid Table (Screens >= 1024px) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 border-b border-border text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="py-3 px-5">Student Details</th>
                <th className="py-3 px-4">Enrollment / Roll No</th>
                <th className="py-3 px-4">Department & Class</th>
                <th className="py-3 px-4">Account Status</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-muted-foreground">
                    <Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
                    Loading student directory...
                  </td>
                </tr>
              ) : !displayedUsers || displayedUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-muted-foreground">
                    No students found matching your search.
                  </td>
                </tr>
              ) : (
                displayedUsers.map((s: any) => {
                  const isSuspended = s.status === "suspended";
                  const isUnverified = s.is_verified === false;
                  const profile = s.profile || {};
                  const isPendingSetup =
                    !isUnverified &&
                    (s.status === "pending_setup" ||
                      s.must_change_password === true ||
                      s.is_profile_complete === false ||
                      !profile.enrollmentNumber);
                  const pendingReq = pendingRequestByUserId.get(s.id);
                  return (
                    <tr
                      key={s.id}
                      className={`hover:bg-muted/20 transition-colors ${
                        isPendingSetup ? "bg-amber-500/[0.03] dark:bg-amber-500/[0.04]" : ""
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex flex-col">
                          <span className="font-bold text-foreground text-xs">{profile.name || "Enrolled Student"}</span>
                          <span className="text-[11px] text-muted-foreground">{s.email}</span>
                          {pendingReq && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStudentForEdit(s);
                                setSelectedPendingRequest(pendingReq);
                                setShowProfileEditorModal(true);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer w-fit mt-1"
                              title="Click to review requested correction"
                            >
                              <Clock className="size-2.5" />
                              <span>Correction Requested ({pendingReq.field})</span>
                            </button>
                          )}
                          {isUnverified && (
                            <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                              Unverified registration (No OTP submitted)
                            </span>
                          )}
                          {isPendingSetup && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                              <AlertCircle className="size-3 shrink-0" />
                              {s.must_change_password
                                ? "Awaiting first login & password change"
                                : "Academic onboarding incomplete"}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold tracking-tight text-foreground">
                        {profile.enrollmentNumber || profile.rollNumber ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted/60 text-foreground font-semibold text-[11px]">
                            {profile.enrollmentNumber || profile.rollNumber}
                          </span>
                        ) : (
                          <span className="text-muted-foreground font-normal">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-semibold text-foreground text-xs">{profile.department || "General"}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {profile.semester ? `Sem ${profile.semester}` : ""}
                            {profile.division ? ` • Div ${profile.division}` : ""}
                            {profile.batch ? ` • Batch ${profile.batch}` : ""}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {isUnverified ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25">
                            <Clock className="size-3" />
                            Pending Verification
                          </span>
                        ) : isSuspended ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20">
                            Suspended
                          </span>
                        ) : isPendingSetup ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30">
                            <Clock className="size-3" />
                            Setup Pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSelectedStudentForEdit(s);
                              setSelectedPendingRequest(pendingReq || null);
                              setShowProfileEditorModal(true);
                            }}
                            className="h-7 px-2.5 rounded-xl text-[11px] font-semibold cursor-pointer"
                            title="Edit Academic Profile"
                          >
                            <FileEdit className="size-3 mr-1 text-primary" />
                            <span>Edit</span>
                          </Button>

                          {!isUnverified && (
                            <Button
                              variant="outline"
                              color={isSuspended ? "emerald" : "amber"}
                              size="sm"
                              onClick={() =>
                                statusMutation.mutate({
                                  id: s.id,
                                  newStatus: isSuspended ? "active" : "suspended",
                                })
                              }
                              disabled={statusMutation.isPending}
                              className="h-7 px-2.5 rounded-xl text-[11px] font-semibold cursor-pointer"
                            >
                              {isSuspended ? (
                                <UserCheck className="size-3 mr-1" />
                              ) : (
                                <UserX className="size-3 mr-1" />
                              )}
                              <span>{isSuspended ? "Reactivate" : "Suspend"}</span>
                            </Button>
                          )}

                          {!isUnverified && (
                            <Button
                              variant="outline"
                              color="indigo"
                              size="sm"
                              onClick={() => resetMutation.mutate(s.id)}
                              disabled={resetMutation.isPending}
                              className="h-7 px-2.5 rounded-xl text-[11px] font-semibold cursor-pointer"
                              title="Reset Password"
                            >
                              <KeyRound className="size-3 mr-1" />
                              <span>Reset</span>
                            </Button>
                          )}

                          <Button
                            variant="outline"
                            color="rose"
                            size="sm"
                            onClick={() => setDeleteConfirmUser(s)}
                            disabled={deleteMutation.isPending}
                            className="h-7 px-2.5 rounded-xl text-[11px] font-semibold cursor-pointer"
                            title="Permanently Delete Student"
                          >
                            <Trash2 className="size-3 mr-1" />
                            <span>Delete</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Pagination Footer */}
        {data && data.total > 0 && (
          <div className="mt-3 lg:mt-0 rounded-2xl border border-border/80 bg-card lg:rounded-none lg:border-0 lg:border-t lg:border-border/80 lg:bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-xs">
            <span className="text-muted-foreground">
              Showing page <strong className="text-foreground">{data.page || page}</strong> of{" "}
              <strong className="text-foreground">{data.totalPages || 1}</strong>{" "}
              <span className="text-muted-foreground/80">({data.total} registered {data.total === 1 ? "student" : "students"})</span>
            </span>

            {data.totalPages > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || isLoading}
                  className="h-7 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  disabled={page >= data.totalPages || isLoading}
                  className="h-7 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Next
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Temporary Password Modal */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in-50 duration-150">
          <div className="w-full max-w-sm rounded-3xl bg-card border border-border p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <KeyRound className="size-4 text-amber-500" />
              Temporary Student Password
            </h3>
            <p className="text-xs text-muted-foreground">
              A temporary password has been issued and dispatched via email to the student:
            </p>
            <div className="flex items-center justify-between bg-muted/40 p-3 rounded-xl border border-border">
              <span className="text-xs font-semibold tracking-wider text-foreground select-all">{showResetModal.temporaryPassword}</span>
              <Button
                size="sm"
                variant="outline"
                color="indigo"
                onClick={() => copyToClipboard(showResetModal.temporaryPassword)}
                className="rounded-xl text-xs gap-1.5 h-7 cursor-pointer"
              >
                {copiedKey ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                <span>{copiedKey ? "Copied" : "Copy"}</span>
              </Button>
            </div>
            <Button
              onClick={() => setShowResetModal(null)}
              className="w-full rounded-xl text-xs font-bold cursor-pointer"
            >
              Done
            </Button>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deleteConfirmUser && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in-50 duration-150">
          <div className="w-full max-w-md rounded-3xl bg-card border border-border p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="size-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">Confirm Permanent Deletion</h3>
                <p className="text-xs text-muted-foreground">This action cannot be undone.</p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-rose-500/5 border border-rose-500/20 text-xs text-foreground space-y-1.5">
              <p>
                Are you sure you want to permanently delete student{" "}
                <strong className="font-semibold text-rose-600 dark:text-rose-400">
                  {deleteConfirmUser.email}
                </strong>
                ?
              </p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                This will purge their user record, remove classroom enrollments, delete all journal documents and blocks, and destroy any uploaded images on Cloudinary storage.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeleteConfirmUser(null)}
                disabled={deleteMutation.isPending}
                className="rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => deleteMutation.mutate(deleteConfirmUser.id)}
                disabled={deleteMutation.isPending}
                className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
              >
                {deleteMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
                <span>{deleteMutation.isPending ? "Purging Data..." : "Delete Permanently"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Student Onboarding & Data Staging Modal */}
      {showBulkModal && (
        <BulkStudentImportModal
          isOpen={showBulkModal}
          onClose={() => setShowBulkModal(false)}
          onSuccess={() => {
            refetch();
            queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
          }}
        />
      )}

      {/* Admin Profile Editor & Correction Modal */}
      {showProfileEditorModal && selectedStudentForEdit && (
        <AdminProfileEditorModal
          isOpen={showProfileEditorModal}
          onClose={() => {
            setShowProfileEditorModal(false);
            setSelectedStudentForEdit(null);
            setSelectedPendingRequest(null);
            clearRequestIdFromUrl();
          }}
          student={selectedStudentForEdit}
          pendingRequest={selectedPendingRequest}
          onSuccess={() => {
            refetch();
            queryClient.invalidateQueries({ queryKey: ["admin-pending-profile-requests"] });
            queryClient.invalidateQueries({ queryKey: ["admin-students"] });
          }}
        />
      )}
    </div>
  );
}

