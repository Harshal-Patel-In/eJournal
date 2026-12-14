"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer, BookOpen, FileText, GraduationCap, CheckCircle2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDateIST } from "@/lib/date";
import { Button } from "@/components/ui/button";
import BlockRenderer from "@/app/editor/[journalId]/block-renderer";
import { AppLoadingScreen } from "@/components/ui/app-loading-screen";
import { getDefaultProgramForCollege } from "@/lib/academic-constants";
import { CollegeCertificate } from "./college-certificate";
import {
  A4_MAX_BODY_HEIGHT_PX,
  chunkIndexRows,
  paginatePractical,
  type PaginatedBlock,
} from "./journal-paginator";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default function CompileJournalPage({ params }: PageProps) {
  const { id: classroomId } = use(params);
  const searchParams = useSearchParams();
  const targetJournalId = searchParams.get("journalId");
  const isSingleMode = Boolean(targetJournalId);
  const [isMounted, setIsMounted] = useState(false);
  const canvasRef = useRef<HTMLElement | null>(null);
  const [measuredHeights, setMeasuredHeights] = useState<Record<string, number>>({});

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  // 1. Fetch User Profile
  const { data: user, isLoading: userLoading } = useQuery<any>({
    queryKey: ["profile"],
    queryFn: () => api.get("/profile"),
  });

  // 2. Fetch Classroom Data
  const { data: classroom, isLoading: classroomLoading } = useQuery<any>({
    queryKey: ["classroom", classroomId],
    queryFn: () => api.get(`/classrooms/${classroomId}`),
  });

  // 3. Fetch All Assignments for this classroom
  const { data: assignments, isLoading: assignmentsLoading } = useQuery<any[]>({
    queryKey: ["assignments", classroomId],
    queryFn: () => api.get(`/classrooms/${classroomId}/assignments`),
  });

  // 4. Fetch All Student Journals
  const { data: journals, isLoading: journalsLoading } = useQuery<any[]>({
    queryKey: ["student-journals"],
    queryFn: () => api.get("/journals"),
  });

  // 4b. Fetch specific single journal if provided (handles teacher previewing student work)
  const { data: singleJournal, isLoading: singleJournalLoading } = useQuery<any>({
    queryKey: ["journal", targetJournalId],
    queryFn: () => api.get(`/journals/${targetJournalId}`),
    enabled: isSingleMode,
  });

  // 4c. Fetch classroom submissions to identify student author metadata if teacher is viewing
  const { data: classroomSubmissions } = useQuery<any[]>({
    queryKey: ["submissions", classroomId],
    queryFn: () => api.get(`/journals/classroom/${classroomId}/submissions`),
    enabled: Boolean(classroomId),
  });

  // 5. Compile and sort the practicals in sequential order
  const compiledPracticals = useMemo(() => {
    if (!assignments || assignments.length === 0) return [];

    const allJournals = [...(journals || [])];
    if (singleJournal && !allJournals.some((j) => j.id === singleJournal.id)) {
      allJournals.push(singleJournal);
    }

    // Sort assignments by experimentNumber (or creation date)
    const sortedAssignments = [...assignments].sort((a, b) => {
      if (a.experimentNumber && b.experimentNumber) {
        return a.experimentNumber - b.experimentNumber;
      }
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    let currentPage = 4; // Pages 1 (Cover), 2 (Certificate), 3 (Index Table)
    const list = [];
    for (let idx = 0; idx < sortedAssignments.length; idx++) {
      const asg = sortedAssignments[idx];
      const journal = allJournals.find((j) => j.assignmentId === asg.id);
      const estPages = journal?.blocks?.length ? Math.max(1, Math.ceil(journal.blocks.length / 4)) : 1;
      const startPage = currentPage;
      const endPage = currentPage + estPages - 1;
      currentPage = endPage + 1;

      list.push({
        index: idx + 1,
        assignment: asg,
        journal: journal || null,
        startPage,
        endPage,
        pageRange: startPage === endPage ? `${startPage}` : `${startPage} – ${endPage}`,
      });
    }

    if (isSingleMode && targetJournalId) {
      const found = list.filter((p) => p.journal?.id === targetJournalId);
      if (found.length > 0) return found;
      // If assignment wasn't in the list, construct fallback
      if (singleJournal) {
        return [
          {
            index: 1,
            assignment: {
              title: singleJournal.title || "Practical Experiment",
              aim: "To perform laboratory experiment as per instructions.",
              maxMarks: 10,
            },
            journal: singleJournal,
            startPage: 1,
            endPage: 1,
            pageRange: "1",
          },
        ];
      }
    }

    return list;
  }, [assignments, journals, singleJournal, isSingleMode, targetJournalId]);

  const currentJournal = isSingleMode ? singleJournal : compiledPracticals[0]?.journal;

  const targetSubmission = useMemo(() => {
    if (!classroomSubmissions || !currentJournal) return null;
    return classroomSubmissions.find(
      (s) => s.id === currentJournal.id || s.journalId === currentJournal.id || s.studentId === currentJournal.studentId
    );
  }, [classroomSubmissions, currentJournal]);

  // Unified candidate credentials (handles both student exporting own journal and teacher previewing student work)
  const candidateName =
    targetSubmission?.studentName ||
    user?.profile?.name ||
    user?.name ||
    "Student Name";

  const candidateEnrollment =
    targetSubmission?.enrollmentNumber ||
    targetSubmission?.studentEnrollment ||
    user?.profile?.enrollmentNumber ||
    "—";

  const candidateBatch =
    targetSubmission?.studentBatch ||
    user?.profile?.batch ||
    classroom?.batches?.[0] ||
    "—";

  const candidateDivision =
    targetSubmission?.studentDivision ||
    user?.profile?.division ||
    classroom?.divisions?.[0] ||
    classroom?.division ||
    "—";

  const candidateCollege =
    targetSubmission?.studentCollege ||
    (user?.role === "student" ? user?.profile?.college : undefined) ||
    classroom?.college ||
    user?.profile?.college;

  const candidateSemester =
    targetSubmission?.studentSemester ||
    classroom?.semester ||
    (user?.role === "student" ? user?.profile?.semester : undefined) ||
    "";

  const candidateProgram =
    targetSubmission?.studentProgram ||
    (user?.role === "student" ? user?.profile?.program : undefined) ||
    classroom?.program ||
    getDefaultProgramForCollege(candidateCollege);

  const indexChunks = useMemo(
    () => (isSingleMode ? [] : chunkIndexRows(compiledPracticals)),
    [compiledPracticals, isSingleMode]
  );

  const practicalSlicesMap = useMemo(() => {
    const startOffset = isSingleMode ? 1 : 2 + indexChunks.length + 1;
    let runningPage = startOffset;

    return compiledPracticals.map((item) => {
      const blocks = item.journal?.blocks || [];
      const slices = paginatePractical(
        {
          index: item.index,
          assignment: item.assignment,
          journal: item.journal,
          blocks,
        },
        measuredHeights
      );
      const startPage = runningPage;
      const endPage = runningPage + slices.length - 1;
      runningPage = endPage + 1;
      const pageRange = startPage === endPage ? `${startPage}` : `${startPage} – ${endPage}`;
      return {
        ...item,
        blocks,
        slices,
        startPage,
        endPage,
        pageRange,
      };
    });
  }, [compiledPracticals, indexChunks.length, isSingleMode, measuredHeights]);

  const totalPages = useMemo(() => {
    const frontMatterPages = isSingleMode ? 0 : 2 + indexChunks.length;
    const bodyPages = practicalSlicesMap.reduce((sum, p) => sum + p.slices.length, 0);
    return Math.max(1, frontMatterPages + bodyPages);
  }, [indexChunks.length, isSingleMode, practicalSlicesMap]);

  useEffect(() => {
    const root = canvasRef.current;
    if (!root || !isMounted || typeof ResizeObserver === "undefined") return;

    let rafId = 0;
    const collectHeights = () => {
      rafId = 0;
      const nodes = root.querySelectorAll<HTMLElement>("[data-measure-id]");
      if (nodes.length === 0) return;

      setMeasuredHeights((prev) => {
        let changed = false;
        const next: Record<string, number> = { ...prev };
        nodes.forEach((node) => {
          const key = node.dataset.measureId;
          if (!key) return;
          const h = Math.ceil(node.getBoundingClientRect().height);
          if (h > 0 && Math.abs((prev[key] ?? 0) - h) >= 2) {
            next[key] = h;
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    };

    const scheduleCollect = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(collectHeights);
    };

    const observer = new ResizeObserver(scheduleCollect);
    root.querySelectorAll<HTMLElement>("[data-measure-id]").forEach((el) => observer.observe(el));
    scheduleCollect();

    window.addEventListener("beforeprint", collectHeights);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", collectHeights);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isMounted, practicalSlicesMap]);

  const isLoading =
    userLoading || classroomLoading || assignmentsLoading || journalsLoading || (isSingleMode && singleJournalLoading);

  if (!isMounted || isLoading) {
    return (
      <AppLoadingScreen
        title={isSingleMode ? "Preparing Lab Report..." : "Compiling Master Lab Journal..."}
        subtitle="Formatting academic records, equations, and diagrams for export..."
      />
    );
  }

  const backHref = isSingleMode && targetJournalId ? `/editor/${targetJournalId}` : `/classrooms/${classroomId}`;
  const singleItem = isSingleMode ? compiledPracticals[0] : null;

  // Dynamic metadata for Official College Certificate (Page 2)
  const currentYear = new Date().getFullYear();
  const academicYear = `${currentYear}–${currentYear + 1}`;
  const certifiedCount = compiledPracticals.filter(
    (p) =>
      p.journal?.status === "approved" ||
      (p.journal?.marks !== undefined && p.journal?.marks !== null)
  ).length;

  return (
    <div className="min-h-screen bg-neutral-200/80 dark:bg-neutral-950 text-foreground print:bg-white print:dark:bg-white print:min-h-0 print:m-0 print:p-0">
      {/* Top Navigation & Print Toolbar (Strictly hidden during print) */}
      <header className="sticky top-0 z-50 flex items-center justify-between gap-2 px-3 sm:px-8 py-2.5 sm:py-3 bg-card/95 backdrop-blur-xs border-b border-border shadow-xs print:hidden">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <Link
            href={backHref}
            className="flex items-center justify-center size-9 sm:size-8 rounded-md border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-[background-color,color,transform] active:scale-[0.98] cursor-pointer shrink-0"
            aria-label={isSingleMode ? "Back to editor" : "Back to classroom"}
            title={isSingleMode ? "Back to editor" : "Back to classroom"}
          >
            <ArrowLeft className="size-4" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-1.5 sm:gap-2 font-serif truncate">
              {isSingleMode ? <FileText className="size-3.5 sm:size-4 text-primary shrink-0" /> : <BookOpen className="size-3.5 sm:size-4 text-primary shrink-0" />}
              <span className="truncate">{isSingleMode ? "Official lab report export" : "Master lab journal compiler"}</span>
            </h1>
            <p className="text-[11px] text-muted-foreground font-medium truncate">
              {classroom?.name || "Classroom"} ·{" "}
              {isSingleMode
                ? `Exp #${singleItem?.index || 1}: ${singleItem?.assignment?.title || "Practical"} · ${totalPages} ${totalPages === 1 ? "page" : "pages"}`
                : `${compiledPracticals.length} practicals · ${totalPages} pages`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={() => window.print()}
            className="gap-1.5 sm:gap-2 text-xs font-semibold cursor-pointer h-9 sm:h-8 px-2.5 sm:px-3.5 rounded-md active:scale-[0.98]"
          >
            <Printer className="size-3.5" />
            <span className="hidden sm:inline">{isSingleMode ? "Save as PDF" : "Save master journal as PDF"}</span>
            <span className="sm:hidden">Save PDF</span>
          </Button>
        </div>
      </header>

      {/* Scoped CSS to strictly enforce high-contrast academic print typography in dark mode & PDF export */}
      <style dangerouslySetInnerHTML={{ __html: `
        .academic-paper,
        .academic-paper * {
          color-scheme: light !important;
        }
        .academic-paper .text-foreground,
        .academic-paper .text-foreground\\/90 {
          color: #18181b !important;
        }
        .academic-paper .text-muted-foreground,
        .academic-paper .text-muted-foreground\\/90,
        .academic-paper .text-muted-foreground\\/80,
        .academic-paper .text-muted-foreground\\/70,
        .academic-paper .text-muted-foreground\\/60 {
          color: #52525b !important;
        }
        .academic-paper p {
          color: #18181b !important;
        }
        .academic-paper .bg-background {
          background-color: #ffffff !important;
        }
        .academic-paper .bg-card {
          background-color: #ffffff !important;
        }
        .academic-paper .katex,
        .academic-paper .katex * {
          color: #09090b !important;
        }
        .academic-paper pre {
          background-color: #f4f4f5 !important;
          color: #18181b !important;
        }
        .academic-paper pre code {
          color: #18181b !important;
        }
        .academic-paper table {
          background-color: #ffffff !important;
          border-color: #27272a !important;
        }
        .academic-paper tbody {
          background-color: #ffffff !important;
        }
        .academic-paper td {
          color: #18181b !important;
        }
        .academic-paper th {
          color: #09090b !important;
        }
        .academic-paper mark {
          background-color: #fef08a !important;
          color: #1c1917 !important;
          border: 1px solid #fde047 !important;
        }
        /* Preserve institutional teal ink & cyan banner on Official College Certificate */
        .academic-paper .college-certificate-ink {
          color: #127a94 !important;
        }
        .academic-paper .college-certificate-border {
          border-color: #137c96 !important;
        }
        .academic-paper .college-certificate-outer-band {
          border-color: #a6d5e3 !important;
        }
        .academic-paper .college-certificate-banner {
          background-color: #cce7f0 !important;
        }
        .academic-paper .college-certificate-stripe {
          background-color: #a6d5e3 !important;
        }
        .academic-paper .college-certificate-value {
          color: #0f172a !important;
        }
        .academic-paper code:not(pre code):not(.cm-editor *) {
          background-color: #f4f4f5 !important;
          color: #4338ca !important;
          border: 1px solid #e4e4e7 !important;
        }
        .academic-paper .dark\\:text-blue-100\\/80 {
          color: #1e3a8a !important;
        }
        .academic-paper .dark\\:bg-blue-950\\/10,
        .academic-paper .bg-blue-50\\/20 {
          background-color: #eff6ff !important;
        }
        .academic-paper .dark\\:border-blue-900\\/30,
        .academic-paper .border-blue-200\\/60 {
          border-color: #bfdbfe !important;
        }
        .academic-paper .dark\\:text-emerald-100\\/90 {
          color: #064e3b !important;
        }
        .academic-paper .dark\\:bg-emerald-950\\/10,
        .academic-paper .bg-emerald-50\\/20 {
          background-color: #ecfdf5 !important;
        }
        .academic-paper .dark\\:border-emerald-900\\/30,
        .academic-paper .border-emerald-200\\/60 {
          border-color: #a7f3d0 !important;
        }
        @page {
          size: A4 portrait;
          margin: 0mm;
        }
        .academic-paper .a4-sheet-footer {
          color: #52525b !important;
          border-color: #e4e4e7 !important;
        }
        .academic-paper .a4-sheet-footer-page {
          color: #18181b !important;
        }
        @media print {
          :root,
          html,
          html.dark,
          body,
          body.dark,
          .dark {
            color-scheme: light !important;
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #111827 !important;
          }
          *, *::before, *::after {
            box-shadow: none !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          html, body {
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #111827 !important;
          }
          main, section, article {
            background-color: #ffffff !important;
            background-image: none !important;
          }
          .academic-paper.compile-journal-canvas {
            background-color: #ffffff !important;
            color: #111827 !important;
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 auto !important;
            width: 210mm !important;
            max-width: 210mm !important;
            display: block !important;
            gap: 0 !important;
          }
          .academic-paper .a4-sheet {
            width: 210mm !important;
            min-height: 296mm !important;
            height: 296mm !important;
            margin: 0 !important;
            padding: 12mm 14mm !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .academic-paper .a4-sheet--flow {
            height: auto !important;
            min-height: 296mm !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }
          .academic-paper .a4-sheet:not(:last-child) {
            break-after: page !important;
            page-break-after: always !important;
          }
          .academic-paper .a4-sheet-footer {
            color: #52525b !important;
            border-color: #d4d4d8 !important;
          }
          .academic-paper .a4-sheet-footer-page {
            color: #09090b !important;
          }
          .academic-paper h1,
          .academic-paper h2,
          .academic-paper h3,
          .academic-paper h4,
          .academic-paper h5,
          .academic-paper h6,
          .academic-paper p,
          .academic-paper li,
          .academic-paper strong {
            color: #111827 !important;
          }
          .academic-paper mark {
            background-color: #fef08a !important;
            color: #1c1917 !important;
            border: 1px solid #fde047 !important;
          }
          .academic-paper mark * {
            color: #1c1917 !important;
          }
          .academic-paper code:not(pre code):not(.cm-editor *) {
            background-color: #f4f4f5 !important;
            color: #4338ca !important;
            border: 1px solid #e4e4e7 !important;
          }
          .academic-paper .journal-code-block {
            background-color: #ffffff !important;
            border-color: #d4d4d8 !important;
          }
          .academic-paper .journal-code-header {
            background-color: #f4f4f5 !important;
            border-color: #d4d4d8 !important;
          }
          .academic-paper .cm-editor {
            background-color: #ffffff !important;
            color: #1e293b !important;
          }
          .academic-paper .cm-gutters {
            background-color: #f8fafc !important;
            color: #94a3b8 !important;
            border-right: 1px solid #e2e8f0 !important;
          }
          .academic-paper .cm-scroller {
            overflow: visible !important;
          }
          .academic-paper .cm-content,
          .academic-paper .cm-line {
            white-space: pre-wrap !important;
            word-break: break-word !important;
          }
          .academic-paper .katex,
          .academic-paper .katex * {
            color: #000000 !important;
          }
          .academic-paper pre,
          .academic-paper code,
          .academic-paper pre code {
            white-space: pre-wrap !important;
            word-break: break-word !important;
            overflow-x: visible !important;
          }
          .academic-paper table {
            border-color: #000000 !important;
            width: 100% !important;
            max-width: 100% !important;
            table-layout: auto !important;
          }
          .academic-paper td,
          .academic-paper th {
            border-color: #71717a !important;
            color: #000000 !important;
            word-break: break-word !important;
          }
          .academic-paper .reaction-block {
            max-width: 100% !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .academic-paper .college-certificate {
            background-color: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .academic-paper .college-certificate .college-certificate-ink,
          .academic-paper .college-certificate h2.college-certificate-ink,
          .academic-paper .college-certificate p.college-certificate-ink {
            color: #127a94 !important;
          }
          .academic-paper .college-certificate .college-certificate-border {
            border-color: #137c96 !important;
          }
          .academic-paper .college-certificate .college-certificate-outer-band {
            border-color: #a6d5e3 !important;
          }
          .academic-paper .college-certificate .college-certificate-banner {
            background-color: #cce7f0 !important;
          }
          .academic-paper .college-certificate .college-certificate-stripe {
            background-color: #a6d5e3 !important;
          }
          .academic-paper .college-certificate .college-certificate-value {
            color: #0f172a !important;
          }
          .academic-paper .reaction-equation-container {
            max-width: 100% !important;
            font-size: clamp(8.5pt, 1.1vw, 10.5pt) !important;
            overflow: visible !important;
          }
          .academic-paper .reaction-scheme-container {
            display: flex !important;
            flex-wrap: wrap !important;
            justify-content: center !important;
            align-items: center !important;
            gap: 4mm !important;
            max-width: 100% !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .academic-paper .chemical-molecule-svg {
            max-width: 36mm !important;
            max-height: 25mm !important;
            width: auto !important;
            height: auto !important;
          }
        }
      `}} />

      {/* Main Word-Style Paginated A4 Document Workspace */}
      <main
        ref={canvasRef}
        id="main-content"
        className="academic-paper compile-journal-canvas w-full max-w-[210mm] mx-auto my-4 sm:my-8 print:my-0 px-2 sm:px-0 pb-24 sm:pb-12 print:pb-0 flex flex-col gap-5 sm:gap-7 print:block select-text"
        style={{
          colorScheme: "light",
          ["--foreground" as any]: "240 10% 3.9%",
          ["--background" as any]: "0 0% 100%",
          ["--muted-foreground" as any]: "240 3.8% 46.1%",
          ["--muted" as any]: "240 4.8% 95.9%",
          ["--card" as any]: "0 0% 100%",
          ["--card-foreground" as any]: "240 10% 3.9%",
          ["--border" as any]: "240 5.9% 90%",
        }}
      >
        {(() => {
          const footerLabel = `${classroom?.name || "Laboratory Journal"}${
            classroom?.code ? ` (${classroom.code})` : ""
          }${!isSingleMode && candidateEnrollment !== "—" ? ` · ${candidateEnrollment}` : ""}`;

          const renderSheet = (
            key: string,
            pageNumber: number,
            bodyContent: React.ReactNode,
            flowOverflow = false
          ) => (
            <article
              key={key}
              data-page-number={pageNumber}
              className={`a4-sheet ${
                flowOverflow ? "a4-sheet--flow" : ""
              } w-full min-w-0 min-h-[540px] sm:min-h-[297mm] px-4 py-5 sm:px-[14mm] sm:py-[12mm] bg-white text-zinc-950 border border-zinc-300/90 shadow-lg rounded-md sm:rounded-[3px] flex flex-col justify-between`}
            >
              <div className="a4-sheet-body flex-1 flex flex-col min-h-0 min-w-0">
                {bodyContent}
              </div>

              <footer className="a4-sheet-footer pt-2.5 mt-4 border-t border-zinc-200 flex items-center justify-between gap-4 text-[10px] font-mono select-none shrink-0">
                <span className="truncate">{footerLabel}</span>
                <span className="a4-sheet-footer-page tabular-nums font-semibold shrink-0">
                  Page {pageNumber} of {totalPages}
                </span>
              </footer>
            </article>
          );

          const sheets: React.ReactNode[] = [];
          let sheetCounter = 0;

          if (!isSingleMode) {
            // PAGE 1: INSTITUTIONAL COVER PAGE
            sheetCounter += 1;
            sheets.push(
              renderSheet(
                "cover-page",
                sheetCounter,
                <section className="flex-1 flex flex-col justify-between min-h-0 border-4 border-double border-zinc-800 p-6 sm:p-12 text-center select-none bg-white">
                  <div className="flex flex-col items-center gap-3">
                    <div className="size-16 rounded-full bg-zinc-100 border-2 border-zinc-800 flex items-center justify-center text-zinc-900 shadow-xs mb-1">
                      <GraduationCap className="size-9" />
                    </div>
                    <h2 className="text-xl sm:text-2xl font-black uppercase tracking-wider text-zinc-900 font-serif">
                      {classroom?.institutionName || "FACULTY OF ENGINEERING & TECHNOLOGY"}
                    </h2>
                    <h3 className="text-sm sm:text-base font-bold uppercase tracking-widest text-zinc-700 font-serif">
                      DEPARTMENT OF {classroom?.department || "COMPUTER & PHYSICAL SCIENCES"}
                    </h3>
                    <div className="w-32 h-0.5 bg-zinc-800 my-1" />
                  </div>

                  <div className="my-6 flex flex-col items-center gap-4">
                    <span className="text-xs font-black uppercase tracking-[0.25em] text-zinc-500 bg-zinc-100 px-4 py-1 rounded-full border border-zinc-300">
                      OFFICIAL LABORATORY RECORD
                    </span>
                    <h1 className="text-2xl sm:text-4xl font-black text-zinc-950 uppercase tracking-tight font-serif">
                      {classroom?.name || "LABORATORY COURSEWORK"}
                    </h1>
                    <p className="text-sm font-semibold text-zinc-600 max-w-md">
                      {classroom?.subject ? `Course Subject: ${classroom.subject}` : "Comprehensive Practical Manual & Research Journal"}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-zinc-700 bg-zinc-50 px-3 py-1 rounded border border-zinc-300">
                      <span>Code: {classroom?.code || "LAB-101"}</span>
                      <span>•</span>
                      <span>Semester {classroom?.semester || "IV"}</span>
                      <span>•</span>
                      <span>Academic Year {academicYear}</span>
                    </div>
                  </div>

                  <div className="w-full max-w-md mx-auto border-2 border-zinc-800 p-5 rounded-md text-left bg-zinc-50/50">
                    <div className="text-xs font-black uppercase tracking-wider text-zinc-500 border-b border-zinc-300 pb-2 mb-3">
                      Candidate Information
                    </div>
                    <div className="grid grid-cols-2 gap-y-2.5 text-xs">
                      <span className="font-bold text-zinc-600">Student Name:</span>
                      <strong className="text-zinc-950 font-bold">{candidateName}</strong>

                      <span className="font-bold text-zinc-600">Enrollment / Roll No:</span>
                      <strong className="text-zinc-950 font-mono font-bold">{candidateEnrollment}</strong>

                      <span className="font-bold text-zinc-600">Division / Batch:</span>
                      <strong className="text-zinc-950 font-bold">
                        {candidateDivision !== "—" ? `Div ${candidateDivision}` : ""}{candidateBatch !== "—" ? ` • ${candidateBatch}` : (candidateDivision !== "—" ? "" : "—")}
                      </strong>

                      <span className="font-bold text-zinc-600">Date of Compilation:</span>
                      <span className="text-zinc-950 font-medium tabular-nums">{formatDateIST(new Date())}</span>
                    </div>
                  </div>

                  <div className="text-[11px] text-zinc-500 uppercase tracking-widest pt-4">
                    Certified by University Academic Evaluation Board
                  </div>
                </section>
              )
            );

            // PAGE 2: OFFICIAL COMPLETION CERTIFICATE
            sheetCounter += 1;
            sheets.push(
              renderSheet(
                "certificate-page",
                sheetCounter,
                <CollegeCertificate
                  rollNumber={candidateEnrollment}
                  studentName={candidateName}
                  programName={candidateProgram}
                  semester={String(candidateSemester)}
                  laboratoryName={classroom?.name || classroom?.subject || ""}
                  academicYear={academicYear}
                  certifiedCount={certifiedCount}
                  totalPracticals={compiledPracticals.length}
                />
              )
            );

            // PAGE 3+: CONSOLIDATED INDEX TABLE (GRADES ONLY, STRICTLY NO REMARKS)
            indexChunks.forEach((chunk, chunkIdx) => {
              sheetCounter += 1;
              const isFirstIndex = chunkIdx === 0;
              const isLastIndex = chunkIdx === indexChunks.length - 1;
              sheets.push(
                renderSheet(
                  `index-page-${chunkIdx}`,
                  sheetCounter,
                  <section className="flex-1 flex flex-col min-h-0 min-w-0 select-none bg-white">
                    <div className="text-center border-b-2 border-zinc-800 pb-3 mb-5">
                      <h2 className="text-xl sm:text-2xl font-black uppercase tracking-wider text-zinc-900 font-serif">
                        {isFirstIndex ? "INDEX OF EXPERIMENTS" : "INDEX OF EXPERIMENTS (CONTD.)"}
                      </h2>
                      <p className="text-xs font-semibold text-zinc-600 uppercase tracking-widest mt-1">
                        Academic Record of Practical Assignments & Evaluated Grades
                      </p>
                    </div>

                    <div className="overflow-x-auto border border-zinc-800 rounded-md print:overflow-visible">
                      <table className="min-w-full divide-y divide-zinc-800 text-xs text-zinc-900 print:w-full print:table-auto">
                        <thead className="bg-zinc-100 font-bold uppercase tracking-wider">
                          <tr className="divide-x divide-zinc-800">
                            <th className="w-12 px-2 py-2.5 text-center">Sr.</th>
                            <th className="px-3.5 py-2.5 text-left">Experiment Title</th>
                            <th className="w-24 px-2.5 py-2.5 text-center">Date Performed</th>
                            <th className="w-24 px-2.5 py-2.5 text-center">Date Submitted</th>
                            <th className="w-20 px-2 py-2.5 text-center">Page No.</th>
                            <th className="w-20 px-2 py-2.5 text-center">Grade</th>
                            <th className="w-24 px-2.5 py-2.5 text-center">Faculty Sign</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-300">
                          {chunk.map((item) => {
                            const matchedPractical = practicalSlicesMap.find(
                              (p) => p.index === item.index
                            );
                            const realPageRange = matchedPractical?.pageRange || item.pageRange;
                            const marksStr =
                              item.journal?.marks !== undefined && item.journal?.marks !== null
                                ? `${item.journal.marks}/${item.assignment.maxMarks || 10}`
                                : item.journal?.status === "submitted"
                                ? "Submitted"
                                : "Draft";

                            const perfDate = item.assignment.createdAt
                              ? formatDateIST(item.assignment.createdAt)
                              : "—";

                            const subDate = item.journal?.submittedAt
                              ? formatDateIST(item.journal.submittedAt)
                              : "—";

                            return (
                              <tr key={item.index} className="divide-x divide-zinc-800 hover:bg-zinc-50 font-medium">
                                <td className="px-2 py-2.5 text-center font-bold tabular-nums">{item.index}</td>
                                <td className="px-3.5 py-2.5 text-left font-semibold text-zinc-950">
                                  {item.assignment.title}
                                </td>
                                <td className="px-2.5 py-2.5 text-center text-zinc-600 tabular-nums">{perfDate}</td>
                                <td className="px-2.5 py-2.5 text-center text-zinc-600 tabular-nums">{subDate}</td>
                                <td className="px-2 py-2.5 text-center font-bold text-zinc-700 tabular-nums">
                                  {realPageRange}
                                </td>
                                <td className="px-2 py-2.5 text-center font-bold text-zinc-950 tabular-nums">
                                  {marksStr}
                                </td>
                                <td className="px-2.5 py-2.5 text-center">
                                  <div className="h-4 border-b border-dashed border-zinc-400 w-16 mx-auto" />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {isLastIndex && (
                      <div className="mt-6 text-[11px] text-zinc-500 italic">
                        * Note: Page numbers represent continuous pagination throughout the compiled master laboratory manual.
                      </div>
                    )}
                  </section>
                )
              );
            });
          }

          // PRACTICAL EXPERIMENT PAGES (MEASURED A4 SLICES FOR BOTH SINGLE & MASTER MODE)
          practicalSlicesMap.forEach((item) => {
            item.slices.forEach((slice) => {
              sheetCounter += 1;
              const pageNum = sheetCounter;
              const keyPrefix = `p-${item.index}`;
              const hasOversizedBlock = slice.blocks.some(
                (b: PaginatedBlock) =>
                  (measuredHeights[`${keyPrefix}-block-${b.id}`] ?? 0) >
                  A4_MAX_BODY_HEIGHT_PX
              );

              sheets.push(
                renderSheet(
                  `${keyPrefix}-slice-${slice.sliceIndex}`,
                  pageNum,
                  <section className="flex-1 flex flex-col min-h-0 min-w-0">
                    {/* Practical Header Bar (First slice of each Practical) */}
                    {slice.isFirstSlice ? (
                      <div
                        data-measure-id={`${keyPrefix}-header`}
                        className="border-b-2 border-zinc-900 pb-4 mb-5 shrink-0"
                      >
                        {isSingleMode && (
                          <div className="flex items-start sm:items-center justify-between border-b border-zinc-200 pb-2 mb-3 text-xs text-zinc-600 font-serif gap-2">
                            <div className="flex items-start sm:items-center gap-2 min-w-0 pr-2">
                              <GraduationCap className="size-4 text-zinc-800 shrink-0 mt-0.5 sm:mt-0" />
                              <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2 min-w-0">
                                <span className="font-bold uppercase tracking-wider text-zinc-900">
                                  {classroom?.institutionName || "FACULTY OF ENGINEERING & TECHNOLOGY"}
                                </span>
                                <span className="hidden sm:inline" aria-hidden="true">•</span>
                                <span className="uppercase text-zinc-600">
                                  DEPT. OF {classroom?.department || "COMPUTER & PHYSICAL SCIENCES"}
                                </span>
                              </div>
                            </div>
                            <div className="text-[11px] font-medium text-zinc-500 shrink-0 whitespace-nowrap">
                              Code: {classroom?.code || "LAB-101"}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs text-zinc-600 font-medium mb-1">
                          <span>PRACTICAL EXPERIMENT #{item.index}</span>
                          {!isSingleMode && <span>Pages {item.pageRange}</span>}
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div>
                            <h2 className="text-xl sm:text-2xl font-black text-zinc-950 tracking-tight font-serif">
                              {item.assignment.title}
                            </h2>
                            {item.assignment.aim && (
                              <p className="text-xs text-zinc-700 mt-1 max-w-2xl">
                                <strong className="text-zinc-900 font-bold">Aim: </strong>
                                {item.assignment.aim}
                              </p>
                            )}
                          </div>

                          {item.journal?.marks !== undefined && item.journal?.marks !== null && (
                            <div className="border-2 border-zinc-900 bg-zinc-50 px-3.5 py-1.5 rounded text-center shrink-0 self-start">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">Evaluated Grade</div>
                              <div className="text-sm font-black text-zinc-950 tabular-nums">
                                {item.journal.marks} / {item.assignment.maxMarks || 10}
                              </div>
                            </div>
                          )}
                        </div>

                        {isSingleMode && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-2 mt-4 pt-3 border-t border-zinc-200 text-xs text-zinc-700 bg-zinc-50/70 p-3 rounded border border-zinc-200">
                            <div>
                              <span className="text-[10px] font-bold uppercase text-zinc-500 block">Candidate Name</span>
                              <strong className="text-zinc-950 font-bold">{candidateName}</strong>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase text-zinc-500 block">Enrollment / Roll No</span>
                              <strong className="text-zinc-950 font-mono font-bold">{candidateEnrollment}</strong>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase text-zinc-500 block">Division / Batch</span>
                              <strong className="text-zinc-950 font-bold">
                                {candidateDivision !== "—" ? `Div ${candidateDivision}` : ""}{candidateBatch !== "—" ? ` • ${candidateBatch}` : (candidateDivision !== "—" ? "" : "—")}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase text-zinc-500 block">Submission Date</span>
                              <span className="text-zinc-950 font-medium tabular-nums">
                                {formatDateIST(item.journal?.submittedAt || new Date())}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-400 border-b border-zinc-200 pb-2 mb-5 shrink-0">
                        <span>Practical Experiment #{item.index} — {item.assignment.title}</span>
                        <span>Continued</span>
                      </div>
                    )}

                    {/* Practical Blocks for this A4 Sheet */}
                    {slice.showEmptyPlaceholder ? (
                      <div
                        data-measure-id={`${keyPrefix}-empty`}
                        className="p-8 border border-dashed border-zinc-300 rounded-xl text-center text-zinc-400 text-xs font-medium"
                      >
                        No observation data recorded for this practical experiment.
                      </div>
                    ) : slice.blocks.length > 0 ? (
                      <div className="flex flex-col gap-5">
                        {slice.blocks.map((block: PaginatedBlock) => (
                          <div
                            key={block.id}
                            data-measure-id={`${keyPrefix}-block-${block.id}`}
                            className="page-break-avoid flow-root"
                          >
                            <BlockRenderer
                              id={block.id}
                              type={block.type}
                              content={block.content}
                              previewMode={true}
                              allBlocks={item.blocks}
                              forceLightTheme={true}
                            />
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {/* Official Faculty Verification & Signature Block */}
                    {slice.includeSignature && (
                      <div
                        data-measure-id={`${keyPrefix}-sig`}
                        className="mt-auto pt-8"
                      >
                        <div className="pt-5 border-t-2 border-zinc-900 page-break-avoid select-none">
                          <div className="flex items-center justify-between text-xs text-zinc-600">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="size-4 text-emerald-600" />
                              <span className="font-semibold text-zinc-800">
                                Status: {item.journal?.status === "approved" ? "Official Evaluated Submission" : "Laboratory Practical Submission"}
                              </span>
                            </div>
                            <div className="flex flex-col items-center gap-1">
                              <div className="w-36 border-b border-zinc-800 mb-1" />
                              <strong className="text-zinc-900 font-bold">Course Instructor Sign  & Date</strong>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </section>,
                  hasOversizedBlock
                )
              );
            });
          });

          return sheets;
        })()}
      </main>

      {/* Mobile Floating PDF Action Bar */}
      <div className="sm:hidden fixed bottom-4 inset-x-4 z-40 print:hidden">
        <Button
          onClick={() => window.print()}
          className="w-full h-11 rounded-2xl shadow-xl gap-2 text-xs font-bold tap-feedback"
        >
          <Printer className="size-4" />
          <span>{isSingleMode ? "Save Lab Report as PDF" : "Save Master Journal as PDF"}</span>
        </Button>
      </div>
    </div>
  );
}
