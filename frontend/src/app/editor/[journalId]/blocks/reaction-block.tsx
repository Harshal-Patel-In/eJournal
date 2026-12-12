"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  FlaskConical,
  ArrowRight,
  Plus,
  Trash2,
  Search,
  Pencil,
  Check,
  Loader2,
} from "lucide-react";
import { useDocumentStore } from "../use-document-store";
import { renderChemicalEquation } from "@/lib/chemistry/mhchem-loader";
import { SmilesRenderer } from "@/lib/chemistry/smiles-renderer";
import {
  searchCurriculumCompounds,
  fetchPubChemSuggestions,
  resolveMolecule,
  type ResolveMoleculeOptions,
} from "@/lib/chemistry/iupac-resolver";
import type { CurriculumCompound } from "@/lib/chemistry/curriculum-compounds";

function createMoleculeId(prefix = "mol"): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.floor(Math.random() * 1000000).toString(36)}`;
}

export type ReactionBlockMode = "equation" | "single_molecule" | "reaction_scheme";

export interface MoleculeItem {
  id: string;
  name: string;
  iupacName: string;
  smiles: string;
  formula?: string;
  molecularWeight?: number;
}

export interface ReactionBlockContent {
  mode?: ReactionBlockMode;
  equationText?: string;
  molecule?: MoleculeItem;
  reactants?: MoleculeItem[];
  reagents?: string;
  catalysts?: string;
  products?: MoleculeItem[];
  caption?: string;
}

interface ReactionBlockProps {
  id: string;
  content: ReactionBlockContent;
  previewMode: boolean;
  forceLightTheme?: boolean;
}

export default function ReactionBlock({
  id,
  content,
  previewMode,
  forceLightTheme = false,
}: ReactionBlockProps) {
  const { updateBlock } = useDocumentStore();

  const mode = content?.mode ?? "equation";
  const equationText = content?.equationText ?? "2H2 + O2 -> 2H2O";
  const molecule = content?.molecule ?? {
    id: "mol_default",
    name: "Aspirin",
    iupacName: "2-acetoxybenzoic acid",
    smiles: "CC(=O)Oc1ccccc1C(=O)O",
    formula: "C9H8O4",
    molecularWeight: 180.16,
  };
  const reactants = content?.reactants ?? [
    {
      id: "r_1",
      name: "Salicylic Acid",
      iupacName: "2-hydroxybenzoic acid",
      smiles: "Oc1ccccc1C(=O)O",
      formula: "C7H6O3",
      molecularWeight: 138.12,
    },
    {
      id: "r_2",
      name: "Acetic Anhydride",
      iupacName: "acetyl acetate",
      smiles: "CC(=O)OC(=O)C",
      formula: "C4H6O3",
      molecularWeight: 102.09,
    },
  ];
  const reagents = content?.reagents ?? "H2SO4, 85°C";
  const catalysts = content?.catalysts ?? "15 mins";
  const products = content?.products ?? [
    {
      id: "p_1",
      name: "Aspirin",
      iupacName: "2-acetoxybenzoic acid",
      smiles: "CC(=O)Oc1ccccc1C(=O)O",
      formula: "C9H8O4",
      molecularWeight: 180.16,
    },
    {
      id: "p_2",
      name: "Acetic Acid",
      iupacName: "ethanoic acid",
      smiles: "CC(=O)O",
      formula: "C2H4O2",
      molecularWeight: 60.05,
    },
  ];
  const caption = content?.caption ?? "";

  // Edit UI States
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [resolvingLabel, setResolvingLabel] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [onlineSuggestions, setOnlineSuggestions] = useState<string[]>([]);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  // Close search dropdown on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setShowSearchDropdown(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowSearchDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Search curriculum compounds with relevance scoring
  const searchResults = useMemo(() => {
    return searchCurriculumCompounds(searchQuery, 6);
  }, [searchQuery]);

  // Debounced PubChem Autocomplete fallback when offline matches are scarce (< 6)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!showSearchDropdown || trimmed.length < 2 || searchResults.length >= 6) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearchingOnline(true);
      try {
        const needed = Math.max(4, 6 - searchResults.length);
        const terms = await fetchPubChemSuggestions(trimmed, needed + 3, controller.signal);
        if (controller.signal.aborted) return;

        // Deduplicate against offline results
        const offlineNames = new Set(
          searchResults.flatMap((c) => [
            c.name.toLowerCase(),
            c.iupacName.toLowerCase(),
            ...(c.synonyms ?? []).map((s) => s.toLowerCase()),
          ])
        );
        const filtered = terms
          .filter((term) => !offlineNames.has(term.toLowerCase()))
          .slice(0, needed);

        setOnlineSuggestions(filtered);
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingOnline(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, showSearchDropdown, searchResults]);

  const handleUpdate = (patch: Partial<ReactionBlockContent>) => {
    updateBlock(id, {
      ...content,
      ...patch,
    });
  };

  const handleSelectCompound = (
    compound: CurriculumCompound,
    slot: "single" | "reactant" | "product"
  ) => {
    const newMol: MoleculeItem = {
      id: createMoleculeId(slot === "product" ? "prod" : "mol"),
      name: compound.name,
      iupacName: compound.iupacName,
      smiles: compound.smiles,
      formula: compound.formula,
      molecularWeight: compound.molecularWeight,
    };

    if (slot === "single") {
      handleUpdate({ molecule: newMol });
    } else if (slot === "reactant") {
      handleUpdate({ reactants: [...reactants, newMol] });
    } else if (slot === "product") {
      handleUpdate({ products: [...products, newMol] });
    }

    setSearchQuery("");
    setOnlineSuggestions([]);
    setResolveError(null);
    setShowSearchDropdown(false);
  };

  const handleResolveAndApply = async (
    rawInput: string,
    slot: "single" | "reactant" | "product",
    options?: ResolveMoleculeOptions
  ) => {
    if (!rawInput.trim()) return;
    setIsResolving(true);
    setResolvingLabel(rawInput.trim());
    setResolveError(null);
    try {
      const resolved = await resolveMolecule(rawInput.trim(), options);
      if (resolved) {
        const newMol: MoleculeItem = {
          id: createMoleculeId(slot === "product" ? "prod" : "mol"),
          name: resolved.name,
          iupacName: resolved.iupacName,
          smiles: resolved.smiles,
          formula: resolved.formula,
          molecularWeight: resolved.molecularWeight,
        };

        if (slot === "single") {
          handleUpdate({ molecule: newMol });
        } else if (slot === "reactant") {
          handleUpdate({ reactants: [...reactants, newMol] });
        } else if (slot === "product") {
          handleUpdate({ products: [...products, newMol] });
        }
        setSearchQuery("");
        setOnlineSuggestions([]);
        setShowSearchDropdown(false);
      } else {
        setResolveError(
          `Could not resolve "${rawInput.trim()}". Try a full compound name, select a suggestion, or enter a SMILES string (e.g. c1ccccc1).`
        );
      }
    } finally {
      setIsResolving(false);
      setResolvingLabel(null);
    }
  };

  // Render KaTeX mhchem HTML
  const renderedEquationHtml = useMemo(() => {
    return renderChemicalEquation(equationText, true);
  }, [equationText]);

  // ==========================================
  // READ-ONLY / PREVIEW & PRINT VIEW
  // ==========================================
  if (previewMode) {
    return (
      <div className="reaction-block w-full my-4 p-4 rounded-xl print:p-0 print:border-none select-text break-inside-avoid page-break-inside-avoid">
        {mode === "equation" ? (
          <div className="reaction-equation-container flex flex-col items-center justify-center py-2 text-foreground font-serif overflow-x-auto print:overflow-visible">
            <div
              className="text-base sm:text-lg print:text-sm text-center leading-relaxed"
              dangerouslySetInnerHTML={{ __html: renderedEquationHtml }}
            />
          </div>
        ) : mode === "single_molecule" ? (
          <div className="flex flex-col items-center justify-center py-2">
            <div className="p-3 rounded-xl bg-card border border-border/70 print:border print:border-zinc-300 print:bg-white shadow-2xs w-full max-w-[280px] flex items-center justify-center">
              <SmilesRenderer
                smiles={molecule.smiles}
                width={250}
                height={180}
                theme={forceLightTheme ? "light" : undefined}
              />
            </div>
            <div className="mt-2.5 text-center">
              <span className="font-serif font-bold text-sm text-foreground block">
                {molecule.name}
              </span>
              <span className="text-xs text-muted-foreground font-mono">
                IUPAC: {molecule.iupacName}
              </span>
              {molecule.formula && (
                <div className="flex items-center justify-center gap-2 mt-1 text-[11px] font-mono text-muted-foreground">
                  <span className="px-2 py-0.5 rounded bg-muted/60 border border-border/50">
                    {molecule.formula}
                  </span>
                  {molecule.molecularWeight ? (
                    <span className="px-2 py-0.5 rounded bg-muted/60 border border-border/50">
                      {molecule.molecularWeight} g/mol
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Multi-Molecule Reaction Scheme Mode */
          <div className="reaction-scheme-container w-full flex flex-col items-center justify-center py-2">
            <div className="w-full flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 print:gap-2 py-2">
              {/* Reactants Group */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                {reactants.map((r, idx) => (
                  <div key={r.id} className="flex items-center gap-2">
                    {idx > 0 && (
                      <span className="text-base font-bold text-muted-foreground font-serif select-none">
                        +
                      </span>
                    )}
                    <div className="flex flex-col items-center p-2 rounded-xl border border-border/70 print:border-zinc-300 bg-card print:bg-white shadow-2xs w-[134px] print:w-[124px]">
                      <SmilesRenderer
                        smiles={r.smiles}
                        width={118}
                        height={88}
                        theme={forceLightTheme ? "light" : undefined}
                      />
                      <span className="text-[11px] font-serif font-bold text-foreground text-center mt-1 truncate max-w-full">
                        {r.name}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-mono text-center truncate max-w-full">
                        {r.formula || r.iupacName}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Arrow + Products Group (binds arrow to first product so arrow never points into empty row space) */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <div className="flex flex-col items-center justify-center px-1.5 select-none min-w-[64px]">
                  {reagents && (
                    <span
                      className={`text-[10px] font-semibold text-center font-mono mb-0.5 leading-tight max-w-[110px] truncate ${
                        forceLightTheme
                          ? "text-indigo-700"
                          : "text-primary/90 print:text-indigo-800"
                      }`}
                    >
                      {reagents}
                    </span>
                  )}
                  <div className="w-full flex items-center justify-center text-muted-foreground">
                    <div className="h-0.5 w-8 sm:w-11 bg-muted-foreground/60" />
                    <ArrowRight className="size-3.5 -ml-1 text-muted-foreground/80 shrink-0" />
                  </div>
                  {catalysts && (
                    <span className="text-[10px] font-medium text-muted-foreground text-center font-mono mt-0.5 leading-tight max-w-[110px] truncate">
                      {catalysts}
                    </span>
                  )}
                </div>

                {products.map((p, idx) => (
                  <div key={p.id} className="flex items-center gap-2">
                    {idx > 0 && (
                      <span className="text-base font-bold text-muted-foreground font-serif select-none">
                        +
                      </span>
                    )}
                    <div className="flex flex-col items-center p-2 rounded-xl border border-border/70 print:border-zinc-300 bg-card print:bg-white shadow-2xs w-[134px] print:w-[124px]">
                      <SmilesRenderer
                        smiles={p.smiles}
                        width={118}
                        height={88}
                        theme={forceLightTheme ? "light" : undefined}
                      />
                      <span className="text-[11px] font-serif font-bold text-foreground text-center mt-1 truncate max-w-full">
                        {p.name}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-mono text-center truncate max-w-full">
                        {p.formula || p.iupacName}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Caption */}
        {caption && (
          <p className="text-xs text-center text-muted-foreground font-serif italic mt-2.5">
            {caption}
          </p>
        )}
      </div>
    );
  }

  // Helper to render an editable molecule card inside Reaction Scheme mode
  const renderEditableSchemeCard = (
    item: MoleculeItem,
    list: MoleculeItem[],
    field: "reactants" | "products"
  ) => {
    const isEditing = editingCardId === item.id;
    return (
      <div className="relative group/molcard flex flex-col items-center p-2 rounded-xl border border-border bg-card shadow-xs w-[136px]">
        {/* Card Actions (Edit SMILES & Remove) */}
        <div className="absolute top-1 right-1 z-10 flex items-center gap-0.5 opacity-80 sm:opacity-0 group-hover/molcard:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() => setEditingCardId(isEditing ? null : item.id)}
            title={isEditing ? "Done editing" : "Edit SMILES / IUPAC"}
            className="p-1 rounded bg-muted/90 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            {isEditing ? <Check className="size-3 text-emerald-600" /> : <Pencil className="size-3" />}
          </button>
          <button
            type="button"
            onClick={() =>
              handleUpdate({
                [field]: list.filter((entry) => entry.id !== item.id),
              })
            }
            title="Remove compound"
            className="p-1 rounded bg-rose-500/10 text-rose-600 hover:bg-rose-500 hover:text-white transition-colors cursor-pointer"
          >
            <Trash2 className="size-3" />
          </button>
        </div>

        <SmilesRenderer smiles={item.smiles} width={118} height={86} />

        <input
          type="text"
          value={item.name}
          onChange={(e) => {
            const updated = list.map((entry) =>
              entry.id === item.id ? { ...entry, name: e.target.value } : entry
            );
            handleUpdate({ [field]: updated });
          }}
          aria-label="Compound name"
          className="text-[11px] font-serif font-bold text-center bg-transparent border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-1 w-full truncate mt-1"
        />

        {isEditing ? (
          <div className="w-full flex flex-col gap-1 mt-1.5 pt-1.5 border-t border-border/50 text-[10px]">
            <input
              type="text"
              value={item.smiles}
              onChange={(e) => {
                const updated = list.map((entry) =>
                  entry.id === item.id ? { ...entry, smiles: e.target.value } : entry
                );
                handleUpdate({ [field]: updated });
              }}
              placeholder="SMILES"
              aria-label="SMILES string"
              className="px-1.5 py-0.5 rounded bg-background border border-border font-mono w-full"
            />
            <input
              type="text"
              value={item.formula || ""}
              onChange={(e) => {
                const updated = list.map((entry) =>
                  entry.id === item.id ? { ...entry, formula: e.target.value } : entry
                );
                handleUpdate({ [field]: updated });
              }}
              placeholder="Formula"
              aria-label="Molecular formula"
              className="px-1.5 py-0.5 rounded bg-background border border-border font-mono w-full"
            />
          </div>
        ) : (
          <span className="text-[10px] text-muted-foreground font-mono truncate max-w-full">
            {item.formula || item.iupacName}
          </span>
        )}
      </div>
    );
  };

  // ==========================================
  // INTERACTIVE EDIT MODE
  // ==========================================
  return (
    <div className="flex flex-col gap-3.5 w-full border border-border p-4 rounded-xl bg-card shadow-sm transition-all focus-within:ring-1 focus-within:ring-primary/40 my-2 select-text">
      {/* Block Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5 select-none">
        <div className="flex items-center gap-2">
          <div className="p-1 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <FlaskConical className="size-4" />
          </div>
          <span className="text-xs font-bold text-foreground tracking-tight uppercase">
            Chemical Reaction & Molecule
          </span>
        </div>

        {/* Mode Segmented Tab Switcher */}
        <div className="flex items-center p-0.5 rounded-lg bg-muted/60 border border-border/50 text-xs">
          <button
            type="button"
            onClick={() => handleUpdate({ mode: "equation" })}
            className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
              mode === "equation"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Equation
          </button>
          <button
            type="button"
            onClick={() => handleUpdate({ mode: "single_molecule" })}
            className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
              mode === "single_molecule"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Molecule
          </button>
          <button
            type="button"
            onClick={() => handleUpdate({ mode: "reaction_scheme" })}
            className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
              mode === "reaction_scheme"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Reaction Scheme
          </button>
        </div>
      </div>

      {/* Mode 1: Inorganic / Chemical Equation Input */}
      {mode === "equation" && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
              <span>Reaction Equation (LaTeX mhchem format)</span>
              <span className="text-[10px] text-muted-foreground/70 font-normal">
                e.g. 2H2 + O2 -&gt; 2H2O, CaCO3 -&gt;[\Delta] CaO + CO2 ^
              </span>
            </label>
            <input
              type="text"
              value={equationText}
              onChange={(e) => handleUpdate({ equationText: e.target.value })}
              placeholder="e.g. 2H2 + O2 -> 2H2O"
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Quick-Insert Chemistry Keyboard Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs select-none">
            <span className="text-[11px] text-muted-foreground mr-1">Insert:</span>
            {[
              { label: "->", val: " -> " },
              { label: "<=>", val: " <=> " },
              { label: "Delta (Heat)", val: " ->[\\Delta] " },
              { label: "Gas (↑)", val: " ^ " },
              { label: "Ppt (↓)", val: " v " },
              { label: "(aq)", val: "(aq)" },
              { label: "(s)", val: "(s)" },
              { label: "(l)", val: "(l)" },
              { label: "(g)", val: "(g)" },
            ].map((shortcut) => (
              <button
                key={shortcut.label}
                type="button"
                onClick={() =>
                  handleUpdate({
                    equationText: equationText + shortcut.val,
                  })
                }
                className="px-2 py-0.5 rounded bg-muted hover:bg-muted/80 text-foreground border border-border/60 text-[11px] font-mono transition-colors cursor-pointer"
              >
                {shortcut.label}
              </button>
            ))}
          </div>

          {/* Live Preview */}
          <div className="p-4 rounded-xl bg-muted/20 border border-border/50 flex flex-col items-center justify-center min-h-[64px]">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider self-start mb-1 select-none">
              Live Equation Preview
            </span>
            <div
              className="text-base sm:text-lg text-foreground font-serif leading-relaxed"
              dangerouslySetInnerHTML={{ __html: renderedEquationHtml }}
            />
          </div>
        </div>
      )}

      {/* Mode 2: Single 2D Organic Molecule Input */}
      {mode === "single_molecule" && (
        <div className="flex flex-col gap-3">
          {/* IUPAC Search Bar with Autocomplete */}
          <div ref={searchContainerRef} className="relative flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
              <span>Search IUPAC Name, Common Name, or enter SMILES</span>
              <span className="text-[10px] text-muted-foreground/70">
                Offline Curriculum DB + PubChem Resolver
              </span>
            </label>
            <div className="relative flex items-center">
              <Search className="absolute left-3 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setShowSearchDropdown(true)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  setResolveError(null);
                  setShowSearchDropdown(true);
                  if (val.trim().length < 2) {
                    setOnlineSuggestions([]);
                    setIsSearchingOnline(false);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && searchQuery.trim()) {
                    e.preventDefault();
                    handleResolveAndApply(searchQuery, "single");
                  }
                }}
                placeholder="Type 'Benzene', '18-Crown-6', 'H2SO4', 'Fe', or SMILES..."
                className="w-full pl-9 pr-28 py-2 rounded-lg bg-background border border-border text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
              {searchQuery.trim() && (
                <button
                  type="button"
                  disabled={isResolving}
                  onClick={() => handleResolveAndApply(searchQuery, "single")}
                  className="absolute right-2 px-2.5 py-1 rounded bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-60"
                >
                  {isResolving && <Loader2 className="size-3 animate-spin" />}
                  <span>Resolve</span>
                </button>
              )}
            </div>

            {resolveError && (
              <p className="text-[11px] text-rose-500 font-medium">{resolveError}</p>
            )}

            {/* Dropdown Results (Offline Curriculum + Debounced PubChem Autocomplete) */}
            {showSearchDropdown &&
              (searchResults.length > 0 ||
                onlineSuggestions.length > 0 ||
                isSearchingOnline) && (
              <div className="absolute top-full mt-1 left-0 right-0 z-30 rounded-xl bg-popover border border-border shadow-xl overflow-hidden divide-y divide-border/60 max-h-72 overflow-y-auto">
                {searchResults.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => handleSelectCompound(item, "single")}
                    className="w-full px-3.5 py-2 text-left hover:bg-muted/60 flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer"
                  >
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-foreground truncate">{item.name}</span>
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                          Offline
                        </span>
                      </div>
                      <span className="text-[11px] text-muted-foreground font-mono truncate">
                        {item.iupacName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[10px] text-muted-foreground">
                      <span className="px-1.5 py-0.5 rounded bg-muted">
                        {item.formula}
                      </span>
                      <span>{item.molecularWeight} g/mol</span>
                    </div>
                  </button>
                ))}

                {onlineSuggestions.map((term) => {
                  const isBusy = isResolving && resolvingLabel === term;
                  return (
                    <button
                      key={`pubchem-${term}`}
                      type="button"
                      disabled={isResolving}
                      onClick={() =>
                        handleResolveAndApply(term, "single", {
                          preferNameLookup: true,
                        })
                      }
                      className="w-full px-3.5 py-2 text-left hover:bg-muted/60 flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-foreground truncate">{term}</span>
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-500/20 shrink-0">
                          PubChem
                        </span>
                      </div>
                      <div className="shrink-0 text-[10px] text-muted-foreground flex items-center gap-1">
                        {isBusy ? (
                          <>
                            <Loader2 className="size-3 animate-spin text-primary" />
                            <span>Loading...</span>
                          </>
                        ) : (
                          <span>Click to load structure</span>
                        )}
                      </div>
                    </button>
                  );
                })}

                {isSearchingOnline && (
                  <div className="px-3.5 py-2 text-[11px] text-muted-foreground flex items-center gap-2 bg-muted/20">
                    <Loader2 className="size-3 animate-spin text-primary" />
                    <span>Searching PubChem compound suggestions...</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2D Molecular Canvas Preview & Metadata Card */}
          <div className="p-4 rounded-xl bg-muted/20 border border-border/50 flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="w-full md:w-[270px] shrink-0 flex items-center justify-center p-3 rounded-lg bg-card border border-border/60">
              <SmilesRenderer
                smiles={molecule.smiles}
                width={240}
                height={180}
              />
            </div>

            <div className="flex-1 flex flex-col gap-2 w-full text-xs">
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-bold text-muted-foreground uppercase">
                  Common Name
                </span>
                <input
                  type="text"
                  value={molecule.name}
                  onChange={(e) =>
                    handleUpdate({
                      molecule: { ...molecule, name: e.target.value },
                    })
                  }
                  className="px-2 py-1 rounded bg-background border border-border font-serif font-bold text-sm"
                />
              </div>

              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-bold text-muted-foreground uppercase">
                  IUPAC Name
                </span>
                <input
                  type="text"
                  value={molecule.iupacName}
                  onChange={(e) =>
                    handleUpdate({
                      molecule: { ...molecule, iupacName: e.target.value },
                    })
                  }
                  className="px-2 py-1 rounded bg-background border border-border font-mono text-xs"
                />
              </div>

              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-bold text-muted-foreground uppercase">
                  SMILES String
                </span>
                <input
                  type="text"
                  value={molecule.smiles}
                  onChange={(e) =>
                    handleUpdate({
                      molecule: { ...molecule, smiles: e.target.value },
                    })
                  }
                  className="px-2 py-1 rounded bg-background border border-border font-mono text-[11px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 mt-1">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase">
                    Formula
                  </span>
                  <input
                    type="text"
                    value={molecule.formula || ""}
                    onChange={(e) =>
                      handleUpdate({
                        molecule: { ...molecule, formula: e.target.value },
                      })
                    }
                    placeholder="e.g. C9H8O4"
                    className="px-2 py-1 rounded bg-background border border-border font-mono text-xs"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase">
                    MW (g/mol)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={molecule.molecularWeight || ""}
                    onChange={(e) =>
                      handleUpdate({
                        molecule: {
                          ...molecule,
                          molecularWeight: parseFloat(e.target.value) || 0,
                        },
                      })
                    }
                    placeholder="e.g. 180.16"
                    className="px-2 py-1 rounded bg-background border border-border font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mode 3: Organic Reaction Scheme Mode Input */}
      {mode === "reaction_scheme" && (
        <div className="flex flex-col gap-3.5">
          {/* Reaction Conditions Toolbar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-muted/30 border border-border/50 text-xs">
            <div className="flex flex-col gap-1">
              <label className="font-semibold text-muted-foreground">
                Reagents / Catalyst (Above arrow)
              </label>
              <input
                type="text"
                value={reagents}
                onChange={(e) => handleUpdate({ reagents: e.target.value })}
                placeholder="e.g. H2SO4, 85°C"
                className="px-2.5 py-1.5 rounded bg-background border border-border font-mono text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-semibold text-muted-foreground">
                Conditions / Time (Below arrow)
              </label>
              <input
                type="text"
                value={catalysts}
                onChange={(e) => handleUpdate({ catalysts: e.target.value })}
                placeholder="e.g. 15 mins / Reflux"
                className="px-2.5 py-1.5 rounded bg-background border border-border font-mono text-xs"
              />
            </div>
          </div>

          {/* Quick Molecule Add Toolbar */}
          <div ref={searchContainerRef} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setShowSearchDropdown(true)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    setResolveError(null);
                    setShowSearchDropdown(true);
                    if (val.trim().length < 2) {
                      setOnlineSuggestions([]);
                      setIsSearchingOnline(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && searchQuery.trim()) {
                      e.preventDefault();
                      handleResolveAndApply(searchQuery, "reactant");
                    }
                  }}
                  placeholder="Search compound or enter IUPAC / SMILES..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-background border border-border text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                />

                {showSearchDropdown &&
                  (searchResults.length > 0 ||
                    onlineSuggestions.length > 0 ||
                    isSearchingOnline ||
                    searchQuery.trim().length > 0) && (
                    <div className="absolute top-full mt-1 left-0 right-0 z-30 rounded-xl bg-popover border border-border shadow-xl overflow-hidden divide-y divide-border/60 max-h-80 overflow-y-auto">
                      {searchResults.map((item) => (
                        <div
                          key={item.name}
                          className="px-3 py-2 hover:bg-muted/60 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-foreground truncate">
                                {item.name}
                              </span>
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                                Offline
                              </span>
                            </div>
                            <span className="text-[10px] text-muted-foreground font-mono truncate">
                              {item.iupacName}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSelectCompound(item, "reactant")}
                              className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold hover:bg-indigo-500/20 text-[11px] cursor-pointer"
                            >
                              + Reactant
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectCompound(item, "product")}
                              className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold hover:bg-emerald-500/20 text-[11px] cursor-pointer"
                            >
                              + Product
                            </button>
                          </div>
                        </div>
                      ))}

                      {onlineSuggestions.map((term) => {
                        const isBusy = isResolving && resolvingLabel === term;
                        return (
                          <div
                            key={`pubchem-scheme-${term}`}
                            className="px-3 py-2 hover:bg-muted/60 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-foreground truncate">
                                {term}
                              </span>
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-500/20 shrink-0">
                                PubChem
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isResolving}
                                onClick={() =>
                                  handleResolveAndApply(term, "reactant", {
                                    preferNameLookup: true,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold hover:bg-indigo-500/20 text-[11px] cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? "..." : "+ Reactant"}
                              </button>
                              <button
                                type="button"
                                disabled={isResolving}
                                onClick={() =>
                                  handleResolveAndApply(term, "product", {
                                    preferNameLookup: true,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold hover:bg-emerald-500/20 text-[11px] cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? "..." : "+ Product"}
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {isSearchingOnline && (
                        <div className="px-3 py-2 text-[11px] text-muted-foreground flex items-center gap-2 bg-muted/20">
                          <Loader2 className="size-3 animate-spin text-primary" />
                          <span>Searching PubChem compound suggestions...</span>
                        </div>
                      )}

                      {searchQuery.trim() && (
                        <div className="px-3 py-2 bg-muted/30 flex items-center justify-between gap-2 text-xs">
                          <span className="text-[11px] text-muted-foreground truncate">
                            Resolve exact &ldquo;{searchQuery.trim()}&rdquo; (SMILES / PubChem)
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isResolving}
                              onClick={() =>
                                handleResolveAndApply(searchQuery, "reactant")
                              }
                              className="px-2 py-0.5 rounded bg-indigo-600 text-white font-semibold hover:bg-indigo-700 text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              {isResolving && resolvingLabel === searchQuery.trim() ? "..." : "+ Reactant"}
                            </button>
                            <button
                              type="button"
                              disabled={isResolving}
                              onClick={() =>
                                handleResolveAndApply(searchQuery, "product")
                              }
                              className="px-2 py-0.5 rounded bg-emerald-600 text-white font-semibold hover:bg-emerald-700 text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              {isResolving && resolvingLabel === searchQuery.trim() ? "..." : "+ Product"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
              </div>

              {/* Quick Add Custom Empty */}
              <button
                type="button"
                onClick={() => {
                  const newMol: MoleculeItem = {
                    id: createMoleculeId("react"),
                    name: "Benzene",
                    iupacName: "benzene",
                    smiles: "c1ccccc1",
                    formula: "C6H6",
                    molecularWeight: 78.11,
                  };
                  handleUpdate({ reactants: [...reactants, newMol] });
                  setEditingCardId(newMol.id);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-semibold text-xs flex items-center gap-1 cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Add Reactant</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const newMol: MoleculeItem = {
                    id: createMoleculeId("prod"),
                    name: "Benzene",
                    iupacName: "benzene",
                    smiles: "c1ccccc1",
                    formula: "C6H6",
                    molecularWeight: 78.11,
                  };
                  handleUpdate({ products: [...products, newMol] });
                  setEditingCardId(newMol.id);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-semibold text-xs flex items-center gap-1 cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Add Product</span>
              </button>
            </div>

            {resolveError && (
              <p className="text-[11px] text-rose-500 font-medium">{resolveError}</p>
            )}
          </div>

          {/* Interactive Scheme Preview with Cohesive Reactants -> Products Grouping */}
          <div className="p-3.5 rounded-xl bg-muted/20 border border-border/50 flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
            {/* Reactants Group */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {reactants.map((r, idx) => (
                <div key={r.id} className="flex items-center gap-2">
                  {idx > 0 && (
                    <span className="text-base font-bold text-muted-foreground select-none">
                      +
                    </span>
                  )}
                  {renderEditableSchemeCard(r, reactants, "reactants")}
                </div>
              ))}
            </div>

            {/* Arrow + Products Group */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="flex flex-col items-center justify-center px-1 min-w-[60px]">
                <span className="text-[10px] font-mono text-primary truncate max-w-[100px]">
                  {reagents}
                </span>
                <div className="flex items-center text-muted-foreground">
                  <div className="h-0.5 w-8 bg-muted-foreground/60" />
                  <ArrowRight className="size-3.5 -ml-1 text-muted-foreground/80" />
                </div>
                <span className="text-[10px] font-mono text-muted-foreground truncate max-w-[100px]">
                  {catalysts}
                </span>
              </div>

              {products.map((p, idx) => (
                <div key={p.id} className="flex items-center gap-2">
                  {idx > 0 && (
                    <span className="text-base font-bold text-muted-foreground select-none">
                      +
                    </span>
                  )}
                  {renderEditableSchemeCard(p, products, "products")}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Caption Field */}
      <div className="flex items-center gap-2 pt-1 border-t border-border/40">
        <label className="text-[11px] font-medium text-muted-foreground shrink-0">
          Figure Caption:
        </label>
        <input
          type="text"
          value={caption}
          onChange={(e) => handleUpdate({ caption: e.target.value })}
          placeholder="e.g. Figure 3.1: Synthesis of Aspirin via Esterification"
          className="w-full px-2.5 py-1 rounded bg-background border border-border text-xs italic font-serif"
        />
      </div>
    </div>
  );
}
