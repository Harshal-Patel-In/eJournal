"use client";

import React, { useEffect, useRef, useState } from "react";
import SmilesDrawer from "smiles-drawer";
import { useTheme } from "next-themes";
import { normalizeSmilesInput } from "./iupac-resolver";

interface SmilesRendererProps {
  smiles: string;
  width?: number;
  height?: number;
  className?: string;
  theme?: "light" | "dark" | "system";
}

/**
 * High-Performance Vector SVG Chemical Structure Renderer.
 * - Powered by SmilesDrawer (ETH Zurich).
 * - Preserves & refines SmilesDrawer's true molecular bounding box (via getBBox + minSpan)
 *   so negative-origin coordinates (like Aspirin) and wide functional labels never clip.
 * - Theme-Aware: Inverts bonds for dark mode, ensures high contrast in print.
 */
export function SmilesRenderer({
  smiles,
  width = 220,
  height = 180,
  className = "",
  theme: explicitTheme,
}: SmilesRendererProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRendered, setIsRendered] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const { resolvedTheme } = useTheme();

  // Force crisp black bonds automatically if user prints directly from dark mode
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleBeforePrint = () => setIsPrinting(true);
    const handleAfterPrint = () => setIsPrinting(false);
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, []);

  const activeTheme =
    explicitTheme && explicitTheme !== "system"
      ? explicitTheme
      : isPrinting
      ? "light"
      : resolvedTheme === "dark"
      ? "dark"
      : "light";

  useEffect(() => {
    const trimmed = normalizeSmilesInput(smiles ?? "");
    if (!trimmed) return;

    let isCancelled = false;

    try {
      SmilesDrawer.parse(
        trimmed,
        (tree: unknown) => {
          const svg = svgRef.current;
          if (isCancelled || !svg) return;

          // Clear previous SVG contents
          while (svg.firstChild) {
            svg.removeChild(svg.firstChild);
          }

          const drawerOptions = {
            width,
            height,
            scale: 0,
            bondThickness: 1.5,
            bondLength: 22,
            shortBondLength: 0.85,
            bondSpacing: 0.18 * 22,
            atomVisualization: "default",
            isomeric: true,
            compactDrawing: false,
            fontSizeLarge: 8,
            fontSizeSmall: 5.5,
            padding: 18,
            experimentalSSSR: false,
          };

          const svgDrawer = new SmilesDrawer.SvgDrawer(drawerOptions);
          // Let SmilesDrawer draw and compute its natural centered viewBox
          svgDrawer.draw(tree, svg, activeTheme);

          // Refine viewBox using actual rendered DOM bounding box so edge atom labels
          // (like -COOH, -OH, -NH2) never clip, and small molecules stay proportional
          try {
            const bbox = svg.getBBox();
            if (bbox && bbox.width > 0 && bbox.height > 0) {
              const pad = 12;
              const minSpan = 105;
              const boxW = Math.max(bbox.width + pad * 2, minSpan);
              const boxH = Math.max(bbox.height + pad * 2, minSpan * (height / width));
              const cx = bbox.x + bbox.width / 2;
              const cy = bbox.y + bbox.height / 2;
              svg.setAttribute(
                "viewBox",
                `${(cx - boxW / 2).toFixed(1)} ${(cy - boxH / 2).toFixed(1)} ${boxW.toFixed(1)} ${boxH.toFixed(1)}`
              );
            }
          } catch {
            // Fallback to SmilesDrawer's already-calculated viewBox if getBBox isn't supported
          }

          svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
          svg.removeAttribute("width");
          svg.removeAttribute("height");
          svg.style.width = "100%";
          svg.style.height = "100%";

          setError(null);
          setIsRendered(true);
        },
        (err: unknown) => {
          if (isCancelled) return;
          console.warn("SMILES parse error:", err);
          setError("Invalid chemical notation");
          setIsRendered(false);
        }
      );
    } catch (err: unknown) {
      if (!isCancelled) {
        const msg = err instanceof Error ? err.message : "Failed to render structure";
        queueMicrotask(() => {
          if (!isCancelled) {
            setError(msg);
            setIsRendered(false);
          }
        });
      }
    }

    return () => {
      isCancelled = true;
    };
  }, [smiles, width, height, activeTheme]);

  if (!smiles || !smiles.trim()) {
    return (
      <div className="w-full flex items-center justify-center p-4 text-xs text-muted-foreground/60 italic border border-dashed border-border/50 rounded-xl">
        No chemical structure specified
      </div>
    );
  }

  return (
    <div
      className={`relative w-full flex items-center justify-center overflow-hidden transition-all select-none ${className}`}
      style={{ height: `${height}px`, maxWidth: `${width}px` }}
    >
      {!error && (
        <svg
          ref={svgRef}
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-full transition-opacity duration-200 chemical-molecule-svg"
          style={{
            opacity: isRendered ? 1 : 0,
          }}
        />
      )}

      {error ? (
        <div className="flex flex-col items-center justify-center p-3 text-center text-rose-500 bg-rose-500/10 border border-rose-500/25 rounded-xl text-xs gap-1">
          <span className="font-semibold">Unable to draw structure</span>
          <span className="font-mono text-[10px] opacity-80 break-all">{smiles}</span>
        </div>
      ) : null}
    </div>
  );
}
