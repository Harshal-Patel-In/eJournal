"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Upload,
  Clock,
  RotateCcw,
  X,
  Archive,
  AlertTriangle,
  Maximize2,
  Eye,
  FileImage,
  MoveDiagonal2,
  ZoomIn,
  ZoomOut,
  Link2,
  Unlink2,
} from "lucide-react";
import { useDocumentStore } from "../use-document-store";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";

interface ImageItem {
  url: string;
  caption?: string;
  heightPx?: number;
}

interface TrashedAsset {
  id: string;
  url: string;
  filename: string;
  size: number;
  deletedAt: string;
  expiresAt: string;
  remainingSeconds: number;
  daysRemaining: number;
}

interface ImageBlockProps {
  id: string;
  content: {
    url?: string;
    caption?: string;
    images?: ImageItem[];
    mainCaption?: string;
    syncedHeight?: number;
    linkSizes?: boolean;
  };
  previewMode: boolean;
}

interface ImageMetrics {
  w: number;
  h: number;
  transparentRatio: number;
  edgeDensity: number;
  canvasAnalyzed: boolean;
}

interface InspectedFigure {
  url: string;
  caption?: string;
  label?: string;
}

const SYNC_HEIGHT_MIN = 80;
const SYNC_HEIGHT_MAX = 480;
const SYNC_PRESETS: Array<{ label: string; value: number | undefined; title: string }> = [
  { label: "Auto", value: undefined, title: "Auto-balance all sizes" },
  { label: "S", value: 160, title: "Sync all to 160px" },
  { label: "M", value: 240, title: "Sync all to 240px" },
  { label: "L", value: 340, title: "Sync all to 340px" },
];

function clampSyncHeight(val: number): number {
  return Math.max(SYNC_HEIGHT_MIN, Math.min(SYNC_HEIGHT_MAX, Math.round(val)));
}

function sampleCanvasPixels(source: CanvasImageSource): {
  transparentRatio: number;
  edgeDensity: number;
  canvasAnalyzed: boolean;
} {
  try {
    const sampleSize = 64;
    const canvas = document.createElement("canvas");
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return { transparentRatio: 0, edgeDensity: 0, canvasAnalyzed: false };
    }

    ctx.drawImage(source, 0, 0, sampleSize, sampleSize);
    const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);
    const totalPixels = sampleSize * sampleSize;
    let transparentCount = 0;
    let edgeCount = 0;
    let pairs = 0;

    for (let y = 0; y < sampleSize; y++) {
      for (let x = 0; x < sampleSize; x++) {
        const i = (y * sampleSize + x) * 4;
        const a = data[i + 3];
        if (a < 25) transparentCount++;

        if (x + 1 < sampleSize) {
          const j = i + 4;
          const lum1 = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
          const lum2 = (data[j] * 3 + data[j + 1] * 6 + data[j + 2]) / 10;
          const delta = Math.abs(lum1 - lum2) + Math.abs(a - data[j + 3]) * 0.5;
          if (delta > 28) edgeCount++;
          pairs++;
        }
      }
    }

    return {
      transparentRatio: transparentCount / totalPixels,
      edgeDensity: pairs > 0 ? edgeCount / pairs : 0,
      canvasAnalyzed: true,
    };
  } catch {
    return { transparentRatio: 0, edgeDensity: 0, canvasAnalyzed: false };
  }
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

interface FigureImgProps {
  src: string;
  alt: string;
  className?: string;
  onMeasure: (img: HTMLImageElement) => void;
}

function FigureImg({ src, alt, className, onMeasure }: FigureImgProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const measureRef = useRef(onMeasure);

  useEffect(() => {
    measureRef.current = onMeasure;
  });

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      measureRef.current(el);
    }
  }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={(e) => measureRef.current(e.currentTarget)}
      className={className}
    />
  );
}

export default function ImageBlock({ id, content, previewMode }: ImageBlockProps) {
  const updateBlock = useDocumentStore((state) => state.updateBlock);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  // Recycle Bin & Lightbox inspection state
  const [isRecycleBinOpen, setIsRecycleBinOpen] = useState(false);
  const [trashItems, setTrashItems] = useState<TrashedAsset[]>([]);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [permanentlyDeletingId, setPermanentlyDeletingId] = useState<string | null>(null);
  const [assetToDelete, setAssetToDelete] = useState<TrashedAsset | null>(null);
  const [quickLookItem, setQuickLookItem] = useState<TrashedAsset | null>(null);
  const [inspectedFigure, setInspectedFigure] = useState<InspectedFigure | null>(null);
  const [inspectActualSize, setInspectActualSize] = useState(false);

  // Intelligent resize container, per-item DOM refs & shadow CORS probe refs
  const figureRef = useRef<HTMLDivElement | null>(null);
  const previewFigureRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const dragModeLabelRef = useRef<HTMLSpanElement | null>(null);
  const dragReadoutRef = useRef<HTMLSpanElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const corsProbedUrlsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const dragSessionRef = useRef<{
    index: number;
    isGlobal: boolean;
    startX: number;
    startY: number;
    startHeight: number;
    latestHeight: number;
  } | null>(null);
  const [isDraggingResize, setIsDraggingResize] = useState(false);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Lock body scroll and prevent keyboard leaks when modal/drawer is open
  useEffect(() => {
    const shouldLock = isRecycleBinOpen || !!assetToDelete || !!quickLookItem || !!inspectedFigure;
    if (shouldLock) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (inspectedFigure) {
          setInspectedFigure(null);
        } else if (quickLookItem) {
          setQuickLookItem(null);
        } else if (assetToDelete) {
          setAssetToDelete(null);
        } else if (isRecycleBinOpen) {
          setIsRecycleBinOpen(false);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isRecycleBinOpen, assetToDelete, quickLookItem, inspectedFigure]);

  // Normalize legacy vs multi-image payload structure
  const images = useMemo<ImageItem[]>(() => {
    if (Array.isArray(content.images) && content.images.length > 0) {
      return content.images;
    }
    if (content.url) {
      return [{ url: content.url, caption: content.caption || "" }];
    }
    return [];
  }, [content.images, content.url, content.caption]);

  const mainCaption = content.mainCaption || (content.images ? content.caption || "" : "");

  const fetchTrash = useCallback(async () => {
    setLoadingTrash(true);
    try {
      const data = await api.get<TrashedAsset[]>("/uploads/trash");
      setTrashItems(Array.isArray(data) ? data : []);
    } catch {
      setTrashItems([]);
    } finally {
      setLoadingTrash(false);
    }
  }, []);

  // Fetch Recycle Bin items whenever the drawer opens
  useEffect(() => {
    if (isRecycleBinOpen) {
      fetchTrash();
    }
  }, [isRecycleBinOpen, fetchTrash]);

  const handleMultipleFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    // Client-side validation: Max 5MB per file
    const oversized = files.find((f) => f.size > 5 * 1024 * 1024);
    if (oversized) {
      setErrorMsg(`File "${oversized.name}" exceeds 5MB limit`);
      return;
    }

    setUploading(true);
    setErrorMsg(null);

    try {
      const uploadPromises = files.map(async (file) => {
        const formData = new FormData();
        formData.append("file", file);

        const clientToken =
          typeof document !== "undefined"
            ? document.cookie.match(/(?:^|; )access_token=([^;]*)/)?.[1]
            : null;
        const headers: Record<string, string> = {};
        if (clientToken) {
          headers["Authorization"] = `Bearer ${decodeURIComponent(clientToken)}`;
        }

        const response = await fetch(`${API_BASE_URL}/uploads/images`, {
          method: "POST",
          headers,
          body: formData,
          credentials: "include",
        });

        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.error?.message || `Upload failed for ${file.name}`);
        }

        return { url: data.data.url as string, caption: "" };
      });

      const newUploadedImages = await Promise.all(uploadPromises);
      const updatedImages = [...images, ...newUploadedImages];

      updateBlock(id, {
        images: updatedImages,
        url: updatedImages[0]?.url || "",
        caption: mainCaption,
      });
      toast.success(
        files.length === 1
          ? "Image added to figure gallery"
          : `${files.length} images added to figure gallery`
      );
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to upload image(s). Please try again.");
      toast.error("Image upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const updateSubCaption = (index: number, captionValue: string) => {
    const nextImages = images.map((item, idx) =>
      idx === index ? { ...item, caption: captionValue } : item
    );
    updateBlock(id, { images: nextImages });
  };

  const removeImage = async (index: number) => {
    const targetImage = images[index];
    const nextImages = images.filter((_, idx) => idx !== index);

    if (nextImages.length === 0) {
      updateBlock(id, { images: [], url: "", caption: "" });
    } else {
      updateBlock(id, {
        images: nextImages,
        url: nextImages[0].url,
        caption: mainCaption,
      });
    }

    // Move to recycle bin on backend
    if (targetImage?.url) {
      try {
        await api.post("/uploads/trash", { url: targetImage.url });
        toast.info("Image moved to Recycle Bin (kept for 3 days)");
      } catch (err) {
        console.warn("Could not register image in recycle bin:", err);
      }
    }
  };

  const updateMainCaption = (val: string) => {
    updateBlock(id, { mainCaption: val, caption: val });
  };

  // Restore image from recycle bin into current block
  const handleRestoreImage = async (item: TrashedAsset) => {
    try {
      await api.post(`/uploads/trash/${item.id}/restore`);
      const updatedImages = [...images, { url: item.url, caption: item.filename || "" }];
      updateBlock(id, {
        images: updatedImages,
        url: updatedImages[0]?.url || "",
        caption: mainCaption,
      });
      setTrashItems((prev) => prev.filter((t) => t.id !== item.id));
      if (quickLookItem?.id === item.id) {
        setQuickLookItem(null);
      }
      toast.success("Image restored to document");
    } catch {
      toast.error("Failed to restore image. Retention period may have expired.");
    }
  };

  // Confirm and execute permanent deletion
  const handleConfirmPermanentDelete = async () => {
    if (!assetToDelete) return;
    const targetId = assetToDelete.id;
    setPermanentlyDeletingId(targetId);

    try {
      await api.delete(`/uploads/trash/${targetId}/permanent`);
      setTrashItems((prev) => prev.filter((t) => t.id !== targetId));
      if (quickLookItem?.id === targetId) {
        setQuickLookItem(null);
      }
      setAssetToDelete(null);
      toast.success("Image permanently deleted");
    } catch {
      toast.error("Failed to permanently delete image. Please try again.");
    } finally {
      setPermanentlyDeletingId(null);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Classify natural dimensions & visual density once loaded (with safe shadow CORS probe)
  const [imageMetrics, setImageMetrics] = useState<Record<string, ImageMetrics>>({});

  const recordDimensions = useCallback((key: string, imgEl: HTMLImageElement | null) => {
    if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return;

    const w = imgEl.naturalWidth;
    const h = imgEl.naturalHeight;
    const directSample = sampleCanvasPixels(imgEl);
    const immediateMetrics: ImageMetrics = { w, h, ...directSample };

    setImageMetrics((prev) => {
      const existing = prev[key];
      if (
        existing &&
        existing.w === immediateMetrics.w &&
        existing.h === immediateMetrics.h &&
        (existing.canvasAnalyzed || !immediateMetrics.canvasAnalyzed)
      ) {
        return prev;
      }
      return {
        ...prev,
        [key]: existing?.canvasAnalyzed ? existing : immediateMetrics,
      };
    });

    // If direct canvas read hit CORS taint, run a silent shadow fetch probe once per URL
    // without touching the displayed <img> (zero display failure risk even on strict origins).
    const targetUrl = imgEl.currentSrc || imgEl.src;
    if (
      !directSample.canvasAnalyzed &&
      targetUrl &&
      !targetUrl.startsWith("data:") &&
      !corsProbedUrlsRef.current.has(targetUrl) &&
      typeof fetch !== "undefined" &&
      typeof createImageBitmap !== "undefined"
    ) {
      corsProbedUrlsRef.current.add(targetUrl);
      fetch(targetUrl, { mode: "cors" })
        .then((res) => (res.ok ? res.blob() : Promise.reject(new Error("non-ok"))))
        .then((blob) => createImageBitmap(blob))
        .then((bitmap) => {
          const probed = sampleCanvasPixels(bitmap);
          bitmap.close();
          if (mountedRef.current && probed.canvasAnalyzed) {
            setImageMetrics((prev) => ({
              ...prev,
              [key]: { w, h, ...probed },
            }));
          }
        })
        .catch(() => {
          // Strict external host without CORS headers; keep geometric-only fallback
        });
    }
  }, []);

  const getImageClassification = useCallback(
    (key: string, totalCount: number) => {
      const dims = imageMetrics[key];
      if (!dims || !dims.w || !dims.h) {
        return { isSmall: false, isPortrait: false, isLogo: false, isDenseWide: false, ratio: 1 };
      }
      const ratio = dims.w / dims.h;
      const isSmall = dims.w <= 220 && dims.h <= 220;
      const isPortrait = ratio < 0.72;
      const isLogo =
        !isPortrait &&
        !isSmall &&
        dims.canvasAnalyzed &&
        ((dims.transparentRatio >= 0.35 && dims.edgeDensity < 0.25) ||
          (dims.transparentRatio >= 0.15 && dims.edgeDensity < 0.08));
      // Only auto-promote wide images when proven edge-dense (e.g. commit graphs, code, schematics)
      // so wide transparent logos stay compact beside peer items instead of forcing stacked rows.
      const isDenseDetail = dims.canvasAnalyzed && dims.edgeDensity >= 0.16;
      const isDenseWide = totalCount >= 2 && isDenseDetail && ratio >= 1.55;

      return { isSmall, isPortrait, isLogo, isDenseWide, ratio };
    },
    [imageMetrics]
  );

  // Measure container width once per resize via ResizeObserver for O(N) row-fit normalization
  const hasImages = images.length > 0;
  useEffect(() => {
    if (!hasImages) return;
    const targetEl = previewMode ? previewFigureRef.current : figureRef.current;
    if (!targetEl) return;

    const measure = () => {
      if (targetEl.clientWidth > 0) {
        setContainerWidth(targetEl.clientWidth);
      }
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(targetEl);
    return () => observer.disconnect();
  }, [hasImages, previewMode]);

  // Cancel any pending animation frame on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const isLinkedMode = content.linkSizes === true;
  const hasCustomItemHeights = images.some((img) => typeof img.heightPx === "number");

  // Compute smart baseline height for uncustomized row items using O(N) row-fit scaling
  const resolvedSyncHeight = (() => {
    if (isLinkedMode && typeof content.syncedHeight === "number") {
      return clampSyncHeight(content.syncedHeight);
    }

    const baseHeight = images.length === 1 ? 340 : 230;
    const availW = containerWidth > 0 ? Math.max(containerWidth - 32, 240) : 720;
    if (availW < 460) {
      return Math.min(baseHeight, Math.max(140, Math.round(availW * 0.65)));
    }

    const gap = 18;
    let rowWidthSum = 0;
    let rowCount = 0;

    images.forEach((img, idx) => {
      const key = `${idx}:${img.url}`;
      const m = imageMetrics[key];
      const cls = getImageClassification(key, images.length);
      if (cls.isDenseWide) return;
      rowCount++;
      if (!m || !m.w || !m.h) {
        rowWidthSum += baseHeight;
        return;
      }
      const clampedRatio = Math.max(0.45, Math.min(2.6, m.w / m.h));
      const itemH =
        !isLinkedMode && typeof img.heightPx === "number"
          ? clampSyncHeight(img.heightPx)
          : cls.isLogo
            ? Math.min(baseHeight, 118)
            : baseHeight;
      rowWidthSum += Math.min(m.w, itemH * clampedRatio);
    });

    if (rowCount >= 2 && rowCount <= 3 && rowWidthSum > 0) {
      const needed = rowWidthSum + gap * (rowCount - 1);
      if (needed > availW) {
        const usableW = Math.max(180, availW - gap * (rowCount - 1));
        const scaled = Math.round(baseHeight * (usableW / rowWidthSum));
        if (scaled >= 150) {
          return scaled;
        }
      }
    }

    return baseHeight;
  })();

  const getItemEffectiveHeight = (
    img: ImageItem,
    cls: { isLogo: boolean; isDenseWide: boolean; ratio: number }
  ): number => {
    if (isLinkedMode) {
      return resolvedSyncHeight;
    }
    if (typeof img.heightPx === "number") {
      return clampSyncHeight(img.heightPx);
    }
    if (cls.isLogo) {
      return Math.min(resolvedSyncHeight, 118);
    }
    if (cls.isDenseWide) {
      const availW = containerWidth > 0 ? Math.max(containerWidth - 36, 300) : 700;
      const idealH = Math.round(availW / Math.max(1.55, Math.min(2.6, cls.ratio)));
      return Math.min(340, Math.max(resolvedSyncHeight, idealH));
    }
    return resolvedSyncHeight;
  };

  const applyDragPreview = useCallback(
    (index: number, isGlobal: boolean, heightPx: number) => {
      if (isGlobal) {
        if (figureRef.current) {
          figureRef.current.style.setProperty("--fig-sync-h", `${heightPx}px`);
        }
        Object.values(itemRefs.current).forEach((el) => {
          el?.style.setProperty("--item-h", `${heightPx}px`);
        });
      } else {
        itemRefs.current[index]?.style.setProperty("--item-h", `${heightPx}px`);
      }

      if (dragModeLabelRef.current) {
        dragModeLabelRef.current.textContent = isGlobal
          ? "All Synced"
          : `Image (${String.fromCharCode(97 + index)})`;
      }
      if (dragReadoutRef.current) {
        dragReadoutRef.current.textContent = `${heightPx}px`;
      }
    },
    []
  );

  const commitGlobalSyncHeight = (nextHeight: number | undefined) => {
    updateBlock(id, { linkSizes: true, syncedHeight: nextHeight });
  };

  const updateSubImageHeight = (index: number, nextHeight: number | undefined) => {
    const nextImages = images.map((item, idx) => {
      if (idx !== index) return item;
      if (nextHeight === undefined) {
        const { heightPx: _removed, ...rest } = item;
        return rest;
      }
      return { ...item, heightPx: nextHeight };
    });
    updateBlock(id, {
      images: nextImages,
      url: nextImages[0]?.url || "",
      linkSizes: false,
    });
  };

  const resetAllSizesToSmartAuto = () => {
    const cleanImages = images.map(({ heightPx: _removed, ...rest }) => rest);
    updateBlock(id, {
      images: cleanImages,
      url: cleanImages[0]?.url || "",
      syncedHeight: undefined,
      linkSizes: false,
    });
  };

  const toggleLinkMode = () => {
    if (isLinkedMode) {
      updateBlock(id, { linkSizes: false, syncedHeight: undefined });
    } else {
      updateBlock(id, {
        linkSizes: true,
        syncedHeight: content.syncedHeight ?? resolvedSyncHeight,
      });
    }
  };

  const openInspectModal = (img: ImageItem, idx: number, defaultActualSize = false) => {
    setInspectActualSize(defaultActualSize);
    setInspectedFigure({
      url: img.url,
      caption: img.caption || mainCaption || `Figure item ${idx + 1}`,
      label: images.length > 1 ? `(${String.fromCharCode(97 + idx)})` : undefined,
    });
  };

  // 60fps pointer-capture resize handlers: single image by default, or all when Sync All / Shift
  const handleResizePointerDown = (
    idx: number,
    currentHeight: number,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    const isGlobal = isLinkedMode || e.shiftKey;
    dragSessionRef.current = {
      index: idx,
      isGlobal,
      startX: e.clientX,
      startY: e.clientY,
      startHeight: currentHeight,
      latestHeight: currentHeight,
    };
    setIsDraggingResize(true);
    applyDragPreview(idx, isGlobal, currentHeight);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current;
    if (!session) return;

    const dx = e.clientX - session.startX;
    const dy = e.clientY - session.startY;
    const dominantDelta = Math.abs(dx) > Math.abs(dy) ? dx * 0.65 : dy;
    const nextHeight = clampSyncHeight(session.startHeight + dominantDelta);

    if (nextHeight === session.latestHeight) return;
    session.latestHeight = nextHeight;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      applyDragPreview(session.index, session.isGlobal, nextHeight);
      rafRef.current = null;
    });
  };

  const finishResizeSession = (e: React.PointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current;
    if (!session) return;
    dragSessionRef.current = null;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingResize(false);

    if (session.isGlobal) {
      commitGlobalSyncHeight(session.latestHeight);
    } else {
      updateSubImageHeight(session.index, session.latestHeight);
    }
  };

  const handleResizeKeyDown = (
    idx: number,
    currentHeight: number,
    e: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    const isGlobal = isLinkedMode || e.shiftKey;
    if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      const nextH = clampSyncHeight(currentHeight - 16);
      if (isGlobal) commitGlobalSyncHeight(nextH);
      else updateSubImageHeight(idx, nextH);
    } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      const nextH = clampSyncHeight(currentHeight + 16);
      if (isGlobal) commitGlobalSyncHeight(nextH);
      else updateSubImageHeight(idx, nextH);
    } else if (e.key === "Home") {
      e.preventDefault();
      if (isLinkedMode) commitGlobalSyncHeight(undefined);
      else updateSubImageHeight(idx, undefined);
    }
  };

  const syncVarStyle = { "--fig-sync-h": `${resolvedSyncHeight}px` } as React.CSSProperties;

  // --- PREVIEW MODE ---
  if (previewMode) {
    if (images.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center p-6 border border-dashed border-border rounded-xl my-4 text-muted-foreground/60 italic text-xs">
          No image uploaded
        </div>
      );
    }

    return (
      <figure
        ref={previewFigureRef}
        style={syncVarStyle}
        className="journal-figure flex flex-col items-center justify-center my-5 gap-2.5 w-full"
      >
        {/* Multi-Image Intelligent Adaptive Layout */}
        <div className="journal-figure-grid" data-count={images.length}>
          {images.map((img, idx) => {
            const metricKey = `${idx}:${img.url}`;
            const cls = getImageClassification(metricKey, images.length);
            const itemH = getItemEffectiveHeight(img, cls);
            const itemStyle = { "--item-h": `${itemH}px` } as React.CSSProperties;

            return (
              <div
                key={metricKey}
                style={itemStyle}
                className={`journal-figure-item group relative ${
                  cls.isLogo ? "is-logo" : ""
                } ${cls.isDenseWide ? "is-dense-wide" : ""}`}
              >
                <div
                  onClick={() => openInspectModal(img, idx, cls.isDenseWide)}
                  className="group/img relative inline-flex items-center justify-center max-w-full rounded-lg cursor-zoom-in"
                >
                  <FigureImg
                    src={img.url}
                    alt={img.caption || `Figure item ${idx + 1}`}
                    onMeasure={(el) => recordDimensions(metricKey, el)}
                    className="journal-figure-img rounded-lg border border-border/50 shadow-xs"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openInspectModal(img, idx, cls.isDenseWide);
                    }}
                    aria-label={`Inspect ${img.caption || `figure item ${idx + 1}`} at full resolution`}
                    title="Inspect 1:1 full resolution"
                    className="journal-figure-resize-ui absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-zinc-900/75 hover:bg-primary px-2 py-0.5 text-[10px] font-medium text-white opacity-0 group-hover/img:opacity-100 focus-visible:opacity-100 transition-opacity shadow-sm cursor-pointer"
                  >
                    <Maximize2 className="size-2.5" />
                    <span>1:1</span>
                  </button>
                </div>
                {img.caption && (
                  <span className="text-[11px] text-muted-foreground font-medium text-center italic leading-tight px-1">
                    {images.length > 1
                      ? `(${String.fromCharCode(97 + idx)}) ${img.caption}`
                      : img.caption}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Main Overall Figure Group Caption */}
        {mainCaption && (
          <figcaption className="text-xs text-muted-foreground/90 font-semibold text-center max-w-[90%] mt-0.5">
            {mainCaption}
          </figcaption>
        )}

        {renderInspectLightboxPortal()}
      </figure>
    );
  }

  // --- EDIT MODE: EMPTY STATE (DROPZONE) ---
  if (images.length === 0) {
    return (
      <div className="flex flex-col gap-2 w-full p-4 border border-border rounded-xl bg-card shadow-sm select-none">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <ImageIcon className="size-3.5" /> Figure / Multi-Image Gallery
          </span>
          <button
            onClick={() => setIsRecycleBinOpen(true)}
            className="text-[11px] font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border/60 hover:bg-muted/40 transition-all cursor-pointer"
          >
            <Archive className="size-3.5" />
            <span>Recycle Bin</span>
          </button>
        </div>
        <label className="flex flex-col items-center justify-center h-36 border-2 border-dashed border-border hover:border-primary/50 hover:bg-muted/30 rounded-xl cursor-pointer transition-all">
          <div className="flex flex-col items-center justify-center pt-5 pb-6 gap-2 text-muted-foreground">
            {uploading ? (
              <>
                <Loader2 className="size-6 animate-spin text-primary" />
                <span className="text-xs font-semibold">Uploading figure images...</span>
              </>
            ) : (
              <>
                <Upload className="size-6 text-muted-foreground/60" />
                <span className="text-xs font-semibold">Click or drag images here to add to gallery</span>
                <span className="text-[10px] text-muted-foreground/50">Supports selecting multiple PNG, JPG, SVG files (up to 5MB each)</span>
              </>
            )}
          </div>
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={uploading}
            onChange={handleMultipleFilesUpload}
            className="hidden"
          />
        </label>
        {errorMsg && <p className="text-[11px] text-destructive font-medium mt-1">{errorMsg}</p>}

        {/* Portal-Mounted Recycle Bin Drawer, Quick Look & Deletion Modals */}
        {renderRecycleBinPortal()}
        {renderQuickLookPortal()}
        {renderPermanentDeletePortal()}
      </div>
    );
  }

  // --- EDIT MODE: COMPACT FLATTENED GALLERY WITH SMART & INDEPENDENT RESIZE ---
  return (
    <div
      ref={figureRef}
      style={syncVarStyle}
      className="journal-figure flex flex-col gap-3.5 w-full border border-border p-3.5 sm:p-4 rounded-xl bg-card shadow-xs"
    >
      {/* Header bar with Independent/Sync toggle, Quick Presets, Recycle Bin, and Add Image */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <ImageIcon className="size-3.5 shrink-0" />
            <span>
              Multi-Image Gallery ({images.length} {images.length === 1 ? "Image" : "Images"})
            </span>
          </span>

          {/* Live height indicator during corner-handle drag */}
          <span
            className={`journal-figure-resize-ui inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary border border-primary/25 px-2 py-0.5 text-[10px] font-semibold transition-opacity ${
              isDraggingResize ? "opacity-100" : "hidden"
            }`}
          >
            <span ref={dragModeLabelRef}>Height</span>
            <span>·</span>
            <span ref={dragReadoutRef}>{resolvedSyncHeight}px</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Independent vs Sync-All toggle (only shown when 2+ images) */}
          {images.length >= 2 && (
            <button
              type="button"
              onClick={toggleLinkMode}
              title={
                isLinkedMode
                  ? "Linked: resizing one image updates all together. Click to resize independently."
                  : "Smart Independent: resize any image individually (hold Shift+drag or click to sync all)."
              }
              className={`journal-figure-resize-ui flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                isLinkedMode
                  ? "bg-primary/10 text-primary border-primary/30"
                  : "text-muted-foreground hover:text-foreground border-border/60 hover:bg-muted/40"
              }`}
            >
              {isLinkedMode ? <Link2 className="size-3.5" /> : <Unlink2 className="size-3.5" />}
              <span>{isLinkedMode ? "Linked" : "Independent"}</span>
            </button>
          )}

          {/* Synchronized height presets when Linked, or 1-click Reset when custom heights exist */}
          {isLinkedMode ? (
            <div
              role="group"
              aria-label="Synchronized figure size"
              className="journal-figure-resize-ui inline-flex items-center rounded-lg bg-muted/60 p-0.5 border border-border/60"
            >
              {SYNC_PRESETS.map((preset) => {
                const isSelected =
                  preset.value === undefined
                    ? typeof content.syncedHeight !== "number"
                    : content.syncedHeight === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    title={preset.title}
                    onClick={() => commitGlobalSyncHeight(preset.value)}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
                      isSelected
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          ) : (
            hasCustomItemHeights && (
              <button
                type="button"
                onClick={resetAllSizesToSmartAuto}
                title="Reset all custom image sizes back to Smart Auto layout"
                className="journal-figure-resize-ui flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground px-2 py-1 rounded-lg border border-border/60 hover:bg-muted/40 transition-all cursor-pointer"
              >
                <RotateCcw className="size-3" />
                <span>Smart Auto</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => setIsRecycleBinOpen(true)}
            className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground px-2.5 py-1 rounded-lg border border-border/60 hover:bg-muted/40 transition-all cursor-pointer"
          >
            <Archive className="size-3.5" />
            <span>Recycle Bin</span>
          </button>
          <label className="cursor-pointer">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-primary hover:bg-primary/10 px-2.5 py-1 rounded-lg border border-primary/20 transition-all">
              {uploading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Plus className="size-3.5" />
              )}
              <span>Add Images</span>
            </div>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={uploading}
              onChange={handleMultipleFilesUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Flattened intelligent adaptive layout */}
      <div className="journal-figure-grid" data-count={images.length}>
        {images.map((img, idx) => {
          const metricKey = `${idx}:${img.url}`;
          const cls = getImageClassification(metricKey, images.length);
          const itemH = getItemEffectiveHeight(img, cls);
          const itemStyle = { "--item-h": `${itemH}px` } as React.CSSProperties;

          return (
            <div
              key={metricKey}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              style={itemStyle}
              className={`journal-figure-item group relative ${
                cls.isLogo ? "is-logo" : ""
              } ${cls.isDenseWide ? "is-dense-wide" : ""}`}
            >
              {/* Shrink-wrapped transparent-friendly preview slot */}
              <div
                className={`group/media relative inline-flex items-center justify-center max-w-full rounded-lg journal-figure-checker ring-1 ring-border/40 ${
                  cls.isSmall ? "px-3 py-2" : "p-1.5"
                }`}
              >
                <FigureImg
                  src={img.url}
                  alt={img.caption || `Sub-image ${idx + 1}`}
                  onMeasure={(el) => recordDimensions(metricKey, el)}
                  className="journal-figure-img rounded-md"
                />

                {/* 1:1 Inspect button (top-left) */}
                <button
                  type="button"
                  onClick={() => openInspectModal(img, idx, cls.isDenseWide)}
                  aria-label={`Inspect image (${String.fromCharCode(97 + idx)}) at full resolution`}
                  title="Inspect 1:1 full resolution"
                  className="journal-figure-resize-ui absolute -top-2 -left-2 z-10 p-1.5 rounded-full bg-zinc-900/80 hover:bg-primary text-white opacity-90 sm:opacity-0 sm:group-hover/media:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer shadow-md"
                >
                  <Maximize2 className="size-3" />
                </button>

                {/* Delete sub-image button (top-right, moves to recycle bin) */}
                <button
                  type="button"
                  onClick={() => removeImage(idx)}
                  aria-label={`Move image (${String.fromCharCode(97 + idx)}) to Recycle Bin`}
                  title="Move image to Recycle Bin"
                  className="journal-figure-resize-ui absolute -top-2 -right-2 z-10 p-1.5 rounded-full bg-zinc-900/80 hover:bg-rose-600 text-white opacity-90 sm:opacity-0 sm:group-hover/media:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer shadow-md"
                >
                  <Trash2 className="size-3" />
                </button>

                {/* Corner resize handle (resizes ONLY this image unless Linked or Shift+Drag) */}
                <button
                  type="button"
                  role="slider"
                  aria-label={`Resize image (${String.fromCharCode(97 + idx)}) height (currently ${itemH}px)`}
                  aria-valuemin={SYNC_HEIGHT_MIN}
                  aria-valuemax={SYNC_HEIGHT_MAX}
                  aria-valuenow={itemH}
                  title={
                    isLinkedMode
                      ? "Drag to resize all images together (double-click to reset)"
                      : "Drag to resize this image only (double-click to reset, Shift+drag to sync all)"
                  }
                  onPointerDown={(e) => handleResizePointerDown(idx, itemH, e)}
                  onPointerMove={handleResizePointerMove}
                  onPointerUp={finishResizeSession}
                  onPointerCancel={finishResizeSession}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (isLinkedMode) commitGlobalSyncHeight(undefined);
                    else updateSubImageHeight(idx, undefined);
                  }}
                  onKeyDown={(e) => handleResizeKeyDown(idx, itemH, e)}
                  className="journal-figure-resize-ui touch-none absolute -bottom-2 -right-2 z-10 p-1.5 rounded-full bg-background/95 hover:bg-primary hover:text-primary-foreground text-muted-foreground border border-border/80 opacity-85 sm:opacity-0 sm:group-hover/media:opacity-100 focus-visible:opacity-100 transition-all cursor-nwse-resize shadow-sm"
                >
                  <MoveDiagonal2 className="size-3" />
                </button>
              </div>

              {/* Individual Sub-Caption Input */}
              <div className="flex items-center gap-1.5 w-full min-w-[160px] max-w-[300px] px-1">
                <span className="text-[11px] font-bold text-muted-foreground/70 shrink-0">
                  ({String.fromCharCode(97 + idx)})
                </span>
                <input
                  type="text"
                  value={img.caption || ""}
                  onChange={(e) => updateSubCaption(idx, e.target.value)}
                  placeholder={`Sub-caption for image (${String.fromCharCode(97 + idx)})...`}
                  className="w-full text-xs font-medium bg-transparent border-0 border-b border-border/40 hover:border-border focus:border-primary focus:ring-0 focus:outline-none py-0.5 transition-all placeholder:text-muted-foreground/40"
                />
              </div>
            </div>
          );
        })}
      </div>

      {errorMsg && <p className="text-[11px] text-destructive font-medium">{errorMsg}</p>}

      {/* Main Overall Figure Group Caption Input */}
      <div className="pt-2 border-t border-border/50 flex flex-col gap-1">
        <label className="text-[11px] font-semibold text-muted-foreground">Main Figure Title / Overall Caption</label>
        <input
          type="text"
          value={mainCaption}
          onChange={(e) => updateMainCaption(e.target.value)}
          placeholder="e.g. Figure 1: Circuit diagram, oscilloscope waveforms, and multimeter readings..."
          className="w-full text-xs font-medium bg-muted/30 hover:bg-muted/50 focus:bg-background border border-border/60 px-3 py-1.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary transition-all placeholder:text-muted-foreground/40"
        />
      </div>

      {/* Portal-Mounted Lightbox, Recycle Bin Drawer, Quick Look & Deletion Modals */}
      {renderInspectLightboxPortal()}
      {renderRecycleBinPortal()}
      {renderQuickLookPortal()}
      {renderPermanentDeletePortal()}
    </div>
  );

  // --- 1:1 FIGURE INSPECTION LIGHTBOX (ZERO-DEPENDENCY PORTAL) ---
  function renderInspectLightboxPortal() {
    if (!inspectedFigure || !mounted || typeof document === "undefined") return null;

    return createPortal(
      <div
        className="fixed inset-0 z-[1050] flex flex-col items-center justify-center p-4 sm:p-6 bg-black/85 backdrop-blur-md animate-in fade-in duration-150 select-none"
        onClick={() => setInspectedFigure(null)}
      >
        <div
          className="w-full max-w-5xl flex items-center justify-between gap-3 pb-3 text-white"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Maximize2 className="size-4 text-primary shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">
              {inspectedFigure.label ? `${inspectedFigure.label} ` : ""}
              {inspectedFigure.caption}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setInspectActualSize((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-all cursor-pointer"
            >
              {inspectActualSize ? (
                <>
                  <ZoomOut className="size-3.5" />
                  <span>Fit Screen</span>
                </>
              ) : (
                <>
                  <ZoomIn className="size-3.5" />
                  <span>1:1 Actual Size</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setInspectedFigure(null)}
              aria-label="Close figure inspection"
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div
          className={`relative max-h-[84vh] max-w-[94vw] rounded-2xl border border-white/15 bg-zinc-950/90 shadow-2xl p-3 ${
            inspectActualSize
              ? "overflow-auto"
              : "flex items-center justify-center overflow-hidden"
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={inspectedFigure.url}
            alt={inspectedFigure.caption || "Full resolution inspection"}
            className={
              inspectActualSize
                ? "block max-w-none w-auto h-auto rounded-lg"
                : "block max-h-[78vh] max-w-full w-auto h-auto object-contain rounded-lg"
            }
          />
        </div>
      </div>,
      document.body
    );
  }

  // --- RECYCLE BIN FLOATING STUDIO SHEET (PORTAL-MOUNTED) ---
  function renderRecycleBinPortal() {
    if (!isRecycleBinOpen || !mounted || typeof document === "undefined") return null;

    return createPortal(
      <div
        className="fixed inset-0 z-[999] flex items-center justify-end p-3 sm:p-4 md:p-6 bg-black/60 backdrop-blur-md animate-in fade-in duration-200 select-none"
        onClick={() => setIsRecycleBinOpen(false)}
      >
        <div
          className="w-full max-w-xl sm:max-w-2xl h-[calc(100vh-24px)] sm:h-[calc(100vh-32px)] md:h-[calc(100vh-48px)] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-2xl border border-zinc-200/90 dark:border-zinc-800/90 ring-1 ring-black/10 dark:ring-white/10 shadow-2xl rounded-3xl flex flex-col justify-between overflow-hidden animate-in slide-in-from-right duration-300"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header Bar */}
          <div className="px-6 py-4 border-b border-border/70 bg-zinc-50/80 dark:bg-zinc-850/80 backdrop-blur-md flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-2xl bg-primary/10 text-primary border border-primary/20">
                <Archive className="size-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-foreground tracking-tight">Recycle Bin</h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-muted text-muted-foreground border border-border/60">
                    {trashItems.length} {trashItems.length === 1 ? "asset" : "assets"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Images removed from document blocks
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsRecycleBinOpen(false)}
              className="size-8 rounded-full bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* Retention Information Banner */}
          <div className="mx-6 mt-4 px-3.5 py-2 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-2.5 text-xs text-amber-700 dark:text-amber-300 shrink-0">
            <Clock className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="leading-snug">
              Deleted images are automatically purged permanently after <strong className="font-bold">3 days</strong>. You can restore images back into your document at any time.
            </span>
          </div>

          {/* Body Content: Generous Media Cards */}
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3.5">
            {loadingTrash ? (
              <div className="flex flex-col items-center justify-center py-24 gap-3 text-muted-foreground">
                <Loader2 className="size-7 animate-spin text-primary" />
                <span className="text-xs font-semibold">Synchronizing recycle bin...</span>
              </div>
            ) : trashItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 gap-3.5 text-center text-muted-foreground">
                <div className="p-4 rounded-3xl bg-muted/30 border border-border/60">
                  <Archive className="size-8 text-muted-foreground/40" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">Recycle bin is empty</p>
                  <p className="text-xs text-muted-foreground max-w-[260px] leading-relaxed">
                    Any figures or photos you remove from figure blocks will be retained here for 3 days before automatic cleanup.
                  </p>
                </div>
              </div>
            ) : (
              trashItems.map((item) => (
                <div
                  key={item.id}
                  className="group relative flex items-center gap-4 p-3 rounded-2xl border border-border/70 bg-card hover:bg-muted/30 hover:border-border transition-all shadow-xs"
                >
                  {/* Generous Aspect-Adaptive Thumbnail with Quick Look Trigger */}
                  <div
                    onClick={() => setQuickLookItem(item)}
                    title="Click for full-screen Quick Look"
                    className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-2xl bg-zinc-100 dark:bg-zinc-800/80 border border-border/60 overflow-hidden relative group/thumb cursor-pointer flex items-center justify-center p-1.5 transition-all hover:ring-2 hover:ring-primary/40 shadow-xs"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.url}
                      alt={item.filename || "Deleted asset"}
                      className="max-h-full max-w-full object-contain rounded-xl transition-transform duration-200 group-hover/thumb:scale-105"
                    />

                    {/* Quick Look Hover Pill */}
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-2xs opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-all">
                      <span className="px-2 py-1 rounded-lg bg-white/90 dark:bg-zinc-900/90 text-[10px] font-bold text-foreground shadow-sm flex items-center gap-1">
                        <Eye className="size-3" /> Quick Look
                      </span>
                    </div>
                  </div>

                  {/* Metadata & Details */}
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5 pr-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-foreground truncate max-w-[240px]">
                        {item.filename || "Uploaded Image"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                        <Clock className="size-2.5" />
                        {item.daysRemaining === 1 ? "1 day left" : `${item.daysRemaining} days left`}
                      </span>

                      {item.size > 0 && (
                        <span className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
                          <FileImage className="size-3 text-muted-foreground/60" />
                          {formatFileSize(item.size)}
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-muted-foreground/80 mt-0.5">
                      Click thumbnail to inspect full-size diagram
                    </p>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <button
                      onClick={() => handleRestoreImage(item)}
                      title="Restore to current document"
                      className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90 active:scale-95 shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Restore</span>
                    </button>

                    <button
                      onClick={() => setAssetToDelete(item)}
                      title="Delete permanently"
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 transition-all cursor-pointer flex items-center gap-1"
                    >
                      <Trash2 className="size-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer Bar */}
          <div className="px-6 py-4 border-t border-border/70 bg-zinc-50/80 dark:bg-zinc-850/80 backdrop-blur-md flex items-center justify-between shrink-0">
            <span className="text-xs text-muted-foreground">
              {trashItems.length > 0
                ? "Restored images are inserted at the end of the figure block."
                : "No items pending deletion."}
            </span>
            <button
              onClick={() => setIsRecycleBinOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold border border-border bg-background hover:bg-muted transition-all cursor-pointer shadow-xs"
            >
              Close
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // --- 1-CLICK QUICK LOOK FULL-SCREEN LIGHTBOX (PORTAL-MOUNTED) ---
  function renderQuickLookPortal() {
    if (!quickLookItem || !mounted || typeof document === "undefined") return null;

    return createPortal(
      <div
        className="fixed inset-0 z-[1050] flex flex-col items-center justify-center p-4 sm:p-8 bg-black/80 backdrop-blur-xl animate-in fade-in duration-200 select-none"
        onClick={() => setQuickLookItem(null)}
      >
        {/* Lightbox Top Header */}
        <div
          className="w-full max-w-4xl flex items-center justify-between pb-3 text-white"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2">
            <Maximize2 className="size-4 text-primary" />
            <span className="text-sm font-bold truncate max-w-[300px] sm:max-w-md">
              {quickLookItem.filename || "Figure Preview"}
            </span>
            {quickLookItem.size > 0 && (
              <span className="text-xs text-zinc-400">
                ({formatFileSize(quickLookItem.size)})
              </span>
            )}
          </div>
          <button
            onClick={() => setQuickLookItem(null)}
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Lightbox Centered Image */}
        <div
          className="relative max-h-[75vh] max-w-[90vw] flex items-center justify-center overflow-hidden rounded-3xl bg-zinc-950/80 border border-white/10 shadow-2xl p-2"
          onClick={(e) => e.stopPropagation()}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={quickLookItem.url}
            alt={quickLookItem.filename || "Full preview"}
            className="max-h-[72vh] max-w-full object-contain rounded-2xl"
          />
        </div>

        {/* Bottom Action Bar */}
        <div
          className="w-full max-w-4xl flex items-center justify-between pt-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <Clock className="size-3.5 text-amber-400" />
            <span>Expires in {quickLookItem.daysRemaining} days</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setQuickLookItem(null);
                setAssetToDelete(quickLookItem);
              }}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-rose-300 hover:text-rose-200 hover:bg-rose-500/20 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="size-3.5" />
              <span>Delete Permanently</span>
            </button>
            <button
              onClick={() => handleRestoreImage(quickLookItem)}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90 active:scale-95 shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <RotateCcw className="size-3.5" />
              <span>Restore to Document</span>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // --- PERMANENT DELETION MODAL (APPLE LIQUID GLASS & VENDOR-AGNOSTIC, PORTAL-MOUNTED) ---
  function renderPermanentDeletePortal() {
    if (!assetToDelete || !mounted || typeof document === "undefined") return null;

    return createPortal(
      <div
        className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-black/65 backdrop-blur-md animate-in fade-in duration-200 select-none"
        onClick={() => setAssetToDelete(null)}
      >
        <div
          className="w-full max-w-sm rounded-3xl bg-white/95 dark:bg-zinc-900/95 border border-zinc-200/80 dark:border-zinc-800/80 shadow-2xl p-6 flex flex-col gap-4 animate-in zoom-in-95 duration-200 backdrop-blur-xl ring-1 ring-black/10 dark:ring-white/10"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Warning Icon & Title */}
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="size-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Permanently Delete Image?
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">This action cannot be undone</p>
            </div>
          </div>

          {/* 100% Vendor-Agnostic Body Text */}
          <div className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed space-y-2">
            <p>
              This image will be permanently deleted and cannot be recovered. Any blocks in your journals using this image will no longer display it.
            </p>
          </div>

          {/* Image Thumbnail Preview */}
          <div className="w-full h-28 rounded-2xl overflow-hidden bg-zinc-100 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center p-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={assetToDelete.url}
              alt="Preview"
              className="max-h-full max-w-full object-contain rounded-xl"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              onClick={() => setAssetToDelete(null)}
              disabled={permanentlyDeletingId !== null}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={handleConfirmPermanentDelete}
              disabled={permanentlyDeletingId !== null}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white shadow-md shadow-rose-600/20 flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
            >
              {permanentlyDeletingId ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Deleting...</span>
                </>
              ) : (
                <>
                  <Trash2 className="size-3.5" />
                  <span>Delete Permanently</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }
}
