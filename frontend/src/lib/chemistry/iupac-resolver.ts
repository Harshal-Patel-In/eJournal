import SmilesDrawer from "smiles-drawer";
import { CURRICULUM_COMPOUNDS, type CurriculumCompound } from "./curriculum-compounds";
import {
  findPeriodicElement,
  normalizeBareElementSymbolToSmiles,
  searchPeriodicElements,
} from "./periodic-elements";

export interface ResolvedMolecule {
  name: string;
  iupacName: string;
  smiles: string;
  formula: string;
  molecularWeight: number;
  source: "curriculum" | "pubchem" | "custom_smiles";
}

export interface ResolveMoleculeOptions {
  /** Skip raw-SMILES guessing (e.g., when resolving a named PubChem autocomplete suggestion) */
  preferNameLookup?: boolean;
}

// In-memory + session caches so repeated searches or backspaces behave at offline speed
const autocompleteCache = new Map<string, string[]>();
const resolvedMoleculeCache = new Map<string, ResolvedMolecule>();

const SESSION_CACHE_PREFIX = "ejournal_chem_v2:";

// Short 2-3 character strings that happen to pass SMILES grammar (e.g., CO = methanol SMILES, NO = NH2OH)
// but should be treated as chemical formulas/names rather than raw SMILES unless PubChem fails.
const AMBIGUOUS_FORMULA_TOKENS = new Set([
  "CO",
  "NO",
  "SO",
  "CN",
  "CS",
  "HF",
  "HI",
  "BN",
  "IN",
  "OS",
]);

function readSessionCache<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeSessionCache(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${SESSION_CACHE_PREFIX}${key}`,
      JSON.stringify(value)
    );
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

/**
 * Strips optional CXSMILES extensions (` |...|`) so SmilesDrawer receives pure SMILES.
 */
export function stripCxSmilesExtension(raw: string): string {
  const trimmed = raw.trim();
  const cxIndex = trimmed.indexOf(" |");
  return cxIndex > 0 ? trimmed.slice(0, cxIndex).trim() : trimmed;
}

/**
 * Normalizes raw user/PubChem SMILES input:
 * - Strips optional CXSMILES suffix
 * - Brackets bare non-organic element symbols (e.g. "Fe" -> "[Fe]") so SmilesDrawer accepts them
 */
export function normalizeSmilesInput(raw: string): string {
  const cleaned = stripCxSmilesExtension(raw);
  return normalizeBareElementSymbolToSmiles(cleaned) ?? cleaned;
}

/**
 * Validates SMILES syntax synchronously using the bundled SmilesDrawer parser.
 */
export function isValidSmilesSyntax(candidate: string): boolean {
  const cleaned = stripCxSmilesExtension(candidate);
  if (!cleaned || /\s/.test(cleaned)) return false;

  let valid = false;
  try {
    SmilesDrawer.parse(
      cleaned,
      () => {
        valid = true;
      },
      () => {
        valid = false;
      }
    );
  } catch {
    valid = false;
  }
  return valid;
}

function looksLikeChemicalFormula(query: string): boolean {
  const cleaned = query.trim();
  if (!cleaned || /\s/.test(cleaned)) return false;
  if (AMBIGUOUS_FORMULA_TOKENS.has(cleaned.toUpperCase())) return true;
  if (isValidSmilesSyntax(cleaned)) return false;
  return /^(?:[A-Z][a-z]?\d*|\((?:[A-Z][a-z]?\d*)+\)\d*)+$/.test(cleaned);
}

function hasUnambiguousSmilesSyntax(cleaned: string): boolean {
  if (!cleaned || /\s/.test(cleaned)) return false;
  if (AMBIGUOUS_FORMULA_TOKENS.has(cleaned.toUpperCase())) return false;

  // Hyphenated/comma names without explicit SMILES brackets/bonds (e.g., "18-Crown-6", "2,4-D")
  if (/[-,]/.test(cleaned) && !/[=\(\)\[\]#]/.test(cleaned)) {
    return false;
  }

  // Must resemble valid SMILES characters and contain explicit SMILES structural syntax
  if (!/^[A-Za-z0-9@+\-\[\]\(\)=#$:/\\%.]+$/.test(cleaned)) {
    return false;
  }

  const hasStructuralSmilesToken =
    /[=\(\)\[\]#/\\@%]/.test(cleaned) ||
    /(?:^|[^A-Za-z])[cnops]\d/.test(cleaned) ||
    /([BCNOPSFI])(\d)[A-Za-z0-9]{2,}\2/.test(cleaned);

  if (!hasStructuralSmilesToken) {
    return false;
  }

  // Parenthesized ionic formulas like Ca(OH)2 or Pb(NO3)2 are not SMILES
  if (looksLikeChemicalFormula(cleaned)) {
    return false;
  }

  return isValidSmilesSyntax(cleaned);
}

function scoreCompound(c: CurriculumCompound, q: string): number {
  const name = c.name.toLowerCase();
  const iupac = c.iupacName.toLowerCase();
  const smiles = c.smiles.toLowerCase();
  const formula = c.formula.toLowerCase();
  const syns = (c.synonyms ?? []).map((s) => s.toLowerCase());

  if (name === q || iupac === q || smiles === q || syns.includes(q)) return 100;
  if (formula === q) return 92;
  if (name.startsWith(q)) return 85;
  if (iupac.startsWith(q)) return 75;
  if (syns.some((s) => s.startsWith(q))) return 65;

  // Word-boundary match in common name (e.g. "acid" matching "Salicylic Acid")
  const words = name.split(/[\s\-(),]+/);
  if (words.some((w) => w.startsWith(q))) return 50;

  if (name.includes(q)) return 40;
  if (syns.some((s) => s.includes(q))) return 30;
  if (iupac.includes(q)) return 20;
  return 0;
}

/**
 * Searches the local offline curriculum database and periodic table with relevance ranking.
 */
export function searchCurriculumCompounds(
  query: string,
  limit = 8
): CurriculumCompound[] {
  if (!query || query.trim().length === 0) return [];
  const q = query.trim().toLowerCase();

  const compoundMatches = CURRICULUM_COMPOUNDS.map((c) => ({
    compound: c,
    score: scoreCompound(c, q),
  })).filter((item) => item.score > 0);

  const existingNames = new Set(
    compoundMatches.map((item) => item.compound.name.toLowerCase())
  );

  const elementMatches = searchPeriodicElements(q, 3)
    .filter((el) => !existingNames.has(el.name.toLowerCase()))
    .map((el) => ({
      compound: el,
      score: scoreCompound(el, q),
    }));

  return [...compoundMatches, ...elementMatches]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.compound.name.length - b.compound.name.length;
    })
    .slice(0, limit)
    .map((item) => item.compound);
}

/**
 * Queries PubChem's Autocomplete REST API for partial chemical queries (e.g. "18-Crown" -> "18-Crown-6").
 * Uses in-memory + sessionStorage caching and AbortSignal cancellation.
 */
export async function fetchPubChemSuggestions(
  query: string,
  limit = 6,
  signal?: AbortSignal
): Promise<string[]> {
  const cleaned = query.trim();
  if (cleaned.length < 2) return [];

  // Skip autocomplete lookup only for genuine SMILES notation (not formulas like Ca(OH)2)
  if (hasUnambiguousSmilesSyntax(cleaned)) {
    return [];
  }

  const cacheKey = `ac:${cleaned.toLowerCase()}:${limit}`;
  const memCached = autocompleteCache.get(cacheKey);
  if (memCached) return memCached;

  const sessionCached = readSessionCache<string[]>(cacheKey);
  if (sessionCached) {
    autocompleteCache.set(cacheKey, sessionCached);
    return sessionCached;
  }

  try {
    const encoded = encodeURIComponent(cleaned);
    const url = `https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/${encoded}/json?limit=${limit}`;

    const res = await fetch(url, { signal });
    if (!res.ok) return [];

    const data = await res.json();
    const rawList = data?.dictionary_terms?.compound;
    if (!Array.isArray(rawList)) return [];

    const suggestions = Array.from(
      new Set(
        rawList
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
      )
    ).slice(0, limit);

    autocompleteCache.set(cacheKey, suggestions);
    writeSessionCache(cacheKey, suggestions);
    return suggestions;
  } catch {
    return [];
  }
}

async function fetchPubChemPropertiesByUrl(
  url: string,
  displayName: string,
  signal: AbortSignal
): Promise<ResolvedMolecule | null> {
  const res = await fetch(url, { signal });
  if (!res.ok) return null;

  const data = await res.json();
  const prop = data?.PropertyTable?.Properties?.[0];
  const rawSmiles =
    prop?.SMILES || prop?.ConnectivitySMILES || prop?.CanonicalSMILES;
  if (!prop || !rawSmiles) return null;

  const normalizedSmiles = normalizeSmilesInput(String(rawSmiles));
  return {
    name: displayName,
    iupacName: prop.IUPACName || displayName,
    smiles: normalizedSmiles,
    formula: prop.MolecularFormula || "",
    molecularWeight: Number(prop.MolecularWeight) || 0,
    source: "pubchem",
  };
}

/**
 * Resolves a chemical identifier (IUPAC name, common name, formula, periodic element, or SMILES).
 * 1. Checks local curriculum compounds (0ms, offline).
 * 2. Checks in-memory + sessionStorage resolved cache (0ms).
 * 3. Checks periodic table elements (0ms, offline).
 * 4. Accepts unambiguous, parser-verified raw SMILES strings (0ms, offline) unless `preferNameLookup` is set.
 * 5. Falls back to PubChem PUG REST API (by name, then by fastformula for inorganic/allotrope formulas).
 * 6. Final fallback: accepts simple offline raw SMILES chains only if SmilesDrawer parses them cleanly.
 */
export async function resolveMolecule(
  query: string,
  options: ResolveMoleculeOptions = {}
): Promise<ResolvedMolecule | null> {
  if (!query || !query.trim()) return null;
  const cleaned = query.trim();
  const lower = cleaned.toLowerCase();
  const preferNameLookup = Boolean(options.preferNameLookup);

  // 1. Check local curriculum database (prioritize names/synonyms, then unique exact-case formula like "NO"/"CO", then SMILES)
  const exactFormulaMatches = CURRICULUM_COMPOUNDS.filter(
    (c) => c.formula === cleaned
  );
  const localMatch =
    CURRICULUM_COMPOUNDS.find(
      (c) =>
        c.name.toLowerCase() === lower ||
        c.iupacName.toLowerCase() === lower ||
        c.synonyms?.some((s) => s.toLowerCase() === lower)
    ) ??
    (exactFormulaMatches.length === 1 ? exactFormulaMatches[0] : undefined) ??
    CURRICULUM_COMPOUNDS.find((c) => c.smiles.toLowerCase() === lower);

  if (localMatch) {
    return {
      name: localMatch.name,
      iupacName: localMatch.iupacName,
      smiles: localMatch.smiles,
      formula: localMatch.formula,
      molecularWeight: localMatch.molecularWeight,
      source: "curriculum",
    };
  }

  // 2. Check resolved molecule cache
  const memMol = resolvedMoleculeCache.get(lower);
  if (memMol) return memMol;

  const sessionMol = readSessionCache<ResolvedMolecule>(`mol:${lower}`);
  if (sessionMol) {
    resolvedMoleculeCache.set(lower, sessionMol);
    return sessionMol;
  }

  // 3. Check periodic table elements (supports any element by name or non-organic-subset symbol)
  const elementMatch = findPeriodicElement(cleaned);
  if (elementMatch) {
    return {
      name: elementMatch.name,
      iupacName: elementMatch.iupacName,
      smiles: elementMatch.smiles,
      formula: elementMatch.formula,
      molecularWeight: elementMatch.molecularWeight,
      source: "curriculum",
    };
  }

  // 4. Detect genuine, parser-verified raw SMILES (never misclassifying "18-Crown-6" or formulas)
  if (!preferNameLookup && hasUnambiguousSmilesSyntax(cleaned)) {
    const normalizedSmiles = normalizeSmilesInput(cleaned);
    return {
      name: cleaned,
      iupacName: "Custom Structure",
      smiles: normalizedSmiles,
      formula: "",
      molecularWeight: 0,
      source: "custom_smiles",
    };
  }

  // 5. Query PubChem PUG REST API (if client has internet connectivity)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const encoded = encodeURIComponent(cleaned);
    const propFields = "IUPACName,SMILES,ConnectivitySMILES,MolecularFormula,MolecularWeight";

    try {
      const byName = await fetchPubChemPropertiesByUrl(
        `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encoded}/property/${propFields}/JSON`,
        cleaned,
        controller.signal
      );
      if (byName) {
        resolvedMoleculeCache.set(lower, byName);
        writeSessionCache(`mol:${lower}`, byName);
        return byName;
      }

      // Fallback to PubChem fastformula search when name index lacks an inorganic/allotrope formula (e.g., S8, Fe2O3, B2H6)
      if (looksLikeChemicalFormula(cleaned)) {
        const cidsRes = await fetch(
          `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/fastformula/${encoded}/cids/JSON?MaxRecords=1`,
          { signal: controller.signal }
        );
        if (cidsRes.ok) {
          const cidsData = await cidsRes.json();
          const firstCid = cidsData?.IdentifierList?.CID?.[0];
          if (firstCid) {
            const byCid = await fetchPubChemPropertiesByUrl(
              `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${firstCid}/property/${propFields}/JSON`,
              cleaned,
              controller.signal
            );
            if (byCid) {
              resolvedMoleculeCache.set(lower, byCid);
              writeSessionCache(`mol:${lower}`, byCid);
              return byCid;
            }
          }
        }
      }
    } finally {
      clearTimeout(timeoutId);
    }
  } catch {
    // Network offline, timed out, or sandbox blocking external API
  }

  // 6. Final offline fallback for simple aliphatic SMILES (e.g., "CCCC", "CCCN") verified by parser
  if (
    !preferNameLookup &&
    !/\s/.test(cleaned) &&
    !AMBIGUOUS_FORMULA_TOKENS.has(cleaned.toUpperCase()) &&
    !(/[-,]/.test(cleaned) && !/[=\(\)\[\]#]/.test(cleaned)) &&
    !looksLikeChemicalFormula(cleaned)
  ) {
    const normalizedSmiles = normalizeSmilesInput(cleaned);
    if (isValidSmilesSyntax(normalizedSmiles)) {
      return {
        name: cleaned,
        iupacName: "Custom Structure",
        smiles: normalizedSmiles,
        formula: "",
        molecularWeight: 0,
        source: "custom_smiles",
      };
    }
  }

  return null;
}
