"use client";

import React, { useMemo, useState } from "react";
import {
  LineChart,
  BarChart2,
  ScatterChart,
  Table as TableIcon,
  Settings2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useDocumentStore, JournalBlock } from "../use-document-store";
import {
  CartesianChart,
  ChartFitType,
  ChartSeries,
  ChartYScale,
  DataPoint,
} from "@/components/editor/cartesian-chart";
import { GlassDropdown, DropdownOption } from "@/components/ui/glass-dropdown";
import { InlineMathText } from "@/components/inline-math-text";

interface GraphBlockProps {
  id: string;
  content: {
    title?: string;
    caption?: string;
    sourceTableId?: string;
    xAxisColumn?: string;
    xUnit?: string;
    yAxisColumn?: string;
    yAxisColumns?: string[];
    yUnit?: string;
    yErrorColumn?: string;
    chartType?: "scatter" | "line" | "bar";
    showTrendline?: boolean;
    fitType?: ChartFitType;
    yScale?: ChartYScale;
    showGrid?: boolean;
    zeroOriginAxes?: boolean;
    showDataLabels?: boolean;
  };
  previewMode: boolean;
  allBlocks?: JournalBlock[];
}

/**
 * Parse numerical cell values including standard floats, signed exponents,
 * and LaTeX/ASCII scientific notation (e.g. "1.5 * 10^-3", "2.5e-3", "-4.2").
 */
function parseScientificNumber(val: string): number {
  if (!val) return NaN;
  const clean = val.trim();
  if (!clean) return NaN;

  // Reject partial text strings like "25 mg" or "Trial 1" unless purely numeric
  const sciMatch = clean.match(
    /^([-+]?[0-9]*\.?[0-9]+)\s*(?:\*|\\times|x)\s*10\^?\{?([-+]?[0-9]+)\}?$/i
  );
  if (sciMatch) {
    const coeff = parseFloat(sciMatch[1]);
    const exp = parseInt(sciMatch[2], 10);
    return coeff * Math.pow(10, exp);
  }

  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(clean)) {
    return Number(clean);
  }

  return NaN;
}

export default function GraphBlock({
  id,
  content,
  previewMode,
  allBlocks,
}: GraphBlockProps) {
  const { blocks, updateBlock } = useDocumentStore();
  const [showAdvanced, setShowAdvanced] = useState(false);

  const title = content.title ?? "Experimental Graph Plot";
  const caption = content.caption ?? "";
  const chartType = content.chartType ?? "scatter";
  const showGrid = content.showGrid ?? true;
  const yScale: ChartYScale = content.yScale ?? "linear";
  const zeroOriginAxes = content.zeroOriginAxes ?? true;
  const showDataLabels = content.showDataLabels ?? false;
  const xUnit = content.xUnit ?? "";
  const yUnit = content.yUnit ?? "";
  const yErrorColumn = content.yErrorColumn ?? "";

  // Preserve legacy `showTrendline` while supporting linear / quadratic / exponential fits
  const fitType: ChartFitType =
    content.fitType !== undefined
      ? content.fitType
      : content.showTrendline === false
        ? "none"
        : "linear";

  // Find all table blocks in the document
  const tableBlocks = useMemo(() => {
    const sourceList = allBlocks || blocks;
    return sourceList.filter((b) => b.type === "table");
  }, [allBlocks, blocks]);

  // Determine active source table
  const sourceTable = useMemo(() => {
    if (content.sourceTableId) {
      const found = tableBlocks.find((t) => t.id === content.sourceTableId);
      if (found) return found;
    }
    return tableBlocks[0] || null;
  }, [tableBlocks, content.sourceTableId]);

  const headers: string[] = useMemo(
    () => sourceTable?.content?.headers || [],
    [sourceTable]
  );
  const rows: string[][] = useMemo(
    () => sourceTable?.content?.rows || [],
    [sourceTable]
  );

  const xAxisColumn = content.xAxisColumn || headers[0] || "X-Axis";

  // Resolve primary + multi-series Y columns (backwards-compatible with single yAxisColumn)
  const yColumns: string[] = useMemo(() => {
    if (Array.isArray(content.yAxisColumns) && content.yAxisColumns.length > 0) {
      return content.yAxisColumns.slice(0, 4);
    }
    return [content.yAxisColumn || headers[1] || headers[0] || "Y-Axis"];
  }, [content.yAxisColumns, content.yAxisColumn, headers]);

  // Extract series points cleanly, supporting both continuous numeric X and categorical labels
  const { chartSeries, isCategoricalX, totalPoints } = useMemo(() => {
    if (!sourceTable || headers.length === 0 || rows.length === 0) {
      return { chartSeries: [] as ChartSeries[], isCategoricalX: false, totalPoints: 0 };
    }

    let colXIdx = headers.indexOf(xAxisColumn);
    if (colXIdx === -1) colXIdx = 0;

    const colErrIdx = yErrorColumn ? headers.indexOf(yErrorColumn) : -1;

    // Detect if any non-empty X cell contains categorical text
    let hasCategoricalLabel = false;
    for (const r of rows) {
      const rawX = (r[colXIdx] || "").trim();
      if (rawX && isNaN(parseScientificNumber(rawX))) {
        hasCategoricalLabel = true;
        break;
      }
    }

    let pointCount = 0;
    const builtSeries: ChartSeries[] = yColumns.map((colName, sIdx) => {
      let colYIdx = headers.indexOf(colName);
      if (colYIdx === -1) colYIdx = Math.min(sIdx + 1, headers.length - 1);

      const pts: DataPoint[] = [];
      rows.forEach((r, rowIdx) => {
        const rawX = (r[colXIdx] || "").trim();
        const rawY = (r[colYIdx] || "").trim();
        const numY = parseScientificNumber(rawY);
        if (isNaN(numY)) return;

        const errVal =
          colErrIdx !== -1 ? parseScientificNumber(r[colErrIdx] || "") : NaN;
        const yError = !isNaN(errVal) && errVal >= 0 ? errVal : undefined;

        if (hasCategoricalLabel) {
          if (!rawX) return;
          pts.push({
            x: rowIdx,
            y: numY,
            label: rawX,
            rawX,
            rawY,
            yError,
          });
        } else {
          const numX = parseScientificNumber(rawX);
          if (isNaN(numX)) return;
          pts.push({
            x: numX,
            y: numY,
            rawX,
            rawY,
            yError,
          });
        }
      });

      pointCount += pts.length;
      return {
        id: `${colName}-${sIdx}`,
        name: colName,
        points: pts,
      };
    });

    return {
      chartSeries: builtSeries,
      isCategoricalX: hasCategoricalLabel,
      totalPoints: pointCount,
    };
  }, [sourceTable, headers, rows, xAxisColumn, yColumns, yErrorColumn]);

  const update = (patch: Partial<GraphBlockProps["content"]>) => {
    updateBlock(id, { ...content, ...patch });
  };

  const handlePrimaryYChange = (colName: string) => {
    const rest = yColumns.slice(1).filter((c) => c !== colName);
    const next = [colName, ...rest];
    update({
      yAxisColumn: colName,
      yAxisColumns: next,
    });
  };

  const handleAddSeries = (colName: string) => {
    if (!colName || yColumns.includes(colName) || yColumns.length >= 4) return;
    const next = [...yColumns, colName];
    update({
      yAxisColumn: next[0],
      yAxisColumns: next,
    });
  };

  const handleRemoveSeries = (colName: string) => {
    if (yColumns.length <= 1) return;
    const next = yColumns.filter((c) => c !== colName);
    update({
      yAxisColumn: next[0],
      yAxisColumns: next,
    });
  };

  // Dropdown Options for Tables
  const tableOptions: DropdownOption[] = useMemo(() => {
    return tableBlocks.map((tbl, idx) => ({
      value: tbl.id,
      label: `Table #${idx + 1} (${tbl.content?.headers?.length || 0} cols × ${tbl.content?.rows?.length || 0} rows)`,
      icon: <TableIcon className="size-3.5 text-muted-foreground" />,
    }));
  }, [tableBlocks]);

  // Dropdown Options for Column Headers with KaTeX math rendering
  const columnOptions: DropdownOption[] = useMemo(() => {
    return headers.map((h, idx) => ({
      value: h,
      label: h || `Column ${idx + 1}`,
    }));
  }, [headers]);

  const extraSeriesOptions: DropdownOption[] = useMemo(() => {
    return headers
      .filter((h) => h && h !== xAxisColumn && !yColumns.includes(h))
      .map((h) => ({ value: h, label: h }));
  }, [headers, xAxisColumn, yColumns]);

  const errorColumnOptions: DropdownOption[] = useMemo(() => {
    return [
      { value: "", label: "None" },
      ...headers
        .filter((h) => h && h !== xAxisColumn && !yColumns.includes(h))
        .map((h) => ({ value: h, label: h })),
    ];
  }, [headers, xAxisColumn, yColumns]);

  const yHeaderLabel = yColumns.length === 1 ? yColumns[0] : yColumns.join(" / ");

  // --- PREVIEW & PRINT MODE (Paper-first, zero extra card chrome) ---
  if (previewMode) {
    return (
      <div className="w-full my-5">
        <CartesianChart
          series={chartSeries}
          title={title}
          caption={caption}
          xLabel={xAxisColumn}
          yLabel={yHeaderLabel}
          xUnit={xUnit}
          yUnit={yUnit}
          chartType={chartType}
          isCategoricalX={isCategoricalX}
          fitType={fitType}
          yScale={yScale}
          showGrid={showGrid}
          zeroOriginAxes={zeroOriginAxes}
          showDataLabels={showDataLabels}
          readOnly={true}
        />
      </div>
    );
  }

  const fitOptions: Array<{ value: ChartFitType; label: string }> = [
    { value: "none", label: "Off" },
    { value: "linear", label: "Linear" },
    { value: "quadratic", label: "Quad" },
    { value: "exponential", label: "Exp" },
  ];

  // --- EDIT MODE (Single flat container, aligned 4px grid, progressive disclosure) ---
  return (
    <div className="flex flex-col gap-3.5 w-full border border-border p-4 rounded-xl bg-card shadow-xs">
      {/* Unified Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border/60">
        <div className="flex items-center gap-2">
          <LineChart className="size-4 text-muted-foreground shrink-0" />
          <span className="text-xs font-semibold text-foreground">Figure plot</span>
          {sourceTable && (
            <span className="text-[11px] px-2 py-0.5 rounded-md bg-muted text-muted-foreground font-mono">
              Table #{tableBlocks.findIndex((t) => t.id === sourceTable.id) + 1}
            </span>
          )}
        </div>

        {/* Chart Type Segmented Control */}
        <div className="flex items-center gap-0.5 bg-muted/60 p-0.5 rounded-lg border border-border/60">
          <button
            type="button"
            onClick={() => update({ chartType: "scatter" })}
            className={`flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              chartType === "scatter"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
            title="Scatter plot"
          >
            <ScatterChart className="size-3.5" />
            <span>Scatter</span>
          </button>

          <button
            type="button"
            onClick={() => update({ chartType: "line" })}
            className={`flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              chartType === "line"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
            title="Line curve"
          >
            <LineChart className="size-3.5" />
            <span>Line</span>
          </button>

          <button
            type="button"
            onClick={() => update({ chartType: "bar" })}
            className={`flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              chartType === "bar"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
            title="Bar comparison (numeric or categorical)"
          >
            <BarChart2 className="size-3.5" />
            <span>Bar</span>
          </button>
        </div>
      </div>

      {/* Aligned Primary Parameter Strip (No nested inner card wrapper) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs items-end">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-medium text-muted-foreground">
            Source table
          </label>
          <GlassDropdown
            value={sourceTable?.id || ""}
            options={tableOptions}
            onChange={(val) => update({ sourceTableId: val })}
            placeholder={tableBlocks.length === 0 ? "No tables" : "Select table..."}
            renderMath={false}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-medium text-muted-foreground">
            X-axis
          </label>
          <GlassDropdown
            value={xAxisColumn}
            options={columnOptions}
            onChange={(val) => update({ xAxisColumn: val })}
            placeholder="Select X..."
            renderMath={true}
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <label className="text-[11px] font-medium text-muted-foreground">
              Y-axis {yColumns.length > 1 ? "(primary)" : ""}
            </label>
            {extraSeriesOptions.length > 0 && yColumns.length < 4 && (
              <div className="relative">
                <GlassDropdown
                  value=""
                  options={extraSeriesOptions}
                  onChange={handleAddSeries}
                  placeholder="+ Series"
                  size="sm"
                  renderMath={true}
                  buttonClassName="h-5 px-1.5 text-[10px] text-primary border-primary/25 bg-primary/5"
                />
              </div>
            )}
          </div>
          <GlassDropdown
            value={yColumns[0] || ""}
            options={columnOptions}
            onChange={handlePrimaryYChange}
            placeholder="Select Y..."
            renderMath={true}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-medium text-muted-foreground">
            Graph title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Figure title"
            className="w-full h-9 bg-background border border-border rounded-lg px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 font-medium"
          />
        </div>
      </div>

      {/* Active Additional Y-Series Chips */}
      {yColumns.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-muted-foreground font-medium mr-1">Series:</span>
          {yColumns.map((col, idx) => (
            <span
              key={`${col}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-muted/70 border border-border/70 text-foreground"
            >
              <InlineMathText text={col} />
              {idx > 0 && (
                <button
                  type="button"
                  onClick={() => handleRemoveSeries(col)}
                  aria-label={`Remove series ${col}`}
                  className="text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Aligned Compact Quick Controls + Advanced Disclosure */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Grid Toggle */}
          <button
            type="button"
            onClick={() => update({ showGrid: !showGrid })}
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
              showGrid
                ? "bg-primary/10 text-primary border-primary/25"
                : "bg-background text-muted-foreground border-border hover:text-foreground"
            }`}
          >
            Grid paper
          </button>

          {/* Curve Fit Selector (for continuous Scatter / Line) */}
          {chartType !== "bar" && !isCategoricalX && (
            <div className="inline-flex items-center gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/60">
              <span className="px-1.5 text-[11px] text-muted-foreground font-medium">
                Fit
              </span>
              {fitOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    update({
                      fitType: opt.value,
                      showTrendline: opt.value !== "none",
                    })
                  }
                  className={`h-6 px-2 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                    fitType === opt.value
                      ? "bg-background text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Scale Toggle */}
          <div className="inline-flex items-center gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/60">
            <button
              type="button"
              onClick={() => update({ yScale: "linear" })}
              className={`h-6 px-2 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                yScale === "linear"
                  ? "bg-background text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Linear
            </button>
            <button
              type="button"
              onClick={() => update({ yScale: "log10" })}
              className={`h-6 px-2 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                yScale === "log10"
                  ? "bg-background text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Log₁₀
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
            showAdvanced
              ? "bg-muted text-foreground border-border"
              : "bg-background text-muted-foreground border-border/70 hover:text-foreground"
          }`}
        >
          <SlidersHorizontal className="size-3" />
          <span>Options</span>
        </button>
      </div>

      {/* Progressive Advanced Options Row (Units, Error Bars, Origin Axes, Bar Labels) */}
      {showAdvanced && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2.5 border-t border-border/50 text-xs items-end">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground">
              X unit
            </label>
            <input
              type="text"
              value={xUnit}
              onChange={(e) => update({ xUnit: e.target.value })}
              placeholder="e.g. V, s, nm"
              className="w-full h-8 bg-background border border-border rounded-lg px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground">
              Y unit
            </label>
            <input
              type="text"
              value={yUnit}
              onChange={(e) => update({ yUnit: e.target.value })}
              placeholder="e.g. mA, %, mol/L"
              className="w-full h-8 bg-background border border-border rounded-lg px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground">
              Error bar (±σ col)
            </label>
            <GlassDropdown
              value={yErrorColumn}
              options={errorColumnOptions}
              onChange={(val) => update({ yErrorColumn: val })}
              placeholder="None"
              size="sm"
              renderMath={true}
              buttonClassName="h-8"
            />
          </div>

          <div className="flex items-center gap-2 h-8">
            <button
              type="button"
              onClick={() => update({ zeroOriginAxes: !zeroOriginAxes })}
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                zeroOriginAxes
                  ? "bg-primary/10 text-primary border-primary/25"
                  : "bg-background text-muted-foreground border-border"
              }`}
              title="Draw x=0 / y=0 origin lines when positive and negative values mix"
            >
              0-Origin axes
            </button>

            {chartType === "bar" && (
              <button
                type="button"
                onClick={() => update({ showDataLabels: !showDataLabels })}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                  showDataLabels
                    ? "bg-primary/10 text-primary border-primary/25"
                    : "bg-background text-muted-foreground border-border"
                }`}
              >
                Values
              </button>
            )}
          </div>
        </div>
      )}

      {/* Plot Canvas Stage (Clean top hairline separation, zero nested box border) */}
      <div className="pt-3 border-t border-border/50">
        {tableBlocks.length === 0 ? (
          <div className="p-8 border border-dashed border-border rounded-lg text-center flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <TableIcon className="size-7 opacity-40" />
            <p className="text-sm font-medium">No data table available to plot</p>
            <p className="text-xs">Add a Data Table block first with your experimental or comparative readings.</p>
          </div>
        ) : totalPoints === 0 ? (
          <div className="p-8 border border-dashed border-border rounded-lg text-center flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Settings2 className="size-7 opacity-40" />
            <p className="text-sm font-medium">No plottable rows in selected columns</p>
            <p className="text-xs">Enter numeric Y values (and numeric or text X labels) into your linked table.</p>
          </div>
        ) : (
          <CartesianChart
            series={chartSeries}
            title={title}
            caption={caption}
            xLabel={xAxisColumn}
            yLabel={yHeaderLabel}
            xUnit={xUnit}
            yUnit={yUnit}
            chartType={chartType}
            isCategoricalX={isCategoricalX}
            fitType={fitType}
            yScale={yScale}
            showGrid={showGrid}
            zeroOriginAxes={zeroOriginAxes}
            showDataLabels={showDataLabels}
          />
        )}
      </div>

      {/* Academic Figure Caption Input (matches ImageBlock convention) */}
      <div className="pt-2.5 border-t border-border/50 flex flex-col gap-1">
        <label className="text-[11px] font-medium text-muted-foreground">
          Figure caption
        </label>
        <input
          type="text"
          value={caption}
          onChange={(e) => update({ caption: e.target.value })}
          placeholder="e.g. Figure 1: Experimental vs. theoretical response across input voltage sweep..."
          className="w-full h-8 text-xs bg-muted/25 hover:bg-muted/40 focus:bg-background border border-border/70 px-3 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 placeholder:text-muted-foreground/50"
        />
      </div>
    </div>
  );
}
