import React from "react";

export interface CollegeCertificateProps {
  rollNumber: string;
  studentName: string;
  programName: string;
  semester: string;
  laboratoryName: string;
  academicYear: string;
  certifiedCount: number;
  totalPracticals: number;
  certifiedDate?: string | null;
  remarks?: string | null;
}

/**
 * Official Digital College Laboratory Completion Certificate modeled on the
 * PDPIAS / CHARUSAT certificate with balanced 4-sided cyan framing, a crisp
 * full-width CERTIFICATE header band, and clean rounded inner border.
 */
export function CollegeCertificate({
  rollNumber,
  studentName,
  programName,
  semester,
  laboratoryName,
  academicYear,
  certifiedCount,
  totalPracticals,
  certifiedDate,
  remarks,
}: CollegeCertificateProps) {
  const cleanRoll = rollNumber && rollNumber !== "—" ? rollNumber.trim() : "—";
  const cleanName =
    studentName && studentName !== "Student Name" ? studentName.trim() : "—";
  const cleanSem = semester ? semester.replace(/^semester\s+/i, "").trim() : "—";
  const cleanLab = laboratoryName ? laboratoryName.trim() : "—";

  return (
    <div
      aria-label="Official College Certificate"
      className="college-certificate relative flex-1 flex flex-col bg-white select-none min-h-0 font-sans border-[6px] sm:border-[8px] border-[#a6d5e3] college-certificate-outer-band p-3 sm:p-5"
    >
      {/* Top Centered Header Strip Aligned to Inner Frame Width */}
      <div className="mb-3 sm:mb-4">
        <div className="college-certificate-banner college-certificate-border w-full py-2 sm:py-2.5 px-4 text-center border-b-[2.5px] border-[#137c96] rounded-t-lg">
          <h2 className="college-certificate-ink text-2xl sm:text-[32px] font-bold uppercase tracking-[0.08em] leading-none">
            CERTIFICATE
          </h2>
        </div>
      </div>

      {/* Symmetrical Rounded Inner Teal Frame */}
      <div className="college-certificate-border flex-1 flex flex-col justify-between border-[2.5px] sm:border-[3px] border-[#137c96] rounded-[22px] sm:rounded-[28px] px-5 sm:px-12 py-7 sm:py-11 bg-white">
        {/* Main Digital Certificate Content */}
        <div className="space-y-8 sm:space-y-9">
          {/* ROLL NO. */}
          <div className="flex flex-wrap items-baseline gap-2 pt-1 text-[14.5px] sm:text-[16px] font-bold tracking-wide college-certificate-ink">
            <span className="shrink-0">ROLL NO.:</span>
            <span className="college-certificate-value font-bold tracking-wide tabular-nums">
              {cleanRoll}
            </span>
          </div>

          {/* Natural Flowing Certification Body */}
          <div className="text-left text-[15px] sm:text-[17.5px] leading-[1.95] sm:leading-[2.05] font-semibold college-certificate-ink">
            <p className="college-certificate-ink">
              This is to certify that the practical work satisfactorily carried
              out and hence recorded in the journal is the bonafide work of{" "}
              <strong className="college-certificate-value font-bold">
                Mr./Ms. {cleanName}
              </strong>{" "}
              of the {programName}, Semester{" "}
              <strong className="college-certificate-value font-bold">
                {cleanSem}
              </strong>{" "}
              in the Laboratory of{" "}
              <strong className="college-certificate-value font-bold">
                {cleanLab}
              </strong>{" "}
              during the academic year{" "}
              <strong className="college-certificate-value font-bold tabular-nums whitespace-nowrap">
                {academicYear}
              </strong>
              .
            </p>
          </div>

          {/* Practicals Certified Summary */}
          <div className="text-[15px] sm:text-[17px] font-semibold college-certificate-ink leading-relaxed">
            <span>No. of Practicals certified: </span>
            <strong className="college-certificate-value font-bold tabular-nums">
              {certifiedCount} out of {totalPracticals}
            </strong>
          </div>

          {/* Date & Remarks */}
          <div className="space-y-3 pt-1 text-[14.5px] sm:text-[16.5px] font-bold college-certificate-ink">
            <div className="flex items-baseline gap-2.5">
              <span className="shrink-0">Date :</span>
              {certifiedDate ? (
                <span className="college-certificate-value text-[14px] sm:text-[15.5px] font-semibold tabular-nums">
                  {certifiedDate}
                </span>
              ) : null}
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="shrink-0">Remarks :</span>
              {remarks ? (
                <span className="college-certificate-value text-[14px] sm:text-[15.5px] font-medium">
                  {remarks}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Bottom Signature & Empty Seal Zone */}
        <div className="flex items-end justify-between gap-4 pt-12 sm:pt-16 pb-1 text-[13.5px] sm:text-[17px] font-bold college-certificate-ink">
          <div className="flex flex-col items-start whitespace-nowrap">
            <span>Teacher In-charge</span>
          </div>

          <div className="flex flex-col items-end whitespace-nowrap">
            <span>Seal of the College</span>
          </div>
        </div>
      </div>
    </div>
  );
}
