"use client";

import { use, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DragDropContext, Droppable, Draggable, DropResult } from "@hello-pangea/dnd";
import {
  Loader2,
  Plus,
  MessageSquare,
  History,
  CheckCircle2,
  Award,
  AlertTriangle,
  Lock,
  GraduationCap,
  Save,
  Lightbulb,
  Highlighter,
  HelpCircle,
  Clock,
} from "lucide-react";

import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { formatDateIST, formatTimeIST, formatDateTimeIST } from "@/lib/date";
import { Button } from "@/components/ui/button";
import { useDocumentStore, getLocalSnapshot, clearLocalSnapshot } from "./use-document-store";
import EditorToolbar from "./editor-toolbar";
import BlockWrapper from "./block-wrapper";
import BlockRenderer from "./block-renderer";
import FloatingToolbox from "./floating-toolbox";
import { MobileKeyboardToolbar } from "./mobile-keyboard-toolbar";
import TableOfContents from "./table-of-contents";
import ConflictDialog from "./conflict-dialog";
import ReviewDrawer from "./review-drawer";
import { SubmitDialog } from "./submit-dialog";
import { AnnotationToolbar, AnnotationType } from "@/components/editor/annotation-toolbar";
import BlockAnnotations, { getDominantBorderColor } from "@/components/editor/block-annotations";
import { VersionHistoryDrawer } from "@/components/editor/version-history-drawer";
import EditorHelpModal from "./editor-help-modal";
import { AppLoadingScreen } from "@/components/ui/app-loading-screen";
import { TermSealedDialog } from "./term-sealed-dialog";
import { MobileAdaptiveSheet } from "@/components/ui/mobile-adaptive-sheet";

interface PageProps {
  params: Promise<{ journalId: string }>;
}

export default function EditorPage({ params }: PageProps) {
  const { journalId } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();
  const assignmentIdParam = searchParams.get("assignmentId");
  const blockIdParam = searchParams.get("blockId");
  const queryClient = useQueryClient();

  const [mounted, setMounted] = useState(false);
  const [showConflictDialog, setShowConflictDialog] = useState(false);
  const [showReviewDrawer, setShowReviewDrawer] = useState(true);
  const [mobileReviewSheetOpen, setMobileReviewSheetOpen] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showVersionDrawer, setShowVersionDrawer] = useState(false);
  const [showTermSealedModal, setShowTermSealedModal] = useState(false);
  const [activeAnnotationBlockId, setActiveAnnotationBlockId] = useState<string | null>(null);
  const [localRecoverySnapshot, setLocalRecoverySnapshot] = useState<any>(null);
  const [highlightedRevNumber, setHighlightedRevNumber] = useState<number | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);

  // Handle auto-initialization for /editor/new?assignmentId=...
  const createJournalMutation = useMutation({
    mutationFn: (asgId: string) => api.post<any>("/journals", { assignmentId: asgId }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["student-journals"] });
      router.replace(`/editor/${data.id}`);
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to initialize journal workspace");
    },
  });

  useEffect(() => {
    if (
      journalId === "new" &&
      assignmentIdParam &&
      !createJournalMutation.isPending &&
      !createJournalMutation.isSuccess
    ) {
      createJournalMutation.mutate(assignmentIdParam);
    }
  }, [journalId, assignmentIdParam]);

  const {
    blocks,
    title,
    status,
    isDirty,
    isSaving,
    syncStatus,
    clientRevision,
    previewMode,
    dirtyBlockIds,
    serverBlockIds,
    isStructureDirty,
    isOrderDirty,
    isTitleDirty,
    init,
    moveBlock,
    addBlock,
    setSaving,
    setDirty,
    setSyncStatus,
    setRevision,
    acknowledgeSave,
    togglePreview,
    loadLocalRecovery,
  } = useDocumentStore();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Global Keyboard shortcut listener for Help & Student Guide ('?' or 'F1')
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is currently typing in an input, textarea, contenteditable, or textbox
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.getAttribute("role") === "textbox")
      ) {
        return;
      }

      if (e.key === "?" || e.key === "F1") {
        e.preventDefault();
        setShowHelpModal((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // 1. Fetch User Profile
  const { data: user, isLoading: userLoading } = useQuery<any>({
    queryKey: ["profile"],
    queryFn: () => api.get("/profile"),
  });

  // 2. Fetch Journal Details (only if not 'new')
  const { data: journal, isLoading: journalLoading, isFetching: journalFetching, error: journalError, refetch: refetchJournal } = useQuery<any>({
    queryKey: ["journal", journalId],
    queryFn: () => api.get(`/journals/${journalId}`),
    enabled: journalId !== "new",
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });

  // 3. Fetch Assignment Details
  const { data: assignment } = useQuery<any>({
    queryKey: ["assignment", journal?.assignmentId],
    queryFn: () => api.get(`/assignments/${journal.assignmentId}`),
    enabled: !!journal?.assignmentId,
  });

  // 4. Fetch Annotations / Comments
  const { data: annotations, refetch: refetchAnnotations } = useQuery<any[]>({
    queryKey: ["annotations", journalId],
    queryFn: () => api.get(`/journals/${journalId}/annotations`),
  });

  // 5. Fetch Versions History
  const { data: versions } = useQuery<any[]>({
    queryKey: ["versions", journalId],
    queryFn: () => api.get(`/journals/${journalId}/versions`),
    enabled: showVersionDrawer,
  });

  // Initialize Zustand Store ONCE on initial load from fresh MongoDB response
  const initializedJournalIdRef = useRef<string | null>(null);
  useEffect(() => {
    // Only initialize when fresh server data from MongoDB has arrived and is not in-flight
    if (journal && !journalFetching && initializedJournalIdRef.current !== journal.id) {
      initializedJournalIdRef.current = journal.id;
      const serverRev = journal.currentVersion || 1;
      init(journal.id, journal.title, journal.blocks, journal.status, serverRev, journal.activeRevisionNumber || 1);

      const snapshot = getLocalSnapshot(journal.id);
      if (snapshot && snapshot.savedAt && new Date(snapshot.savedAt) > new Date(journal.updatedAt)) {
        setLocalRecoverySnapshot(snapshot);
      }
    }
  }, [journal, journalFetching, init]);

  // Clean tear-down on unmount so re-opening this or another journal always initializes cleanly
  useEffect(() => {
    return () => {
      initializedJournalIdRef.current = null;
    };
  }, [journalId]);

  // Set default previewMode = true for teachers
  useEffect(() => {
    if (user?.role === "teacher" && !previewMode) {
      togglePreview();
    }
  }, [user, previewMode, togglePreview]);

  // Auto-scroll to target block when opened via deep-link (e.g. comment/annotation notifications)
  useEffect(() => {
    if (blockIdParam && journal && !journalLoading) {
      setActiveAnnotationBlockId(blockIdParam);
      setShowReviewDrawer(true);
      const timer = setTimeout(() => {
        const el = document.getElementById(`block-${blockIdParam}`) || document.getElementById(blockIdParam);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.classList.add("ring-2", "ring-indigo-500", "ring-offset-4");
          setTimeout(() => {
            el.classList.remove("ring-2", "ring-indigo-500", "ring-offset-4");
          }, 2500);
        }
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [blockIdParam, journal, journalLoading]);

  // Helper to build save payload with snapshot map of content at time of dispatch
  const buildSavePayload = (state: ReturnType<typeof useDocumentStore.getState>) => {
    const savedBlockSnapshotMap: Record<string, string> = {};
    (state.blocks || []).forEach((b: any) => {
      if ((state.dirtyBlockIds || []).includes(b.id)) {
        savedBlockSnapshotMap[b.id] = JSON.stringify(b.content || {});
      }
    });
    return {
      title: state.title,
      blocks: state.blocks,
      clientRevision: state.clientRevision,
      dirtyBlockIds: state.dirtyBlockIds,
      serverBlockIds: state.serverBlockIds,
      isStructureDirty: state.isStructureDirty,
      isOrderDirty: state.isOrderDirty,
      isTitleDirty: state.isTitleDirty,
      savedBlockSnapshotMap,
    };
  };

  // Smart Delta Auto-Save Mutation
  const saveMutation = useMutation({
    mutationFn: async (data: {
      title?: string;
      blocks?: any[];
      clientRevision: number;
      dirtyBlockIds?: string[];
      serverBlockIds?: string[];
      isStructureDirty?: boolean;
      isOrderDirty?: boolean;
      isTitleDirty?: boolean;
      savedBlockSnapshotMap?: Record<string, string>;
    }) => {
      const dirtyIds = data.dirtyBlockIds || [];
      const blocks = data.blocks || [];
      const titleToSave = data.isTitleDirty ? data.title : undefined;
      const knownServerIds = data.serverBlockIds || [];

      // If document structure changed (blocks added, deleted, duplicated) OR any dirty block is NOT on the server:
      // We MUST use Strategy 4 (Full batch sync) to safely sync the entire blocks array in MongoDB.
      const hasUnknownBlocks = dirtyIds.some((id) => !knownServerIds.includes(id));
      const isStructural = Boolean(data.isStructureDirty || hasUnknownBlocks);

      if (!isStructural) {
        // Strategy 1: Only block order changed (Drag & Drop or up/down reordering)
        if (data.isOrderDirty && dirtyIds.length === 0 && !data.isTitleDirty) {
          return await api.put<any>(`/journals/${journalId}/block-order`, {
            blockOrder: blocks.map((b: any) => b.id),
            clientRevision: data.clientRevision,
          });
        }

        // Strategy 2: Single block content edit (90% of user typing)
        if (dirtyIds.length === 1 && !data.isTitleDirty && !data.isOrderDirty) {
          const singleId = dirtyIds[0];
          const targetBlock = blocks.find((b: any) => b.id === singleId);
          if (targetBlock) {
            try {
              return await api.patch<any>(`/journals/${journalId}/blocks/${singleId}`, {
                content: targetBlock.content,
                clientRevision: data.clientRevision,
              });
            } catch (err: any) {
              // Self-healing: If block was somehow not found on server, fallback to full sync
              if (err.status === 404 || err.message?.includes("not found")) {
                return await api.patch<any>(`/journals/${journalId}/blocks`, {
                  title: data.title,
                  blocks: blocks,
                  clientRevision: data.clientRevision,
                });
              }
              throw err;
            }
          }
        }

        // Strategy 3: Multi-block delta (2 to 15 dirty blocks)
        if (dirtyIds.length > 1 && dirtyIds.length <= 15 && !data.isOrderDirty) {
          const dirtyBlocksList = blocks
            .filter((b: any) => dirtyIds.includes(b.id))
            .map((b: any) => ({ id: b.id, content: b.content }));

          try {
            return await api.patch<any>(`/journals/${journalId}/blocks/delta`, {
              title: titleToSave,
              dirtyBlocks: dirtyBlocksList,
              clientRevision: data.clientRevision,
            });
          } catch (err: any) {
            if (err.status === 404 || err.message?.includes("not found")) {
              return await api.patch<any>(`/journals/${journalId}/blocks`, {
                title: data.title,
                blocks: blocks,
                clientRevision: data.clientRevision,
              });
            }
            throw err;
          }
        }
      }

      // Strategy 4: Fallback batch sync (Large paste, structural reorder with text edits, block addition/deletion, etc.)
      return await api.patch<any>(`/journals/${journalId}/blocks`, {
        title: data.title,
        blocks: blocks,
        clientRevision: data.clientRevision,
      });
    },
    onMutate: () => setSaving(true),
    onSuccess: (data: any, variables: any) => {
      setSaving(false);
      const nextRev = data.serverRevision || data.currentVersion || clientRevision + 1;
      const savedAt = data.savedAt || data.updatedAt;

      const dirtyIds = variables.dirtyBlockIds || [];
      const knownServerIds = variables.serverBlockIds || [];
      const hasUnknownBlocks = dirtyIds.some((id: string) => !knownServerIds.includes(id));
      const isStructural = Boolean(variables.isStructureDirty || hasUnknownBlocks);

      // If Strategy 4 ran, full blocks array was synced, so structure is clean
      const savedStructureClean = isStructural;
      const savedOrderClean = Boolean(variables.isOrderDirty);
      const savedTitleClean = Boolean(variables.isTitleDirty);

      acknowledgeSave(
        nextRev,
        savedAt,
        variables.savedBlockSnapshotMap || {},
        savedStructureClean,
        savedOrderClean,
        savedTitleClean
      );
      setShowConflictDialog(false);

      // Keep React Query's in-memory cache synchronized with the newly saved revision & content
      queryClient.setQueryData(["journal", journalId], (old: any) => {
        if (!old) return old;
        return {
          ...old,
          title: variables.title !== undefined ? variables.title : old.title,
          blocks: variables.blocks !== undefined ? variables.blocks : old.blocks,
          currentVersion: nextRev,
          updatedAt: savedAt || new Date().toISOString(),
        };
      });
    },
    onError: (err: any) => {
      setSaving(false);
      const is423 =
        err?.status === 423 ||
        err?.code === "LOCKED" ||
        err?.message?.includes("423") ||
        err?.message?.toLowerCase().includes("sealed") ||
        err?.message?.toLowerCase().includes("frozen");

      if (is423) {
        setSyncStatus("unsaved");
        if (typeof window !== "undefined") {
          try {
            const state = useDocumentStore.getState();
            localStorage.setItem(
              `ejournal_recovery_${journalId}`,
              JSON.stringify({
                journalId,
                title: state.title,
                blocks: state.blocks,
                timestamp: new Date().toISOString(),
                sealedReason: err?.message || "Academic term officially sealed",
              })
            );
          } catch (e) {
            console.error("Local recovery backup failed:", e);
          }
        }
        setShowTermSealedModal(true);
        toast.error("Academic term is officially sealed. Remote saves are locked.", {
          title: "🔒 Term Sealed",
        });
      } else if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
      } else if (err.status === 409 || err.code === "REVISION_CONFLICT" || err.message?.includes("409")) {
        setSyncStatus("conflict");
        setShowConflictDialog(true);
      } else {
        setSyncStatus("unsaved");
      }
    },
  });

  // Submit Mutation
  const submitMutation = useMutation({
    mutationFn: () => api.post<any>(`/journals/${journalId}/submit`),
    onSuccess: (data) => {
      useDocumentStore.getState().setStatus(data.status);
      setShowSubmitModal(false);
      queryClient.invalidateQueries({ queryKey: ["journal", journalId] });
      toast.success("Journal handed in successfully! It is now locked for review.", { title: "🎉 Handed In" });
    },
    onError: (err: any) => {
      const is423 =
        err?.status === 423 ||
        err?.code === "LOCKED" ||
        err?.message?.includes("423") ||
        err?.message?.toLowerCase().includes("sealed") ||
        err?.message?.toLowerCase().includes("frozen");

      if (is423) {
        setShowSubmitModal(false);
        setShowTermSealedModal(true);
        toast.error("Academic term has been sealed. Submission locked.", { title: "🔒 Term Sealed" });
      } else {
        toast.error(err.message || "Failed to hand in journal.");
      }
    },
  });

  // Unsubmit Mutation
  const unsubmitMutation = useMutation({
    mutationFn: () => api.post<any>(`/journals/${journalId}/unsubmit`),
    onSuccess: (data) => {
      useDocumentStore.getState().setStatus(data.status);
      queryClient.invalidateQueries({ queryKey: ["journal", journalId] });
      toast.success("Submission undone successfully! The journal is unlocked for editing.", { title: "↩ Unsubmitted" });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to undo submission.");
    },
  });

  // Create Annotation Mutation
  const addAnnotationMutation = useMutation({
    mutationFn: (data: { blockId: string; type: string; content: string }) =>
      api.post(`/journals/${journalId}/annotations`, data),
    onSuccess: () => {
      refetchAnnotations();
      setActiveAnnotationBlockId(null);
      toast.success("Annotation added to document block.");
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to add annotation.");
    },
  });

  // Apply Teacher Suggestion Mutation
  const applySuggestionMutation = useMutation({
    mutationFn: (commentId: string) => api.post<any>(`/comments/${commentId}/apply-suggestion`),
    onSuccess: (updatedJournal: any) => {
      if (updatedJournal && updatedJournal.blocks) {
        useDocumentStore.getState().init(
          updatedJournal.id,
          updatedJournal.title,
          updatedJournal.blocks,
          updatedJournal.status,
          updatedJournal.currentVersion || clientRevision
        );
      }
      refetchJournal();
      refetchAnnotations();
      toast.success("Teacher suggestion applied to document block!", { title: "✨ Applied" });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to apply suggestion.");
    },
  });

  // Reply to Question / Comment Thread Mutation
  const replyQuestionMutation = useMutation({
    mutationFn: (data: { blockId: string; parentCommentId: string; message: string }) =>
      api.post(`/comments`, {
        journalId,
        blockId: data.blockId,
        parentCommentId: data.parentCommentId,
        message: data.message,
        content: data.message,
        type: "Comment",
      }),
    onSuccess: () => {
      refetchAnnotations();
      toast.success("Reply posted to thread.", { title: "💬 Replied" });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to post reply.");
    },
  });

  // Resolve / Reject Annotation Mutation
  const resolveAnnotationMutation = useMutation({
    mutationFn: (commentId: string) => api.put(`/comments/${commentId}/resolve`, {}),
    onSuccess: () => {
      refetchAnnotations();
      toast.success("Annotation thread resolved.");
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to resolve annotation.");
    },
  });

  // Manual Checkpoint Mutation
  const createCheckpointMutation = useMutation({
    mutationFn: (remarks: string) =>
      api.post(`/journals/${journalId}/checkpoint`, { remarks }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["versions", journalId] });
      toast.success("Document checkpoint saved to version timeline!", { title: "📌 Checkpoint Created" });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to create version checkpoint.");
    },
  });

  // Restore Version Mutation
  const restoreVersionMutation = useMutation({
    mutationFn: (revisionNumber: number) =>
      api.post<any>(`/journals/${journalId}/versions/${revisionNumber}/restore`),
    onSuccess: (data: any) => {
      if (data?.isAlreadyCurrent) {
        setHighlightedRevNumber(data.identicalRevisionNumber || null);
        toast.info(data.message || "Document is already identical to this revision snapshot.", {
          title: "ℹ️ Already Current",
        });
        return;
      }
      setHighlightedRevNumber(null);
      if (data) {
        useDocumentStore.getState().init(
          data.id,
          data.title,
          data.blocks || [],
          data.status,
          data.currentVersion || clientRevision + 1,
          data.activeRevisionNumber || 1
        );
        clearLocalSnapshot(journalId);
      }
      refetchJournal();
      queryClient.invalidateQueries({ queryKey: ["versions", journalId] });
      setShowVersionDrawer(false);
      toast.success("Document restored to specified revision snapshot!", { title: "↺ Restored" });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to restore version snapshot.");
    },
  });

  // Direct Restore & Submit Past Version Mutation
  const restoreAndSubmitMutation = useMutation({
    mutationFn: async (revisionNumber: number) => {
      const restoreRes = await api.post<any>(`/journals/${journalId}/versions/${revisionNumber}/restore`);
      if (restoreRes) {
        useDocumentStore.getState().init(
          restoreRes.id,
          restoreRes.title,
          restoreRes.blocks || [],
          restoreRes.status,
          restoreRes.currentVersion || clientRevision + 1,
          restoreRes.activeRevisionNumber || 1
        );
        clearLocalSnapshot(journalId);
      }
      const submitRes = await api.post<any>(`/journals/${journalId}/submit`);
      return submitRes;
    },
    onSuccess: (data: any) => {
      useDocumentStore.getState().setStatus(data.status);
      refetchJournal();
      queryClient.invalidateQueries({ queryKey: ["versions", journalId] });
      setShowVersionDrawer(false);
      toast.success("Past version restored and handed in successfully!", { title: "🎉 Restored & Submitted" });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to restore and submit version.");
    },
  });

  const isTermFrozen = Boolean(journal?.classroom?.is_frozen || journal?.is_frozen || journal?.classroom?.isArchived);
  const isEditable = (status === "draft" || status === "changes_requested") && user?.role === "student" && !isTermFrozen;
  const saveMutationRef = useRef(saveMutation);
  useEffect(() => {
    saveMutationRef.current = saveMutation;
  });

  // Auto-Save Debounce
  useEffect(() => {
    if (!isEditable || !isDirty || isSaving || previewMode || !title || syncStatus === "conflict" || syncStatus === "offline") return;
    const timer = setTimeout(() => {
      saveMutationRef.current.mutate(buildSavePayload(useDocumentStore.getState()));
    }, 2500);
    return () => clearTimeout(timer);
  }, [title, blocks, isDirty, isSaving, previewMode, clientRevision, syncStatus, isEditable, dirtyBlockIds, serverBlockIds, isStructureDirty, isOrderDirty, isTitleDirty]);

  // Real-time network connectivity handling (RULE-INF06, Phase 5.5)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleOnline = () => {
      const state = useDocumentStore.getState();
      state.setSyncStatus(state.isDirty ? "unsaved" : "synced");
      toast.success("Network connection restored.", { title: "Connection Restored" });
      if (state.isDirty && !state.isSaving && state.title && (state.status === "draft" || state.status === "changes_requested")) {
        saveMutationRef.current.mutate(buildSavePayload(state));
      }
    };

    const handleOffline = () => {
      const state = useDocumentStore.getState();
      if (state.syncStatus !== "offline") {
        state.setSyncStatus("offline");
        toast.warning("Working offline. Changes are saved locally.", { title: "Offline Mode" });
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    if (!navigator.onLine) {
      const state = useDocumentStore.getState();
      if (state.syncStatus !== "offline") {
        state.setSyncStatus("offline");
      }
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Immediate Save Flush on beforeunload or component unmount (eliminates data loss on tab close/switch)
  useEffect(() => {
    const handleBeforeUnload = () => {
      const state = useDocumentStore.getState();
      if (state.isDirty && !state.isSaving && state.title && !state.previewMode && user?.role === "student" && (state.status === "draft" || state.status === "changes_requested")) {
        saveMutationRef.current.mutate(buildSavePayload(state));
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      handleBeforeUnload();
    };
  }, [user]);

  // Global Keyboard Shortcuts for Teacher Review Cockpit (Shift + E or Cmd+B to toggle review drawer)
  useEffect(() => {
    if (user?.role !== "teacher") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable ||
        target?.closest("[contenteditable='true']")
      ) {
        return;
      }

      if (
        (e.shiftKey && (e.key === "E" || e.key === "e")) ||
        ((e.metaKey || e.ctrlKey) && (e.key === "b" || e.key === "B"))
      ) {
        e.preventDefault();
        setShowReviewDrawer((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [user?.role]);

  const handleDragStart = () => {
    if (typeof document !== "undefined") {
      document.body.classList.add("is-dragging-block");
    }
  };

  const handleDragEnd = (result: DropResult) => {
    if (typeof document !== "undefined") {
      document.body.classList.remove("is-dragging-block");
    }
    if (!result.destination) return;
    moveBlock(result.source.index, result.destination.index);
  };


  if (
    !mounted ||
    userLoading ||
    (journalId !== "new" && journalLoading) ||
    (journalId === "new" && createJournalMutation.isPending)
  ) {
    return (
      <AppLoadingScreen
        title={journalId === "new" ? "Initializing Document Workspace..." : "Loading Visual Workspace..."}
        subtitle="Preparing academic journal canvas and mathematical blocks..."
      />
    );
  }

  if (journalError || (!journal && journalId !== "new")) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6 text-center">
        <div className="p-8 max-w-md w-full rounded-3xl glass-card border border-border/80 flex flex-col items-center gap-4">
          <div className="size-12 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
            <AlertTriangle className="size-6" />
          </div>
          <h2 className="text-lg font-bold text-foreground">Journal Not Found</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            This journal could not be found or you do not have permission to view it.
          </p>
          <Button
            onClick={() => router.push("/dashboard")}
            className="rounded-xl px-5 text-xs font-semibold cursor-pointer"
          >
            Return to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  const safeAnnotations = Array.isArray(annotations) ? annotations : [];
  const classroomId = assignment?.classroomId || "";
  const isTeacher = user?.role === "teacher";
  const isPastDeadline = Boolean(
    status === "late_submitted" ||
    journal?.isLate ||
    (assignment?.deadline && new Date() > new Date(assignment.deadline))
  );
  const canUnsubmit = (status === "submitted" || status === "late_submitted") && !isTeacher && !isPastDeadline;

  return (
    <div className="flex min-h-screen flex-col print:block print:min-h-0 bg-slate-100/70 dark:bg-zinc-950 bg-textured-workspace text-foreground selection:bg-primary/10 relative">
      {/* Editor Header Toolbar */}
      <EditorToolbar
        classroomId={classroomId}
        onSave={() => saveMutation.mutate(buildSavePayload(useDocumentStore.getState()))}
        onSubmit={() => setShowSubmitModal(true)}
        isSubmitting={submitMutation.isPending}
        onUnsubmit={() => unsubmitMutation.mutate()}
        isUnsubmitting={unsubmitMutation.isPending}
        onToggleVersionHistory={() => setShowVersionDrawer(true)}
        onToggleReviewDrawer={() => setShowReviewDrawer(!showReviewDrawer)}
        showReviewDrawer={showReviewDrawer}
        onToggleHelp={() => setShowHelpModal(true)}
        userRole={user?.role}
        canUnsubmit={canUnsubmit}
      />

      {/* Conflict Modal */}
      <ConflictDialog
        isOpen={showConflictDialog}
        onReloadServer={async () => {
          clearLocalSnapshot(journalId);
          initializedJournalIdRef.current = null;
          const res = await refetchJournal();
          if (res?.data) {
            initializedJournalIdRef.current = res.data.id;
            useDocumentStore.getState().init(
              res.data.id,
              res.data.title,
              res.data.blocks || [],
              res.data.status,
              res.data.currentVersion || 1,
              res.data.activeRevisionNumber || 1
            );
          }
          setShowConflictDialog(false);
          setSyncStatus("synced");
        }}
        onForceSaveLocal={async () => {
          const state = useDocumentStore.getState();
          try {
            setSaving(true);
            const res = await api.put<any>(`/journals/${journalId}`, {
              title: state.title,
              blocks: state.blocks,
            });
            if (res) {
              const nextRev = res.currentVersion || state.clientRevision + 1;
              setRevision(nextRev, res.updatedAt);
              setShowConflictDialog(false);
              queryClient.setQueryData(["journal", journalId], res);
              toast.success("Document overwritten with local draft.", { title: "Draft Saved" });
            }
          } catch (err: any) {
            toast.error(err.message || "Failed to force save local draft.");
          } finally {
            setSaving(false);
          }
        }}
        isSaving={isSaving}
      />

      {/* Pre-submission Checklist Modal */}
      <SubmitDialog
        isOpen={showSubmitModal}
        onClose={() => setShowSubmitModal(false)}
        onConfirm={() => submitMutation.mutate()}
        isSubmitting={submitMutation.isPending}
        journalTitle={title}
        deadline={assignment?.deadline}
        isLate={Boolean(assignment?.deadline && new Date() > new Date(assignment.deadline))}
      />

      {/* Version History Studio Modal */}
      <VersionHistoryDrawer
        isOpen={showVersionDrawer}
        onClose={() => {
          setShowVersionDrawer(false);
          setHighlightedRevNumber(null);
        }}
        journalId={journalId}
        versions={versions || []}
        currentVersion={clientRevision}
        onRestoreVersion={(rev) => restoreVersionMutation.mutate(rev)}
        onSubmitVersion={(rev) => restoreAndSubmitMutation.mutate(rev)}
        onCreateCheckpoint={(remarks) => createCheckpointMutation.mutate(remarks)}
        isRestoring={restoreVersionMutation.isPending}
        isSubmittingVersion={restoreAndSubmitMutation.isPending}
        isCreatingCheckpoint={createCheckpointMutation.isPending}
        userRole={user?.role}
        journalStatus={status}
        activeBlocks={blocks}
        activeTitle={title}
        highlightedRevNumber={highlightedRevNumber}
      />

      {/* Student Handbook & Interactive Editor Guide Modal */}
      <EditorHelpModal
        isOpen={showHelpModal}
        onClose={() => setShowHelpModal(false)}
      />

      {/* Academic Term Sealed Institutional Freeze Dialog */}
      <TermSealedDialog
        isOpen={showTermSealedModal}
        onClose={() => setShowTermSealedModal(false)}
        journalId={journalId}
        journalTitle={title}
        classroomId={classroomId}
        blocks={blocks}
      />

      <div className={`flex-1 flex w-full relative pt-16 print:block print:pt-0 ${
        isTeacher && showReviewDrawer ? "justify-center px-4 gap-6" : "justify-center"
      }`}>
        {/* Floating Toolbox (Students Only - Desktop) */}
        {!isTeacher && !previewMode && isEditable && <FloatingToolbox />}

        {/* Mobile Keyboard Accessory Toolbar (Students Only - Mobile/Tablet) */}
        {!isTeacher && !previewMode && isEditable && (
          <MobileKeyboardToolbar
            onSave={() => saveMutation.mutate(buildSavePayload(useDocumentStore.getState()))}
            isSaving={isSaving}
          />
        )}

        {/* Teacher Review Mode: Table of Contents on the LEFT */}
        {isTeacher && showReviewDrawer && (
          <TableOfContents isInlineSticky position="left" />
        )}

        {/* Editor Main Canvas Wrapper (Guaranteed Full Width on Mobile/Tablet) */}
        <main id="main-content" className={`editor-content flex-1 w-full max-w-4xl py-6 flex flex-col gap-6 relative z-10 print:block print:p-0 print:m-0 print:max-w-none print:w-full pb-28 md:pb-8 ${
          isTeacher && showReviewDrawer ? "lg:px-2 mx-auto px-3 sm:px-6 lg:px-8" : "mx-auto px-3 sm:px-6 lg:px-8"
        }`}>
          <h1 className="sr-only print:hidden">
            {title || assignment?.title || "Laboratory Journal Editor"}
          </h1>
          {/* Academic Print-Only Single Journal Header */}
          <div className="hidden print:flex flex-col border-b-2 border-black pb-4 mb-4 select-none">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                  LABORATORY EXPERIMENT RECORD
                </span>
                <h1 className="text-xl font-black text-black mt-0.5">{assignment?.title || title}</h1>
                {assignment?.aim && (
                  <p className="text-xs text-zinc-700 mt-1">
                    <span className="font-bold">Aim: </span>{assignment.aim}
                  </p>
                )}
              </div>
              {journal?.marks !== undefined && journal?.marks !== null && (
                <div className="text-right border-2 border-black px-3 py-1.5 rounded-sm">
                  <div className="text-[10px] font-bold uppercase text-zinc-600">Grade Awarded</div>
                  <div className="text-sm font-mono font-black text-black">
                    {journal.marks} / {assignment?.maxMarks || 10}
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center gap-4 text-[10px] font-mono text-zinc-600 border-t border-zinc-200 mt-3 pt-2">
              <span>Student: <strong>{user?.fullName || "Student"}</strong></span>
              <span>•</span>
              <span>Roll No: <strong>{user?.rollNumber || "—"}</strong></span>
              <span>•</span>
              <span>Date: <strong>{formatDateIST(new Date())}</strong></span>
            </div>
          </div>

          {/* Local Recovery Banner */}
          {localRecoverySnapshot && isEditable && (
            <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in-50 duration-200">
              <div className="flex items-center gap-2.5">
                <Save className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-sm font-bold text-foreground">Unsaved Offline Draft Recovered</span>
                {localRecoverySnapshot.savedAt && (
                  <span className="text-xs text-muted-foreground hidden sm:inline">
                    (Saved locally at {formatTimeIST(localRecoverySnapshot.savedAt, false)})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    clearLocalSnapshot(journalId);
                    setLocalRecoverySnapshot(null);
                    toast.info("Offline draft discarded.");
                  }}
                  className="rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Discard
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    loadLocalRecovery(localRecoverySnapshot.title, localRecoverySnapshot.blocks);
                    clearLocalSnapshot(journalId);
                    setLocalRecoverySnapshot(null);
                    toast.success("Offline draft restored into editor!", { title: "Draft Restored" });
                  }}
                  className="rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Restore
                </Button>
              </div>
            </div>
          )}

          {/* Academic Term Sealed Notification Banner */}
          {isTermFrozen && (
            <div className="p-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in duration-200">
              <div className="flex items-center gap-2.5">
                <div className="size-8 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold shrink-0">
                  <Lock className="size-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-foreground">Academic Term Officially Sealed</h4>
                  <p className="text-xs text-muted-foreground">
                    This classroom is permanently frozen for university records. Journal content is locked in read-only mode.
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowTermSealedModal(true)}
                className="rounded-xl text-xs font-semibold cursor-pointer border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 shrink-0"
              >
                Print / Export
              </Button>
            </div>
          )}

          {/* Approved & Graded Executive Evaluation Liquid Glass Card */}
          {status === "approved" ? (
            <div className="p-5 sm:px-6 rounded-2xl border border-border/50 bg-background/80 dark:bg-zinc-900/80 backdrop-blur-xl shadow-md flex flex-col gap-4 select-none transition-all">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/40 pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="size-8 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center font-bold shrink-0">
                    <CheckCircle2 className="size-4" />
                  </div>
                  <div className="flex flex-col">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-foreground tracking-tight">
                        Approved & Graded
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        Passed
                      </span>
                    </div>
                    {journal?.approvedAt && (
                      <span className="text-[11px] text-muted-foreground/80 font-medium">
                        Evaluated on {formatDateTimeIST(journal.approvedAt, false)}
                      </span>
                    )}
                  </div>
                </div>

                {journal?.marks !== undefined && journal?.marks !== null && (
                  <div className="flex items-center gap-2 bg-muted/40 border border-border/50 px-3 py-1.5 rounded-xl shrink-0 self-start sm:self-auto">
                    <Award className="size-3.5 text-amber-500" />
                    <span className="text-xs font-semibold text-muted-foreground">Grade:</span>
                    <span className="text-sm font-bold text-foreground tabular-nums">
                      {journal.marks} / {assignment?.maxMarks || 10}
                    </span>
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md ml-0.5 border border-emerald-500/20">
                      {Math.round((journal.marks / (assignment?.maxMarks || 10)) * 100)}%
                    </span>
                  </div>
                )}
              </div>

              {journal?.teacherRemarks && (
                <div className="flex items-start gap-2 text-xs">
                  <span className="font-bold text-muted-foreground shrink-0 mt-0.5">Teacher Remarks:</span>
                  <p className="text-foreground/90 font-medium italic leading-relaxed">
                    "{journal.teacherRemarks}"
                  </p>
                </div>
              )}

              {/* Interactive Annotation Jump Buttons */}
              {safeAnnotations.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/40 text-xs">
                  <span className="text-[11px] font-bold text-muted-foreground mr-1">
                    Feedback Items ({safeAnnotations.length}):
                  </span>
                  {Object.entries(
                    safeAnnotations.reduce((acc: Record<string, number>, a: any) => {
                      const t = a.type || "Comment";
                      acc[t] = (acc[t] || 0) + 1;
                      return acc;
                    }, {})
                  ).map(([type, count]) => {
                    const renderTypeIcon = (t: string) => {
                      switch (t) {
                        case "Suggestion":
                          return <Lightbulb className="size-3.5 text-amber-500" />;
                        case "Highlight":
                          return <Highlighter className="size-3.5 text-yellow-500" />;
                        case "Warning":
                          return <AlertTriangle className="size-3.5 text-rose-500" />;
                        case "Approval":
                          return <CheckCircle2 className="size-3.5 text-emerald-500" />;
                        case "Question":
                          return <HelpCircle className="size-3.5 text-indigo-500" />;
                        default:
                          return <MessageSquare className="size-3.5 text-sky-500" />;
                      }
                    };
                    const num = Number(count);
                    return (
                      <button
                        key={type}
                        onClick={() => {
                          const target = safeAnnotations.find((a: any) => (a.type || "Comment") === type);
                          if (target?.blockId) {
                            setActiveAnnotationBlockId(target.blockId);
                            setShowReviewDrawer(true);
                            const el = document.getElementById(`block-${target.blockId}`) || document.getElementById(target.blockId);
                            if (el) {
                              el.scrollIntoView({ behavior: "smooth", block: "center" });
                              el.classList.add("ring-2", "ring-indigo-500", "ring-offset-4");
                              setTimeout(() => {
                                el.classList.remove("ring-2", "ring-indigo-500", "ring-offset-4");
                              }, 2500);
                            }
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-muted/50 hover:bg-muted text-foreground border border-border/50 flex items-center gap-1.5 transition-[background-color,transform] active:scale-95 cursor-pointer"
                        title={`Click to jump to ${type} annotation in document`}
                      >
                        {renderTypeIcon(type)}
                        <span>{num} {type}{num > 1 ? "s" : ""}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : !isTeacher && (status === "submitted" || status === "late_submitted" || journal?.isRevoked) && (
            <div className="p-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Lock className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>{journal?.isRevoked ? "Submission Revoked" : status === "late_submitted" ? "Late Handed In" : "Handed In"}</span>
                  {journal?.isRevoked && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-700">
                      Draft Revoked
                    </span>
                  )}
                  {status === "late_submitted" && !journal?.isRevoked && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-700">
                      Late Submission
                    </span>
                  )}
                </span>
                <p className="text-xs text-muted-foreground">
                  {journal?.isRevoked
                    ? "The student unsubmitted this journal to draft status. Teacher grading is locked until resubmitted."
                    : isPastDeadline
                    ? "Handed in after deadline. Submissions past the deadline are locked for evaluation and cannot be unsubmitted."
                    : "Handed in for evaluation. Student can unsubmit before deadline."}
                </p>
              </div>
              {canUnsubmit && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => unsubmitMutation.mutate()}
                  disabled={unsubmitMutation.isPending}
                  className="text-xs font-semibold text-rose-600 border-rose-200 cursor-pointer"
                >
                  Undo Hand In
                </Button>
              )}
            </div>
          )}

          {/* Paper Sheet Document Canvas Container */}
          <div className="w-full bg-white dark:bg-zinc-900/90 border border-slate-200/80 dark:border-zinc-800/80 shadow-2xl rounded-2xl p-4 sm:p-8 md:p-12 min-h-[850px] flex flex-col gap-6 print:block print:border-none print:shadow-none print:rounded-none print:p-0 print:min-h-0">
            {/* Academic Institutional Journal Metadata Header */}
            {isTeacher && (
              <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-zinc-800/50 border border-slate-200/90 dark:border-zinc-700/60 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs select-none shadow-2xs">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-extrabold text-foreground text-xs tracking-tight">
                    {journal?.studentName || user?.fullName || "Student Submission"}
                  </span>
                  {journal?.enrollmentNumber && (
                    <span className="px-2 py-0.5 rounded-md font-mono text-[10px] font-bold bg-background text-muted-foreground border border-border/60">
                      {journal.enrollmentNumber}
                    </span>
                  )}
                  <span className="text-muted-foreground/60 hidden sm:inline">•</span>
                  <span className="text-[11px] font-bold text-foreground/80">
                    Experiment #{assignment?.experimentNumber || 1}
                  </span>
                  {assignment?.title && (
                    <>
                      <span className="text-muted-foreground/60 hidden sm:inline">•</span>
                      <span className="text-[11px] text-muted-foreground font-medium truncate max-w-[200px] hidden sm:inline">
                        {assignment.title}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {status === "late_submitted" ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 flex items-center gap-1">
                      <Clock className="size-3" />
                      <span>Late Submission</span>
                    </span>
                  ) : status === "submitted" ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25">
                      On-Time Submission
                    </span>
                  ) : null}

                  {journal?.submittedAt && (
                    <span className="text-[10px] text-muted-foreground/80 font-mono hidden sm:inline">
                      Handed in {formatDateTimeIST(journal.submittedAt, false)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {!previewMode && !isTeacher && (
              <div className="p-3 border border-dashed border-border/80 rounded-xl bg-muted/20 text-xs text-muted-foreground flex justify-between items-center select-none">
                <span><strong>Practical:</strong> Experiment {assignment?.experimentNumber || 1}</span>
                <span className="font-semibold text-primary/70">Block-based Structure Active</span>
              </div>
            )}

            {/* Document Blocks List */}
            <DragDropContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
              <Droppable droppableId="journal-blocks">
                {(providedDroppable) => (
                  <div
                    ref={providedDroppable.innerRef}
                    {...providedDroppable.droppableProps}
                    className="flex flex-col gap-4 w-full select-text print:block"
                  >
                    {blocks.map((block, idx) => {
                      const blockAnns = safeAnnotations.filter((a) => a.blockId === block.id);
                      const hasAnnotations = blockAnns.length > 0;
                      const borderAccent = hasAnnotations ? getDominantBorderColor(blockAnns) : "";

                      return (
                        <Draggable
                          key={block.id}
                          draggableId={block.id}
                          index={idx}
                          isDragDisabled={previewMode || isTeacher || !isEditable}
                        >
                          {(providedDraggable) => (
                            <div
                              className={`flex flex-col relative group/block rounded-lg transition-all print:block ${
                                block.type === "page_break"
                                  ? "page-break-after print:h-px print:m-0 print:p-0"
                                  : "print:mb-4"
                              } ${
                                hasAnnotations
                                  ? `border-l-[3px] ${borderAccent} pl-3`
                                  : ""
                              }`}
                            >
                              <BlockWrapper
                                id={block.id}
                                index={idx}
                                type={block.type}
                                provided={providedDraggable}
                                previewMode={previewMode || isTeacher || !isEditable}
                              >
                                <BlockRenderer
                                  id={block.id}
                                  type={block.type}
                                  content={block.content}
                                  previewMode={previewMode || isTeacher || !isEditable}
                                />
                              </BlockWrapper>

                              {/* Teacher: Hover-Only Annotation Trigger */}
                              {isTeacher && (
                                <div className="mt-1">
                                  <button
                                    onClick={() =>
                                      setActiveAnnotationBlockId(
                                        activeAnnotationBlockId === block.id ? null : block.id
                                      )
                                    }
                                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer tap-feedback ${
                                      activeAnnotationBlockId === block.id
                                        ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                                        : "text-muted-foreground/70 lg:text-muted-foreground/0 lg:group-hover/block:text-muted-foreground/60 hover:!text-indigo-500 hover:!bg-indigo-500/5"
                                    }`}
                                  >
                                    <MessageSquare className="size-3" />
                                    <span>Annotate</span>
                                    {hasAnnotations && (
                                      <span className="ml-1 size-4 rounded-full bg-indigo-500/15 text-indigo-500 text-[9px] font-black flex items-center justify-center">
                                        {blockAnns.length}
                                      </span>
                                    )}
                                  </button>

                                  {activeAnnotationBlockId === block.id && (
                                    <div className="mt-1.5">
                                      <AnnotationToolbar
                                        blockId={block.id}
                                        onAddAnnotation={(type, content) =>
                                          addAnnotationMutation.mutate({ blockId: block.id, type, content })
                                        }
                                        isSubmitting={addAnnotationMutation.isPending}
                                        onClose={() => setActiveAnnotationBlockId(null)}
                                      />
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Collapsible Annotation Thread */}
                              <BlockAnnotations
                                annotations={blockAnns}
                                isTeacher={isTeacher}
                                currentUser={user}
                                blockType={block.type}
                                onInsertBlockBelow={() => addBlock(idx + 1, "paragraph", { text: "" })}
                                onApplySuggestion={(commentId) => applySuggestionMutation.mutate(commentId)}
                                onReplyQuestion={(annotationId, replyText) =>
                                  replyQuestionMutation.mutate({
                                    blockId: block.id,
                                    parentCommentId: annotationId,
                                    message: replyText,
                                  })
                                }
                                onRejectSuggestion={(commentId) => resolveAnnotationMutation.mutate(commentId)}
                                onResolveAnnotation={(commentId) => resolveAnnotationMutation.mutate(commentId)}
                              />
                            </div>
                          )}
                        </Draggable>
                      );
                    })}
                    {providedDroppable.placeholder}
                  </div>
                )}
              </Droppable>
            </DragDropContext>

            {!previewMode && isEditable && (
              <div className="pt-6 border-t border-border/40 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => addBlock(blocks.length, "paragraph")}
                  className="gap-2 text-xs font-semibold rounded-xl text-muted-foreground border-dashed"
                >
                  <Plus className="size-3.5" />
                  <span>Add Paragraph Block</span>
                </Button>
              </div>
            )}
          </div>
        </main>

        {/* Right-Side Teacher Review Cockpit Drawer (Desktop only: lg:block, prevents mobile canvas crush) */}
        {isTeacher && showReviewDrawer && (
          <aside className="hidden lg:block w-[330px] shrink-0 sticky top-[4.5rem] h-[calc(100vh-6rem)] my-2 rounded-2xl bg-gradient-to-b from-white/95 via-white/90 to-white/85 dark:from-zinc-900/95 dark:via-zinc-900/90 dark:to-zinc-950/85 backdrop-blur-2xl backdrop-saturate-150 border border-white/80 dark:border-white/10 ring-1 ring-black/5 dark:ring-white/10 shadow-xl z-20 overflow-hidden transition-all duration-300">
            <ReviewDrawer
              journalId={journalId}
              classroomId={classroomId}
              journalStatus={status}
              assignment={assignment}
              studentId={journal?.studentId}
              maxMarks={assignment?.maxMarks || 10}
              currentMarks={journal?.marks}
              currentRemarks={journal?.teacherRemarks}
              blocks={blocks}
              onClose={() => setShowReviewDrawer(false)}
            />
          </aside>
        )}
        {/* Student Mode / Review Closed: Table of Contents on the RIGHT */}
        {(!isTeacher || !showReviewDrawer) && (
          <TableOfContents isInlineSticky={false} position="right" />
        )}
      </div>

      {/* Mobile/Tablet Floating Teacher Review Capsule (Docked at bottom, 100% canvas preserved) */}
      {isTeacher && (
        <aside
          aria-label="Mobile Teacher Review Evaluation Dock"
          style={{
            paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 12px))",
          }}
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 dark:bg-zinc-950/95 backdrop-blur-xl border-t border-border/80 px-3 pt-2.5 shadow-[0_-8px_24px_-4px_rgba(0,0,0,0.16)] select-none"
        >
          <div className="flex items-center justify-between gap-2 max-w-lg mx-auto">
            <div className="flex items-center gap-2 min-w-0">
              <div className="size-8.5 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                <GraduationCap className="size-4.5" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-bold text-foreground truncate">
                  {journal?.studentName || "Student Submission"}
                </span>
                <span className="text-[10px] text-muted-foreground font-semibold flex items-center gap-1.5">
                  {journal?.marks !== undefined && journal?.marks !== null ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                      Grade: {journal.marks} / {assignment?.maxMarks || 10}
                    </span>
                  ) : (
                    <span>Awaiting Review</span>
                  )}
                  <span>•</span>
                  <span className="capitalize">{status || "Submitted"}</span>
                </span>
              </div>
            </div>

            <Button
              onClick={() => setMobileReviewSheetOpen(true)}
              size="sm"
              className="h-10 sm:h-9 px-3.5 rounded-xl font-bold text-xs gap-1.5 shadow-sm tap-feedback cursor-pointer"
            >
              <Award className="size-3.5" />
              <span>Evaluate</span>
            </Button>
          </div>
        </aside>
      )}

      {/* Mobile/Tablet Teacher Review Adaptive Bottom Sheet */}
      {isTeacher && (
        <MobileAdaptiveSheet
          isOpen={mobileReviewSheetOpen}
          onClose={() => setMobileReviewSheetOpen(false)}
          title="Laboratory Practical Review"
          subtitle={journal?.studentName ? `Evaluating: ${journal.studentName}` : "Student Submission Evaluation"}
        >
          <div className="h-[75vh] max-h-[820px] -mx-4 -my-4 sm:-mx-6 sm:-my-6 overflow-hidden rounded-b-2xl">
            <ReviewDrawer
              journalId={journalId}
              classroomId={classroomId}
              journalStatus={status}
              assignment={assignment}
              studentId={journal?.studentId}
              maxMarks={assignment?.maxMarks || 10}
              currentMarks={journal?.marks}
              currentRemarks={journal?.teacherRemarks}
              blocks={blocks}
            />
          </div>
        </MobileAdaptiveSheet>
      )}
    </div>
  );
}
