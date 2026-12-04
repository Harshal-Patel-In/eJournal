"use client";

import React, { useMemo, useState, useRef, useId } from "react";
import { Download, Check, ImageDown, AlertCircle } from "lucide-react";
import { InlineMathText } from "@/components/inline-math-text";

export interface DataPoint {
  x: number;
  y: number;
  label?: string;
  yError?: number;
  rawX?: string;
  rawY?: string;
}

export interface ChartSeries {
  id: string;
  name: string;
  points: DataPoint[];
}

export type ChartFitType = "none" | "linear" | "quadratic" | "exponential";
export type ChartYScale = "linear" | "log10";

export interface CartesianChartProps {
  data?: DataPoint[];
  series?: ChartSeries[];
  title?: string;
  caption?: string;
  xLabel?: string;
  yLabel?: string;
  xUnit?: string;
  yUnit?: string;
  chartType?: "scatter" | "line" | "bar";
  isCategoricalX?: boolean;
  showTrendline?: boolean;
  fitType?: ChartFitType;
  yScale?: ChartYScale;
  showGrid?: boolean;
  zeroOriginAxes?: boolean;
  showDataLabels?: boolean;
  width?: number;
  height?: number;
  readOnly?: boolean;
}

interface FitResult {
  type: Exclude<ChartFitType, "none">;
  equation: string;
  r2: number;
  evaluate: (x: number) => number;
}

interface ActiveTooltip {
  seriesIdx: number;
  pointIdx: number;
  seriesName: string;
  xDisplay: string;
  yDisplay: string;
  yError?: number;
  px: number;
  py: number;
  pinned?: boolean;
}

const SERIES_TOKENS = [
  { cssVar: "var(--chart-1)", fallback: "#2563eb", dash: undefined, marker: "circle" as const },
  { cssVar: "var(--chart-3)", fallback: "#059669", dash: "6 3", marker: "square" as const },
  { cssVar: "var(--chart-4)", fallback: "#d97706", dash: "2 3", marker: "triangle" as const },
  { cssVar: "var(--chart-5)", fallback: "#dc2626", dash: "8 3 2 3", marker: "diamond" as const },
];

/**
 * Strip basic TeX syntax into readable plain text for standalone exported SVG/PNG labels.
 */
function toPlainAxisText(input: string, unit?: string): string {
  const cleaned = (input || "")
    .replace(/\$/g, "")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\theta/g, "θ")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\mu/g, "μ")
    .replace(/\\sigma/g, "σ")
    .replace(/\\Omega/g, "Ω")
    .replace(/\\degree|\^\\circ/g, "°")
    .replace(/\{([^}]*)\}/g, "$1")
    .trim();
  const cleanUnit = unit?.trim();
  return cleanUnit ? `${cleaned} (${cleanUnit})` : cleaned;
}

function formatTickValue(val: number): string {
  if (val === 0) return "0";
  const abs = Math.abs(val);
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) {
    return val.toExponential(1).replace("+", "");
  }
  const rounded = Number(val.toFixed(6));
  return String(rounded);
}

function formatPointValue(val: number): string {
  if (val === 0) return "0";
  const abs = Math.abs(val);
  if (abs >= 1e6 || (abs > 0 && abs < 1e-3)) {
    return val.toExponential(3).replace("+", "");
  }
  return String(Number(val.toFixed(4)));
}

/**
 * Heckbert's "Nice Numbers" algorithm for clean, round human-friendly axis scales.
 */
function niceNum(range: number, round: boolean): number {
  if (range <= 0 || !isFinite(range)) return 1;
  const exponent = Math.floor(Math.log10(range));
  const fraction = range / Math.pow(10, exponent);
  let niceFraction: number;

  if (round) {
    if (fraction < 1.5) niceFraction = 1;
    else if (fraction < 3) niceFraction = 2;
    else if (fraction < 7) niceFraction = 5;
    else niceFraction = 10;
  } else {
    if (fraction <= 1) niceFraction = 1;
    else if (fraction <= 2) niceFraction = 2;
    else if (fraction <= 5) niceFraction = 5;
    else niceFraction = 10;
  }

  return niceFraction * Math.pow(10, exponent);
}

function calculateNiceScale(rawMin: number, rawMax: number, targetTicks = 6, forceZero = false) {
  let min = rawMin;
  let max = rawMax;

  if (forceZero) {
    if (min > 0) min = 0;
    if (max < 0) max = 0;
  } else {
    if (min >= 0 && min <= max * 0.35) min = 0;
    if (max <= 0 && max >= min * 0.35) max = 0;
  }

  if (min === max) {
    const pad = min === 0 ? 1 : Math.abs(min) * 0.2;
    min -= pad;
    max += pad;
  }

  const range = niceNum(max - min, false);
  const tickSpacing = niceNum(range / Math.max(1, targetTicks - 1), true);
  const niceMin = Math.floor(min / tickSpacing) * tickSpacing;
  const niceMax = Math.ceil(max / tickSpacing) * tickSpacing;

  const ticks: number[] = [];
  const count = Math.max(1, Math.min(12, Math.round((niceMax - niceMin) / tickSpacing)));
  for (let i = 0; i <= count; i++) {
    ticks.push(Number((niceMin + i * tickSpacing).toFixed(8)));
  }

  return { niceMin, niceMax, tickSpacing, ticks };
}

function calculateLogScale(rawMin: number, rawMax: number) {
  const minExp = Math.floor(Math.log10(Math.max(rawMin, 1e-12)));
  const maxExp = Math.ceil(Math.log10(Math.max(rawMax, 1e-12)));
  const safeMaxExp = maxExp === minExp ? minExp + 1 : maxExp;
  const ticks: number[] = [];
  const step = safeMaxExp - minExp > 7 ? 2 : 1;
  for (let e = minExp; e <= safeMaxExp; e += step) {
    ticks.push(Math.pow(10, e));
  }
  return {
    niceMin: Math.pow(10, minExp),
    niceMax: Math.pow(10, safeMaxExp),
    ticks,
  };
}

function computeCurveFit(points: DataPoint[], fitType: ChartFitType): FitResult | null {
  if (fitType === "none" || points.length < 2) return null;

  const n = points.length;
  const meanY = points.reduce((acc, p) => acc + p.y, 0) / n;
  const ssTot = points.reduce((acc, p) => acc + Math.pow(p.y - meanY, 2), 0);

  const calcR2 = (evaluate: (x: number) => number) => {
    if (ssTot <= 1e-12) return 1;
    const ssRes = points.reduce((acc, p) => acc + Math.pow(p.y - evaluate(p.x), 2), 0);
    return Math.max(0, Math.min(1, 1 - ssRes / ssTot));
  };

  if (fitType === "linear") {
    let sx = 0, sy = 0, sxy = 0, sx2 = 0;
    for (const p of points) {
      sx += p.x;
      sy += p.y;
      sxy += p.x * p.y;
      sx2 += p.x * p.x;
    }
    const denom = n * sx2 - sx * sx;
    if (Math.abs(denom) < 1e-12) return null;
    const m = (n * sxy - sx * sy) / denom;
    const c = (sy - m * sx) / n;
    const evalFn = (x: number) => m * x + c;
    return {
      type: "linear",
      equation: `y = ${m.toFixed(4)}x ${c >= 0 ? "+" : "-"} ${Math.abs(c).toFixed(4)}`,
      r2: calcR2(evalFn),
      evaluate: evalFn,
    };
  }

  if (fitType === "quadratic") {
    if (n < 3) return null;
    let sx = 0, sx2 = 0, sx3 = 0, sx4 = 0;
    let sy = 0, sxy = 0, sx2y = 0;
    for (const p of points) {
      const x2 = p.x * p.x;
      sx += p.x;
      sx2 += x2;
      sx3 += x2 * p.x;
      sx4 += x2 * x2;
      sy += p.y;
      sxy += p.x * p.y;
      sx2y += x2 * p.y;
    }
    // 3x3 Gaussian elimination with partial pivoting
    const A = [
      [n, sx, sx2, sy],
      [sx, sx2, sx3, sxy],
      [sx2, sx3, sx4, sx2y],
    ];
    for (let col = 0; col < 3; col++) {
      let pivotRow = col;
      for (let r = col + 1; r < 3; r++) {
        if (Math.abs(A[r][col]) > Math.abs(A[pivotRow][col])) pivotRow = r;
      }
      if (Math.abs(A[pivotRow][col]) < 1e-12) return null;
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      for (let r = col + 1; r < 3; r++) {
        const factor = A[r][col] / A[col][col];
        for (let k = col; k < 4; k++) {
          A[r][k] -= factor * A[col][k];
        }
      }
    }
    const c2 = A[2][3] / A[2][2];
    const b1 = (A[1][3] - A[1][2] * c2) / A[1][1];
    const a0 = (A[0][3] - A[0][1] * b1 - A[0][2] * c2) / A[0][0];
    if (!isFinite(a0) || !isFinite(b1) || !isFinite(c2)) return null;

    const evalFn = (x: number) => c2 * x * x + b1 * x + a0;
    return {
      type: "quadratic",
      equation: `y = ${c2.toFixed(3)}x² ${b1 >= 0 ? "+" : "-"} ${Math.abs(b1).toFixed(3)}x ${a0 >= 0 ? "+" : "-"} ${Math.abs(a0).toFixed(3)}`,
      r2: calcR2(evalFn),
      evaluate: evalFn,
    };
  }

  if (fitType === "exponential") {
    const posPoints = points.filter((p) => p.y > 0);
    if (posPoints.length < 2 || posPoints.length !== points.length) return null;
    let sx = 0, slny = 0, sxlny = 0, sx2 = 0;
    for (const p of posPoints) {
      const lny = Math.log(p.y);
      sx += p.x;
      slny += lny;
      sxlny += p.x * lny;
      sx2 += p.x * p.x;
    }
    const m = posPoints.length;
    const denom = m * sx2 - sx * sx;
    if (Math.abs(denom) < 1e-12) return null;
    const b = (m * sxlny - sx * slny) / denom;
    const a = Math.exp((slny - b * sx) / m);
    if (!isFinite(a) || !isFinite(b)) return null;

    const evalFn = (x: number) => a * Math.exp(b * x);
    return {
      type: "exponential",
      equation: `y = ${a.toFixed(4)}·e^(${b.toFixed(4)}x)`,
      r2: calcR2(evalFn),
      evaluate: evalFn,
    };
  }

  return null;
}

function renderSeriesMarker(
  marker: "circle" | "square" | "triangle" | "diamond",
  px: number,
  py: number,
  size: number,
  color: string,
  highlighted: boolean
) {
  const s = highlighted ? size + 1.5 : size;
  const stroke = "var(--card, #ffffff)";
  switch (marker) {
    case "square":
      return (
        <rect
          x={px - s}
          y={py - s}
          width={s * 2}
          height={s * 2}
          rx={1.5}
          fill={color}
          stroke={stroke}
          strokeWidth={1.75}
          className="pointer-events-none transition-[transform,opacity] duration-150"
        />
      );
    case "triangle": {
      const h = s * 1.25;
      const pts = `${px},${py - h} ${px + h},${py + h * 0.85} ${px - h},${py + h * 0.85}`;
      return (
        <polygon
          points={pts}
          fill={color}
          stroke={stroke}
          strokeWidth={1.75}
          className="pointer-events-none transition-[transform,opacity] duration-150"
        />
      );
    }
    case "diamond": {
      const d = s * 1.3;
      const pts = `${px},${py - d} ${px + d},${py} ${px},${py + d} ${px - d},${py}`;
      return (
        <polygon
          points={pts}
          fill={color}
          stroke={stroke}
          strokeWidth={1.75}
          className="pointer-events-none transition-[transform,opacity] duration-150"
        />
      );
    }
    default:
      return (
        <circle
          cx={px}
          cy={py}
          r={s}
          fill={color}
          stroke={stroke}
          strokeWidth={1.75}
          className="pointer-events-none transition-[transform,opacity] duration-150"
        />
      );
  }
}

export function CartesianChart({
  data,
  series,
  title = "Experimental Graph Plot",
  caption = "",
  xLabel = "X-Axis",
  yLabel = "Y-Axis",
  xUnit = "",
  yUnit = "",
  chartType = "scatter",
  isCategoricalX = false,
  showTrendline = true,
  fitType,
  yScale = "linear",
  showGrid = true,
  zeroOriginAxes = true,
  showDataLabels = false,
  width = 680,
  height = 380,
  readOnly = false,
}: CartesianChartProps) {
  const [tooltip, setTooltip] = useState<ActiveTooltip | null>(null);
  const [exportStatus, setExportStatus] = useState<"svg" | "png" | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = useId().replace(/:/g, "");
  const titleId = useId();
  const descId = useId();

  // Backwards-compatible fit mode resolution
  const activeFit: ChartFitType =
    fitType !== undefined ? fitType : showTrendline ? "linear" : "none";

  // Normalize single `data` prop vs multi-series `series` prop
  const rawSeries: ChartSeries[] = useMemo(() => {
    if (series && series.length > 0) return series;
    return [{ id: "primary", name: yLabel, points: data || [] }];
  }, [series, data, yLabel]);

  // Filter valid points (and enforce positive Y when log10 scale is selected)
  const { normalizedSeries, droppedLogCount } = useMemo(() => {
    let omittedForLog = 0;
    const cleaned = rawSeries.map((s) => {
      const pts: DataPoint[] = [];
      for (const p of s.points) {
        if (!isFinite(p.y) || isNaN(p.y)) continue;
        if (!isCategoricalX && (!isFinite(p.x) || isNaN(p.x))) continue;
        if (yScale === "log10" && p.y <= 0) {
          omittedForLog++;
          continue;
        }
        pts.push(p);
      }
      return { ...s, points: pts };
    });
    return { normalizedSeries: cleaned, droppedLogCount: omittedForLog };
  }, [rawSeries, isCategoricalX, yScale]);

  const allPoints = useMemo(
    () => normalizedSeries.flatMap((s) => s.points),
    [normalizedSeries]
  );

  // Ordered discrete categories when rendering categorical X or bar bands
  const categories = useMemo(() => {
    if (!isCategoricalX && chartType !== "bar") return [];
    const seen = new Set<string>();
    const list: Array<{ key: string; xNum: number; label: string }> = [];

    for (const s of normalizedSeries) {
      for (const pt of s.points) {
        const key = isCategoricalX
          ? (pt.rawX ?? pt.label ?? String(pt.x))
          : String(pt.x);
        if (!seen.has(key)) {
          seen.add(key);
          list.push({
            key,
            xNum: pt.x,
            label: isCategoricalX ? (pt.label ?? pt.rawX ?? String(pt.x)) : formatTickValue(pt.x),
          });
        }
      }
    }

    if (!isCategoricalX) {
      list.sort((a, b) => a.xNum - b.xNum);
    }
    return list;
  }, [isCategoricalX, chartType, normalizedSeries]);

  const useDiscreteX = isCategoricalX || chartType === "bar";
  const rotateCategoryTicks =
    useDiscreteX && (categories.length > 6 || categories.some((c) => c.label.length > 10));

  // Compute Y bounds including +/- error bars when present
  const { minX, maxX, minY, maxY, xTicks, yTicks } = useMemo(() => {
    if (allPoints.length === 0) {
      return {
        minX: 0,
        maxX: 10,
        minY: yScale === "log10" ? 1 : 0,
        maxY: 100,
        xTicks: [0, 2, 4, 6, 8, 10],
        yTicks: yScale === "log10" ? [1, 10, 100] : [0, 20, 40, 60, 80, 100],
      };
    }

    const rawMinY = Math.min(
      ...allPoints.map((p) => (p.yError ? p.y - Math.abs(p.yError) : p.y))
    );
    const rawMaxY = Math.max(
      ...allPoints.map((p) => (p.yError ? p.y + Math.abs(p.yError) : p.y))
    );

    const yScaleCalc =
      yScale === "log10"
        ? calculateLogScale(rawMinY, rawMaxY)
        : calculateNiceScale(rawMinY, rawMaxY, 6, chartType === "bar");

    if (useDiscreteX) {
      return {
        minX: 0,
        maxX: Math.max(1, categories.length),
        minY: yScaleCalc.niceMin,
        maxY: yScaleCalc.niceMax,
        xTicks: [],
        yTicks: yScaleCalc.ticks,
      };
    }

    const rawMinX = Math.min(...allPoints.map((p) => p.x));
    const rawMaxX = Math.max(...allPoints.map((p) => p.x));
    const xScaleCalc = calculateNiceScale(rawMinX, rawMaxX, 6, false);

    return {
      minX: xScaleCalc.niceMin,
      maxX: xScaleCalc.niceMax,
      minY: yScaleCalc.niceMin,
      maxY: yScaleCalc.niceMax,
      xTicks: xScaleCalc.ticks,
      yTicks: yScaleCalc.ticks,
    };
  }, [allPoints, yScale, chartType, useDiscreteX, categories.length]);

  // Adaptive margins prevent scientific tick truncation & rotated label collisions
  const maxYTickChars = useMemo(
    () => Math.max(3, ...yTicks.map((t) => formatTickValue(t).length)),
    [yTicks]
  );
  const margin = useMemo(
    () => ({
      top: 18,
      right: 22,
      bottom: rotateCategoryTicks ? 62 : 40,
      left: Math.min(92, Math.max(54, Math.round(maxYTickChars * 6.8 + 18))),
    }),
    [maxYTickChars, rotateCategoryTicks]
  );

  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const scaleXContinuous = (val: number) => {
    if (maxX === minX) return margin.left + innerWidth / 2;
    return margin.left + ((val - minX) / (maxX - minX)) * innerWidth;
  };

  const scaleXBandCenter = (catIdx: number) => {
    const count = Math.max(1, categories.length);
    return margin.left + ((catIdx + 0.5) / count) * innerWidth;
  };

  const scaleY = (val: number) => {
    if (yScale === "log10") {
      const logMin = Math.log10(Math.max(minY, 1e-12));
      const logMax = Math.log10(Math.max(maxY, 1e-12));
      const logVal = Math.log10(Math.max(val, 1e-12));
      if (logMax === logMin) return margin.top + innerHeight / 2;
      return margin.top + innerHeight - ((logVal - logMin) / (logMax - logMin)) * innerHeight;
    }
    if (maxY === minY) return margin.top + innerHeight / 2;
    return margin.top + innerHeight - ((val - minY) / (maxY - minY)) * innerHeight;
  };

  // Resolve category index for discrete/bar points
  const categoryIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    categories.forEach((c, idx) => map.set(c.key, idx));
    return map;
  }, [categories]);

  const getPointXCoord = (pt: DataPoint) => {
    if (useDiscreteX) {
      const key = isCategoricalX ? (pt.rawX ?? pt.label ?? String(pt.x)) : String(pt.x);
      const idx = categoryIndexMap.get(key) ?? 0;
      return scaleXBandCenter(idx);
    }
    return scaleXContinuous(pt.x);
  };

  // Primary series regression / curve fit (continuous linear XY scatter/line only)
  const fitDisabledReason = useMemo(() => {
    if (activeFit === "none" || chartType === "bar") return null;
    if (isCategoricalX) return "Curve fitting requires numeric X-axis values";
    if (yScale === "log10") return "Curve fitting is shown on linear Y scale only";
    const pts = normalizedSeries[0]?.points || [];
    if (activeFit === "quadratic" && pts.length < 3) {
      return "Quadratic fit requires at least 3 data points";
    }
    if (activeFit === "exponential" && pts.some((p) => p.y <= 0)) {
      return "Exponential fit requires all Y values > 0";
    }
    return null;
  }, [activeFit, chartType, isCategoricalX, yScale, normalizedSeries]);

  const curveFit = useMemo(() => {
    if (fitDisabledReason || chartType === "bar" || useDiscreteX || yScale === "log10") {
      return null;
    }
    const pts = normalizedSeries[0]?.points || [];
    return computeCurveFit(pts, activeFit);
  }, [fitDisabledReason, chartType, useDiscreteX, yScale, normalizedSeries, activeFit]);

  const fitPathD = useMemo(() => {
    if (!curveFit) return "";
    const pts = normalizedSeries[0]?.points || [];
    if (pts.length < 2) return "";
    const xStart = Math.min(...pts.map((p) => p.x));
    const xEnd = Math.max(...pts.map((p) => p.x));
    const segments = curveFit.type === "linear" ? 2 : 48;
    let d = "";
    for (let i = 0; i <= segments; i++) {
      const x = xStart + ((xEnd - xStart) * i) / segments;
      const y = curveFit.evaluate(x);
      if (!isFinite(y)) continue;
      const px =
        maxX === minX
          ? margin.left + innerWidth / 2
          : margin.left + ((x - minX) / (maxX - minX)) * innerWidth;
      const py =
        maxY === minY
          ? margin.top + innerHeight / 2
          : margin.top + innerHeight - ((y - minY) / (maxY - minY)) * innerHeight;
      d += d === "" ? `M ${px.toFixed(2)} ${py.toFixed(2)}` : ` L ${px.toFixed(2)} ${py.toFixed(2)}`;
    }
    return d;
  }, [curveFit, normalizedSeries, minX, maxX, minY, maxY, margin, innerWidth, innerHeight]);

  // Build standalone light-paper SVG markup with embedded title, axes, legend, and resolved colors
  const buildStandaloneSvgMarkup = (): string | null => {
    if (!svgRef.current) return null;

    const rootStyles =
      typeof window !== "undefined" ? getComputedStyle(document.documentElement) : null;
    const resolveCssVar = (varName: string, fallback: string) => {
      const val = rootStyles?.getPropertyValue(varName).trim();
      if (!val) return fallback;
      // Convert browser oklch/rgb value via temporary probe so external SVG tools render accurately
      const probe = document.createElement("span");
      probe.style.color = val;
      probe.style.display = "none";
      document.body.appendChild(probe);
      const computed = getComputedStyle(probe).color;
      document.body.removeChild(probe);
      return computed || fallback;
    };

    const resolvedPalette = SERIES_TOKENS.map((t) => {
      const match = t.cssVar.match(/var\((--[^)]+)\)/);
      return match ? resolveCssVar(match[1], t.fallback) : t.fallback;
    });

    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    // Strip interactive hit targets & export-excluded markers
    clone.querySelectorAll("[data-export-ignore='true']").forEach((el) => el.remove());

    // Inline computed colors on series/axes for crisp standalone white-paper readability
    clone.querySelectorAll("[data-series-idx]").forEach((el) => {
      const idx = Number(el.getAttribute("data-series-idx") || "0");
      const hex = resolvedPalette[idx % resolvedPalette.length];
      if (el.getAttribute("stroke") && el.getAttribute("stroke") !== "none") {
        el.setAttribute("stroke", hex);
      }
      if (el.getAttribute("fill") && el.getAttribute("fill") !== "none") {
        el.setAttribute("fill", hex);
      }
    });

    clone.querySelectorAll(".svg-axis-line").forEach((el) => {
      el.setAttribute("stroke", "#18181b");
    });
    clone.querySelectorAll(".svg-grid-line").forEach((el) => {
      el.setAttribute("stroke", "#d4d4d8");
    });
    clone.querySelectorAll(".svg-tick-text").forEach((el) => {
      el.setAttribute("fill", "#52525b");
      el.setAttribute("font-family", "ui-monospace, SFMono-Regular, Menlo, monospace");
      el.setAttribute("font-size", "11");
    });
    clone.querySelectorAll(".svg-fit-line").forEach((el) => {
      el.setAttribute("stroke", "#dc2626");
    });

    const headerPad = 42;
    const footerPad = curveFit || caption ? 52 : 34;
    const totalW = width + 24;
    const totalH = height + headerPad + footerPad;

    const svgNS = "http://www.w3.org/2000/svg";
    const wrapper = document.createElementNS(svgNS, "svg");
    wrapper.setAttribute("xmlns", svgNS);
    wrapper.setAttribute("width", String(totalW));
    wrapper.setAttribute("height", String(totalH));
    wrapper.setAttribute("viewBox", `0 0 ${totalW} ${totalH}`);

    const bg = document.createElementNS(svgNS, "rect");
    bg.setAttribute("width", String(totalW));
    bg.setAttribute("height", String(totalH));
    bg.setAttribute("fill", "#ffffff");
    wrapper.appendChild(bg);

    const addText = (
      text: string,
      x: number,
      y: number,
      opts: { size?: number; weight?: string; fill?: string; anchor?: string; transform?: string } = {}
    ) => {
      const t = document.createElementNS(svgNS, "text");
      t.setAttribute("x", String(x));
      t.setAttribute("y", String(y));
      t.setAttribute("font-family", "system-ui, -apple-system, Segoe UI, sans-serif");
      t.setAttribute("font-size", String(opts.size ?? 12));
      t.setAttribute("font-weight", opts.weight ?? "600");
      t.setAttribute("fill", opts.fill ?? "#18181b");
      t.setAttribute("text-anchor", opts.anchor ?? "middle");
      if (opts.transform) t.setAttribute("transform", opts.transform);
      t.textContent = text;
      wrapper.appendChild(t);
    };

    // Figure title & inline Y-axis title
    addText(toPlainAxisText(title), totalW / 2, 24, { size: 14, weight: "600" });
    addText(toPlainAxisText(yLabel, yUnit), 16, headerPad + height / 2, {
      size: 11,
      weight: "600",
      fill: "#3f3f46",
      transform: `rotate(-90 16 ${headerPad + height / 2})`,
    });

    // Plot group shifted cleanly inside paper wrapper
    const plotGroup = document.createElementNS(svgNS, "g");
    plotGroup.setAttribute("transform", `translate(18, ${headerPad})`);
    while (clone.firstChild) {
      plotGroup.appendChild(clone.firstChild);
    }
    wrapper.appendChild(plotGroup);

    // X-axis label & fit/caption footer
    addText(toPlainAxisText(xLabel, xUnit), totalW / 2, headerPad + height + 16, {
      size: 11,
      weight: "600",
      fill: "#3f3f46",
    });

    if (curveFit) {
      addText(
        `${curveFit.equation}   |   R² = ${curveFit.r2.toFixed(4)}`,
        totalW / 2,
        headerPad + height + 36,
        { size: 11, weight: "500", fill: "#52525b" }
      );
    } else if (caption) {
      addText(toPlainAxisText(caption), totalW / 2, headerPad + height + 36, {
        size: 11,
        weight: "500",
        fill: "#52525b",
      });
    }

    return new XMLSerializer().serializeToString(wrapper);
  };

  const handleDownloadSVG = () => {
    const svgMarkup = buildStandaloneSvgMarkup();
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(title || "figure_plot").replace(/\s+/g, "_")}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportStatus("svg");
    setTimeout(() => setExportStatus(null), 2000);
  };

  const handleDownloadPNG = () => {
    const svgMarkup = buildStandaloneSvgMarkup();
    if (!svgMarkup) return;
    const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          const pngUrl = URL.createObjectURL(pngBlob);
          const link = document.createElement("a");
          link.href = pngUrl;
          link.download = `${(title || "figure_plot").replace(/\s+/g, "_")}.png`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(pngUrl);
        }, "image/png");
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
    setExportStatus("png");
    setTimeout(() => setExportStatus(null), 2000);
  };

  // Clamped tooltip placement
  const tooltipStyle = useMemo(() => {
    if (!tooltip) return null;
    const xPct = (tooltip.px / width) * 100;
    const yPct = (tooltip.py / height) * 100;

    let transform = "translate(-50%, calc(-100% - 12px))";
    let alignment: "center" | "left" | "right" = "center";
    if (xPct > 78) {
      transform = "translate(-100%, calc(-100% - 12px))";
      alignment = "right";
    } else if (xPct < 22) {
      transform = "translate(0%, calc(-100% - 12px))";
      alignment = "left";
    }
    return { left: `${xPct}%`, top: `${yPct}%`, transform, alignment };
  }, [tooltip, width, height]);

  // Flat point index list for ArrowLeft / ArrowRight keyboard navigation
  const flatTargets = useMemo(() => {
    const items: Array<{ seriesIdx: number; pointIdx: number; pt: DataPoint; seriesName: string }> = [];
    normalizedSeries.forEach((s, sIdx) => {
      s.points.forEach((pt, pIdx) => {
        items.push({ seriesIdx: sIdx, pointIdx: pIdx, pt, seriesName: s.name });
      });
    });
    return items;
  }, [normalizedSeries]);

  const showPointTooltip = (
    sIdx: number,
    pIdx: number,
    sName: string,
    pt: DataPoint,
    px: number,
    py: number,
    pinned = false
  ) => {
    setTooltip({
      seriesIdx: sIdx,
      pointIdx: pIdx,
      seriesName: sName,
      xDisplay: isCategoricalX ? (pt.label ?? pt.rawX ?? String(pt.x)) : formatPointValue(pt.x),
      yDisplay: formatPointValue(pt.y),
      yError: pt.yError,
      px,
      py,
      pinned,
    });
  };

  const handlePointKeyDown = (
    e: React.KeyboardEvent<SVGGraphicsElement>,
    sIdx: number,
    pIdx: number
  ) => {
    if (e.key === "Escape") {
      setTooltip(null);
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const curPos = flatTargets.findIndex(
        (t) => t.seriesIdx === sIdx && t.pointIdx === pIdx
      );
      if (curPos === -1 || flatTargets.length === 0) return;
      const nextPos =
        e.key === "ArrowRight"
          ? (curPos + 1) % flatTargets.length
          : (curPos - 1 + flatTargets.length) % flatTargets.length;
      const nextTarget = flatTargets[nextPos];
      const nextEl = svgRef.current?.querySelector(
        `[data-point-focus="${nextTarget.seriesIdx}-${nextTarget.pointIdx}"]`
      ) as HTMLElement | null;
      nextEl?.focus();
    }
  };

  // Origin crosshair coordinates when negative and positive values coexist
  const showZeroX =
    zeroOriginAxes && !useDiscreteX && minX < 0 && maxX > 0;
  const showZeroY =
    zeroOriginAxes && yScale === "linear" && minY < 0 && maxY > 0;

  return (
    <figure className="flex flex-col gap-2.5 w-full page-break-avoid">
      {/* Publication Header: Quiet Typography, Point Badge & Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-border/50 print:border-zinc-300">
        <div className="flex items-center gap-2 min-w-0">
          <h4 id={titleId} className="text-sm font-semibold text-foreground truncate">
            <InlineMathText text={title} />
          </h4>
          <span className="text-[11px] font-mono tabular-nums text-muted-foreground print:text-zinc-600 shrink-0">
            ({allPoints.length} {allPoints.length === 1 ? "pt" : "pts"}
            {normalizedSeries.length > 1 ? ` · ${normalizedSeries.length} series` : ""})
          </span>
        </div>

        {!readOnly && (
          <div className="flex items-center gap-1 print:hidden">
            <button
              type="button"
              onClick={handleDownloadSVG}
              title="Download standalone publication SVG"
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              {exportStatus === "svg" ? (
                <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Download className="size-3" />
              )}
              <span>{exportStatus === "svg" ? "SVG saved" : "SVG"}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPNG}
              title="Download high-resolution 2× PNG"
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              {exportStatus === "png" ? (
                <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ImageDown className="size-3" />
              )}
              <span>{exportStatus === "png" ? "PNG saved" : "PNG"}</span>
            </button>
          </div>
        )}
      </div>

      {/* Inline Warnings (e.g. Log10 negative omission or invalid curve fit domain) */}
      {(droppedLogCount > 0 || fitDisabledReason) && (
        <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-medium print:hidden">
          <AlertCircle className="size-3.5 shrink-0" />
          <span>
            {droppedLogCount > 0
              ? `Log₁₀ scale omitted ${droppedLogCount} non-positive Y value(s). `
              : ""}
            {fitDisabledReason || ""}
          </span>
        </div>
      )}

      {/* Quiet Y-Axis Quantity Header (Supports full KaTeX formulas + units) */}
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground/90 pl-1 select-none">
        <div className="flex items-baseline gap-1">
          <InlineMathText text={yLabel} />
          {yUnit?.trim() && (
            <span className="text-[11px] font-normal text-muted-foreground">({yUnit.trim()})</span>
          )}
        </div>

        {/* Multi-Series / Fit Legend */}
        {(normalizedSeries.length > 1 || curveFit) && (
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            {normalizedSeries.map((s, sIdx) => {
              const token = SERIES_TOKENS[sIdx % SERIES_TOKENS.length];
              return (
                <span key={s.id} className="inline-flex items-center gap-1.5">
                  <svg width="14" height="10" aria-hidden="true" className="shrink-0">
                    {chartType !== "scatter" && (
                      <line
                        x1="0"
                        y1="5"
                        x2="14"
                        y2="5"
                        stroke={token.cssVar}
                        strokeWidth="2"
                        strokeDasharray={token.dash}
                      />
                    )}
                    {chartType === "scatter" || chartType === "line" ? (
                      <circle cx="7" cy="5" r="3" fill={token.cssVar} />
                    ) : (
                      <rect x="2" y="1" width="10" height="8" rx="1.5" fill={token.cssVar} />
                    )}
                  </svg>
                  <InlineMathText text={s.name} />
                </span>
              );
            })}
            {curveFit && (
              <span className="inline-flex items-center gap-1.5">
                <svg width="14" height="10" aria-hidden="true" className="shrink-0">
                  <line
                    x1="0"
                    y1="5"
                    x2="14"
                    y2="5"
                    stroke="#dc2626"
                    strokeWidth="2"
                    strokeDasharray="4 2"
                  />
                </svg>
                <span>
                  {curveFit.type === "linear"
                    ? "Linear fit"
                    : curveFit.type === "quadratic"
                      ? "Quadratic fit"
                      : "Exp. fit"}
                </span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Main SVG Plot Canvas (Clean, borderless paper stage) */}
      <div
        className="relative w-full flex flex-col items-center overflow-visible"
        onClick={() => {
          if (tooltip?.pinned) setTooltip(null);
        }}
      >
        <svg
          ref={svgRef}
          role="img"
          aria-labelledby={titleId}
          aria-describedby={descId}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full max-w-2xl h-auto select-none overflow-visible"
        >
          <title>{toPlainAxisText(title)}</title>
          <desc id={descId}>
            {`${chartType} plot of ${toPlainAxisText(yLabel, yUnit)} versus ${toPlainAxisText(xLabel, xUnit)} with ${allPoints.length} data points.${
              curveFit ? ` Fitted equation: ${curveFit.equation}, R-squared ${curveFit.r2.toFixed(4)}.` : ""
            }`}
          </desc>

          <defs>
            <clipPath id={clipId}>
              <rect
                x={margin.left}
                y={margin.top}
                width={innerWidth}
                height={innerHeight}
              />
            </clipPath>
          </defs>

          {/* Subtle Graph Gridlines */}
          {showGrid && (
            <g className="opacity-55">
              {!useDiscreteX
                ? xTicks.map((tick, i) => (
                    <line
                      key={`gx-${i}`}
                      x1={scaleXContinuous(tick)}
                      y1={margin.top}
                      x2={scaleXContinuous(tick)}
                      y2={margin.top + innerHeight}
                      stroke="currentColor"
                      className="svg-grid-line text-border"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  ))
                : categories.map((_, idx) => (
                    <line
                      key={`gx-cat-${idx}`}
                      x1={scaleXBandCenter(idx)}
                      y1={margin.top}
                      x2={scaleXBandCenter(idx)}
                      y2={margin.top + innerHeight}
                      stroke="currentColor"
                      className="svg-grid-line text-border"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  ))}
              {yTicks.map((tick, i) => (
                <line
                  key={`gy-${i}`}
                  x1={margin.left}
                  y1={scaleY(tick)}
                  x2={margin.left + innerWidth}
                  y2={scaleY(tick)}
                  stroke="currentColor"
                  className="svg-grid-line text-border"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              ))}
            </g>
          )}

          {/* Optional 4-Quadrant Origin Crosshairs */}
          {showZeroX && (
            <line
              x1={scaleXContinuous(0)}
              y1={margin.top}
              x2={scaleXContinuous(0)}
              y2={margin.top + innerHeight}
              stroke="currentColor"
              className="svg-axis-line text-foreground/45"
              strokeWidth="1"
            />
          )}
          {showZeroY && (
            <line
              x1={margin.left}
              y1={scaleY(0)}
              x2={margin.left + innerWidth}
              y2={scaleY(0)}
              stroke="currentColor"
              className="svg-axis-line text-foreground/45"
              strokeWidth="1"
            />
          )}

          {/* Primary L-Axes */}
          <line
            x1={margin.left}
            y1={margin.top + innerHeight}
            x2={margin.left + innerWidth}
            y2={margin.top + innerHeight}
            stroke="currentColor"
            className="svg-axis-line text-foreground/85"
            strokeWidth="1.5"
          />
          <line
            x1={margin.left}
            y1={margin.top}
            x2={margin.left}
            y2={margin.top + innerHeight}
            stroke="currentColor"
            className="svg-axis-line text-foreground/85"
            strokeWidth="1.5"
          />

          {/* X-Axis Ticks (Continuous vs Categorical Bands) */}
          {!useDiscreteX
            ? xTicks.map((tick, i) => {
                const px = scaleXContinuous(tick);
                return (
                  <g key={`xtick-${i}`} transform={`translate(${px}, ${margin.top + innerHeight})`}>
                    <line y2="5" stroke="currentColor" className="svg-axis-line text-foreground/75" strokeWidth="1.25" />
                    <text
                      y="18"
                      textAnchor="middle"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                      className="svg-tick-text text-[11px] font-mono fill-muted-foreground select-none"
                    >
                      {formatTickValue(tick)}
                    </text>
                  </g>
                );
              })
            : categories.map((cat, idx) => {
                const px = scaleXBandCenter(idx);
                const truncated = cat.label.length > 14 ? `${cat.label.slice(0, 12)}…` : cat.label;
                return (
                  <g key={`xc-${cat.key}`} transform={`translate(${px}, ${margin.top + innerHeight})`}>
                    <line y2="5" stroke="currentColor" className="svg-axis-line text-foreground/75" strokeWidth="1.25" />
                    <text
                      y={rotateCategoryTicks ? "12" : "18"}
                      x={rotateCategoryTicks ? "-4" : "0"}
                      textAnchor={rotateCategoryTicks ? "end" : "middle"}
                      transform={rotateCategoryTicks ? "rotate(-28)" : undefined}
                      style={{ fontVariantNumeric: "tabular-nums" }}
                      className="svg-tick-text text-[11px] font-mono fill-muted-foreground select-none"
                    >
                      {truncated}
                    </text>
                  </g>
                );
              })}

          {/* Y-Axis Ticks */}
          {yTicks.map((tick, i) => {
            const py = scaleY(tick);
            return (
              <g key={`ytick-${i}`} transform={`translate(${margin.left}, ${py})`}>
                <line x2="-5" stroke="currentColor" className="svg-axis-line text-foreground/75" strokeWidth="1.25" />
                <text
                  x="-9"
                  y="3.5"
                  textAnchor="end"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  className="svg-tick-text text-[11px] font-mono fill-muted-foreground select-none"
                >
                  {formatTickValue(tick)}
                </text>
              </g>
            );
          })}

          {/* Clipped Data Layer */}
          <g clipPath={`url(#${clipId})`}>
            {/* Grouped / Single Bar Chart */}
            {chartType === "bar" &&
              normalizedSeries.map((s, sIdx) => {
                const token = SERIES_TOKENS[sIdx % SERIES_TOKENS.length];
                const seriesCount = Math.max(1, normalizedSeries.length);
                const bandWidth = innerWidth / Math.max(1, categories.length);
                const groupWidth = Math.min(bandWidth * 0.74, seriesCount * 36);
                const barWidth = Math.max(6, Math.min(34, (groupWidth - (seriesCount - 1) * 3) / seriesCount));
                const baselineY = scaleY(yScale === "log10" ? minY : 0);

                return s.points.map((pt, pIdx) => {
                  const bandCenter = getPointXCoord(pt);
                  const groupStart = bandCenter - groupWidth / 2;
                  const barX = groupStart + sIdx * (barWidth + 3);
                  const py = scaleY(pt.y);
                  const barY = Math.min(baselineY, py);
                  const barH = Math.max(1, Math.abs(baselineY - py));
                  const labelX = barX + barWidth / 2;
                  const isActive = tooltip?.seriesIdx === sIdx && tooltip?.pointIdx === pIdx;

                  return (
                    <g key={`bar-${sIdx}-${pIdx}`}>
                      <rect
                        data-series-idx={sIdx}
                        data-point-focus={`${sIdx}-${pIdx}`}
                        tabIndex={0}
                        role="button"
                        aria-label={`${s.name}: ${pt.label ?? pt.rawX ?? pt.x}, value ${formatPointValue(pt.y)}`}
                        x={barX}
                        y={barY}
                        width={barWidth}
                        height={barH}
                        rx="2"
                        fill={token.cssVar}
                        opacity={isActive ? 1 : 0.88}
                        className="cursor-pointer outline-none focus-visible:stroke-foreground focus-visible:stroke-2 transition-opacity"
                        onMouseEnter={() =>
                          showPointTooltip(sIdx, pIdx, s.name, pt, labelX, barY)
                        }
                        onMouseLeave={() => {
                          if (!tooltip?.pinned) setTooltip(null);
                        }}
                        onFocus={() =>
                          showPointTooltip(sIdx, pIdx, s.name, pt, labelX, barY, true)
                        }
                        onBlur={() => setTooltip(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          showPointTooltip(sIdx, pIdx, s.name, pt, labelX, barY, true);
                        }}
                        onKeyDown={(e) => handlePointKeyDown(e, sIdx, pIdx)}
                      />

                      {pt.yError !== undefined && pt.yError > 0 && (
                        <g stroke="currentColor" className="text-foreground/75 pointer-events-none" strokeWidth="1.25">
                          <line
                            x1={labelX}
                            y1={scaleY(pt.y + pt.yError)}
                            x2={labelX}
                            y2={scaleY(yScale === "log10" ? Math.max(minY, pt.y - pt.yError) : pt.y - pt.yError)}
                          />
                          <line x1={labelX - 3.5} y1={scaleY(pt.y + pt.yError)} x2={labelX + 3.5} y2={scaleY(pt.y + pt.yError)} />
                          <line
                            x1={labelX - 3.5}
                            y1={scaleY(yScale === "log10" ? Math.max(minY, pt.y - pt.yError) : pt.y - pt.yError)}
                            x2={labelX + 3.5}
                            y2={scaleY(yScale === "log10" ? Math.max(minY, pt.y - pt.yError) : pt.y - pt.yError)}
                          />
                        </g>
                      )}

                      {showDataLabels && (
                        <text
                          x={labelX}
                          y={Math.max(margin.top + 10, barY - 4)}
                          textAnchor="middle"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                          className="svg-tick-text text-[10px] font-mono fill-foreground/80 pointer-events-none"
                        >
                          {formatTickValue(pt.y)}
                        </text>
                      )}
                    </g>
                  );
                });
              })}

            {/* Continuous Polyline Series */}
            {chartType === "line" &&
              normalizedSeries.map((s, sIdx) => {
                if (s.points.length < 2) return null;
                const token = SERIES_TOKENS[sIdx % SERIES_TOKENS.length];
                const ordered = isCategoricalX
                  ? s.points
                  : [...s.points].sort((a, b) => a.x - b.x);
                const d = ordered.reduce((acc, pt, idx) => {
                  const px = getPointXCoord(pt);
                  const py = scaleY(pt.y);
                  return idx === 0 ? `M ${px.toFixed(2)} ${py.toFixed(2)}` : `${acc} L ${px.toFixed(2)} ${py.toFixed(2)}`;
                }, "");

                return (
                  <path
                    key={`line-${s.id}`}
                    data-series-idx={sIdx}
                    d={d}
                    fill="none"
                    stroke={token.cssVar}
                    strokeWidth="2.25"
                    strokeDasharray={token.dash}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="pointer-events-none"
                  />
                );
              })}

            {/* Primary Series Fitted Curve (Linear / Quadratic / Exponential) */}
            {fitPathD && (
              <path
                d={fitPathD}
                fill="none"
                stroke="#dc2626"
                strokeWidth="1.75"
                strokeDasharray="5 3"
                className="svg-fit-line pointer-events-none"
              />
            )}

            {/* Error Bars & Markers for Scatter / Line */}
            {(chartType === "scatter" || chartType === "line") &&
              normalizedSeries.map((s, sIdx) => {
                const token = SERIES_TOKENS[sIdx % SERIES_TOKENS.length];
                return s.points.map((pt, pIdx) => {
                  const px = getPointXCoord(pt);
                  const py = scaleY(pt.y);
                  const isActive =
                    tooltip?.seriesIdx === sIdx && tooltip?.pointIdx === pIdx;

                  return (
                    <g key={`pt-${sIdx}-${pIdx}`}>
                      {pt.yError !== undefined && pt.yError > 0 && (
                        <g
                          stroke={token.cssVar}
                          data-series-idx={sIdx}
                          strokeWidth="1.25"
                          opacity="0.75"
                          className="pointer-events-none"
                        >
                          <line
                            x1={px}
                            y1={scaleY(pt.y + pt.yError)}
                            x2={px}
                            y2={scaleY(
                              yScale === "log10"
                                ? Math.max(minY, pt.y - pt.yError)
                                : pt.y - pt.yError
                            )}
                          />
                          <line
                            x1={px - 4}
                            y1={scaleY(pt.y + pt.yError)}
                            x2={px + 4}
                            y2={scaleY(pt.y + pt.yError)}
                          />
                          <line
                            x1={px - 4}
                            y1={scaleY(
                              yScale === "log10"
                                ? Math.max(minY, pt.y - pt.yError)
                                : pt.y - pt.yError
                            )}
                            x2={px + 4}
                            y2={scaleY(
                              yScale === "log10"
                                ? Math.max(minY, pt.y - pt.yError)
                                : pt.y - pt.yError
                            )}
                          />
                        </g>
                      )}

                      {isActive && (
                        <circle
                          data-export-ignore="true"
                          cx={px}
                          cy={py}
                          r="9"
                          fill={token.cssVar}
                          opacity="0.2"
                          className="pointer-events-none"
                        />
                      )}

                      <g data-series-idx={sIdx}>
                        {renderSeriesMarker(
                          token.marker,
                          px,
                          py,
                          4,
                          token.cssVar,
                          isActive
                        )}
                      </g>

                      {/* Accessible keyboard & pointer hit target (ignored in SVG export) */}
                      <circle
                        data-export-ignore="true"
                        data-point-focus={`${sIdx}-${pIdx}`}
                        tabIndex={0}
                        role="button"
                        aria-label={`${s.name}: ${
                          isCategoricalX ? (pt.label ?? pt.rawX ?? pt.x) : formatPointValue(pt.x)
                        }, Y equals ${formatPointValue(pt.y)}${
                          pt.yError ? ` plus or minus ${formatPointValue(pt.yError)}` : ""
                        }`}
                        cx={px}
                        cy={py}
                        r="14"
                        fill="transparent"
                        className="cursor-pointer outline-none focus-visible:stroke-primary focus-visible:stroke-2"
                        onMouseEnter={() => showPointTooltip(sIdx, pIdx, s.name, pt, px, py)}
                        onMouseLeave={() => {
                          if (!tooltip?.pinned) setTooltip(null);
                        }}
                        onFocus={() => showPointTooltip(sIdx, pIdx, s.name, pt, px, py, true)}
                        onBlur={() => setTooltip(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          showPointTooltip(sIdx, pIdx, s.name, pt, px, py, true);
                        }}
                        onKeyDown={(e) => handlePointKeyDown(e, sIdx, pIdx)}
                      />
                    </g>
                  );
                });
              })}
          </g>
        </svg>

        {/* Elevated Clamped Tooltip */}
        {tooltip && tooltipStyle && (
          <div
            data-export-ignore="true"
            className="absolute z-30 pointer-events-none bg-zinc-900/95 dark:bg-zinc-100/95 text-white dark:text-zinc-900 shadow-lg rounded-lg px-2.5 py-1.5 text-[11px] font-mono select-none whitespace-nowrap ring-1 ring-black/10 transition-opacity duration-100 print:hidden"
            style={{
              left: tooltipStyle.left,
              top: tooltipStyle.top,
              transform: tooltipStyle.transform,
            }}
          >
            {normalizedSeries.length > 1 && (
              <div className="text-[10px] font-sans font-medium opacity-75 mb-0.5">
                {tooltip.seriesName}
              </div>
            )}
            <div className="flex items-center gap-2 font-medium tabular-nums">
              <span>{tooltip.xDisplay}</span>
              <span className="opacity-40">,</span>
              <strong className="font-semibold">
                {tooltip.yDisplay}
                {tooltip.yError ? ` ± ${formatPointValue(tooltip.yError)}` : ""}
              </strong>
            </div>
          </div>
        )}
      </div>

      {/* Quiet Centered X-Axis Quantity + Unit */}
      <div className="flex items-baseline justify-center gap-1 text-xs font-medium text-foreground/90 select-none">
        <InlineMathText text={xLabel} />
        {xUnit?.trim() && (
          <span className="text-[11px] font-normal text-muted-foreground">({xUnit.trim()})</span>
        )}
      </div>

      {/* Concise Curve Fit Statistical Readout */}
      {curveFit && (
        <div className="mt-1 px-3 py-2 bg-muted/35 border border-border/60 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs print:bg-zinc-50 print:border-zinc-300">
          <div className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-red-600 shrink-0" />
            <span className="font-medium text-muted-foreground">
              {curveFit.type === "linear"
                ? "Linear fit:"
                : curveFit.type === "quadratic"
                  ? "Quadratic fit:"
                  : "Exponential fit:"}
            </span>
            <span className="font-mono tabular-nums text-foreground font-medium">
              {curveFit.equation}
            </span>
          </div>
          <div className="font-mono tabular-nums text-xs">
            <span className="text-muted-foreground">R² = </span>
            <strong
              className={
                curveFit.r2 > 0.95
                  ? "text-emerald-600 dark:text-emerald-400 font-semibold print:text-zinc-900"
                  : "text-amber-600 dark:text-amber-400 font-semibold print:text-zinc-900"
              }
            >
              {curveFit.r2.toFixed(4)}
            </strong>
          </div>
        </div>
      )}

      {/* Academic Figure Caption (displayed in Preview/Print when provided) */}
      {readOnly && caption?.trim() && (
        <figcaption className="text-xs text-muted-foreground text-center leading-snug pt-0.5 max-w-[92%] mx-auto print:text-zinc-700">
          <InlineMathText text={caption.trim()} />
        </figcaption>
      )}

      {/* Screen-Reader Accessible Data Summary Table */}
      <table className="sr-only">
        <caption>{toPlainAxisText(title)}</caption>
        <thead>
          <tr>
            <th>{toPlainAxisText(xLabel, xUnit)}</th>
            {normalizedSeries.map((s) => (
              <th key={s.id}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(normalizedSeries[0]?.points || []).map((pt, rowIdx) => (
            <tr key={rowIdx}>
              <td>{isCategoricalX ? (pt.label ?? pt.rawX ?? pt.x) : pt.x}</td>
              {normalizedSeries.map((s) => (
                <td key={s.id}>{s.points[rowIdx]?.y ?? ""}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export default CartesianChart;
