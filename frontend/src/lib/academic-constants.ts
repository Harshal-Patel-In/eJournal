/**
 * Centralized Academic Constants for Charotar University of Science and Technology (CHARUSAT).
 *
 * Source of truth for constituent institutes, departments, and semesters.
 */

export const CHARUSAT_UNIVERSITY_NAME = "Charotar University of Science and Technology (CHARUSAT)";

export const CHARUSAT_COLLEGES = [
  { value: "PDPIAS", label: "PDPIAS — P. D. Patel Institute of Applied Sciences" },
  { value: "CSPIT", label: "CSPIT — Chandubhai S. Patel Institute of Technology" },
  { value: "DEPSTAR", label: "DEPSTAR — Devang Patel Institute of Advance Technology and Research" },
  { value: "RPCP", label: "RPCP — Ramanbhai Patel College of Pharmacy" },
  { value: "CMPICA", label: "CMPICA — Smt. Chandaben Mohanbhai Patel Institute of Computer Applications" },
  { value: "ARIP", label: "ARIP — Ashok & Rita Patel Institute of Physiotherapy" },
  { value: "MTIN", label: "MTIN — Manikaka Topawala Institute of Nursing" },
  { value: "CIPS", label: "CIPS — Charotar Institute of Paramedical Sciences" },
  { value: "I2IM", label: "I2IM — Indukaka Ipcowala Institute of Management" },
];

export const CHARUSAT_DEPARTMENTS = [
  // Applied Sciences (PDPIAS)
  { value: "Microbiology", label: "Microbiology (PDPIAS)" },
  { value: "Biochemistry", label: "Biochemistry (PDPIAS)" },
  { value: "Biotechnology", label: "Biotechnology (PDPIAS)" },
  { value: "Chemical Sciences", label: "Chemical Sciences / Chemistry (PDPIAS)" },
  { value: "Physical Sciences", label: "Physical Sciences / Physics (PDPIAS)" },
  { value: "Mathematical Sciences", label: "Mathematical Sciences (PDPIAS)" },
  // Engineering & Technology (CSPIT / DEPSTAR)
  { value: "Computer Engineering", label: "Computer Engineering (CSPIT/DEPSTAR)" },
  { value: "Information Technology", label: "Information Technology (CSPIT/DEPSTAR)" },
  { value: "Computer Science & Engineering", label: "Computer Science & Engineering (CSPIT/DEPSTAR)" },
  { value: "Artificial Intelligence & ML", label: "Artificial Intelligence & Machine Learning" },
  { value: "Electronics & Communication", label: "Electronics & Communication (CSPIT)" },
  { value: "Mechanical Engineering", label: "Mechanical Engineering (CSPIT)" },
  { value: "Civil Engineering", label: "Civil Engineering (CSPIT)" },
  { value: "Electrical Engineering", label: "Electrical Engineering (CSPIT)" },
  // Computer Applications (CMPICA)
  { value: "Computer Applications", label: "Computer Applications / BCA / MCA (CMPICA)" },
  // Pharmacy (RPCP)
  { value: "Pharmacy", label: "Pharmacy & Pharmaceutical Sciences (RPCP)" },
  // Health Sciences (ARIP / MTIN / CIPS)
  { value: "Physiotherapy", label: "Physiotherapy (ARIP)" },
  { value: "Nursing", label: "Nursing (MTIN)" },
  { value: "Paramedical Sciences", label: "Paramedical Sciences & MLT (CIPS)" },
];

export const SEMESTER_OPTIONS = [
  { value: "1", label: "Semester 1" },
  { value: "2", label: "Semester 2" },
  { value: "3", label: "Semester 3" },
  { value: "4", label: "Semester 4" },
  { value: "5", label: "Semester 5" },
  { value: "6", label: "Semester 6" },
  { value: "7", label: "Semester 7" },
  { value: "8", label: "Semester 8" },
];

export const CHARUSAT_PROGRAMS = [
  {
    value: "Dual Degree Program (B.Sc.+M.Sc.)",
    label: "Dual Degree Program (B.Sc.+M.Sc.) (PDPIAS)",
  },
  { value: "Bachelor of Science (B.Sc.)", label: "Bachelor of Science (B.Sc.) (PDPIAS)" },
  { value: "Master of Science (M.Sc.)", label: "Master of Science (M.Sc.) (PDPIAS)" },
  { value: "Bachelor of Technology (B.Tech.)", label: "Bachelor of Technology (B.Tech.) (CSPIT/DEPSTAR)" },
  { value: "Master of Technology (M.Tech.)", label: "Master of Technology (M.Tech.) (CSPIT/DEPSTAR)" },
  { value: "Bachelor of Computer Applications (BCA)", label: "Bachelor of Computer Applications (BCA) (CMPICA)" },
  { value: "Master of Computer Applications (MCA)", label: "Master of Computer Applications (MCA) (CMPICA)" },
  { value: "Bachelor of Pharmacy (B.Pharm.)", label: "Bachelor of Pharmacy (B.Pharm.) (RPCP)" },
  { value: "Master of Pharmacy (M.Pharm.)", label: "Master of Pharmacy (M.Pharm.) (RPCP)" },
  { value: "Bachelor of Physiotherapy (B.P.T.)", label: "Bachelor of Physiotherapy (B.P.T.) (ARIP)" },
  { value: "Master of Physiotherapy (M.P.T.)", label: "Master of Physiotherapy (M.P.T.) (ARIP)" },
  { value: "B.Sc. Nursing", label: "B.Sc. Nursing (MTIN)" },
  { value: "M.Sc. Nursing", label: "M.Sc. Nursing (MTIN)" },
  { value: "Bachelor of Business Administration (BBA)", label: "Bachelor of Business Administration (BBA) (I2IM)" },
  { value: "Master of Business Administration (MBA)", label: "Master of Business Administration (MBA) (I2IM)" },
  { value: "Paramedical & Allied Health Sciences", label: "Paramedical & Allied Health Sciences (CIPS)" },
];

const COLLEGE_DEFAULT_PROGRAM: Record<string, string> = {
  PDPIAS: "Dual Degree Program (B.Sc.+M.Sc.)",
  CSPIT: "Bachelor of Technology (B.Tech.)",
  DEPSTAR: "Bachelor of Technology (B.Tech.)",
  RPCP: "Bachelor of Pharmacy (B.Pharm.)",
  CMPICA: "Bachelor of Computer Applications (BCA)",
  ARIP: "Bachelor of Physiotherapy (B.P.T.)",
  MTIN: "B.Sc. Nursing",
  CIPS: "Paramedical & Allied Health Sciences",
  I2IM: "Bachelor of Business Administration (BBA)",
};

export function getDefaultProgramForCollege(college?: string | null): string {
  const normalized = (college || "").trim().toUpperCase();
  if (!normalized) return "Dual Degree Program (B.Sc.+M.Sc.)";

  for (const [code, prog] of Object.entries(COLLEGE_DEFAULT_PROGRAM)) {
    if (normalized === code || normalized.includes(code)) {
      return prog;
    }
  }

  if (normalized.includes("P. D. PATEL") || normalized.includes("APPLIED SCIENCES")) {
    return COLLEGE_DEFAULT_PROGRAM.PDPIAS;
  }
  if (normalized.includes("PHARMACY")) return COLLEGE_DEFAULT_PROGRAM.RPCP;
  if (normalized.includes("PHYSIOTHERAPY")) return COLLEGE_DEFAULT_PROGRAM.ARIP;
  if (normalized.includes("NURSING")) return COLLEGE_DEFAULT_PROGRAM.MTIN;
  if (normalized.includes("COMPUTER APPLICATIONS")) return COLLEGE_DEFAULT_PROGRAM.CMPICA;
  if (normalized.includes("MANAGEMENT")) return COLLEGE_DEFAULT_PROGRAM.I2IM;
  if (normalized.includes("TECHNOLOGY") || normalized.includes("ENGINEERING")) {
    return COLLEGE_DEFAULT_PROGRAM.CSPIT;
  }

  return "Dual Degree Program (B.Sc.+M.Sc.)";
}
