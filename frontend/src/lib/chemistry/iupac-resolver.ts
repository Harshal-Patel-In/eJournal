import { CURRICULUM_COMPOUNDS, type CurriculumCompound } from "./curriculum-compounds";

export interface ResolvedMolecule {
  name: string;
  iupacName: string;
  smiles: string;
  formula: string;
  molecularWeight: number;
  source: "curriculum" | "pubchem" | "custom_smiles";
}

function scoreCompound(c: CurriculumCompound, q: string): number {
  const name = c.name.toLowerCase();
  const iupac = c.iupacName.toLowerCase();
  const smiles = c.smiles.toLowerCase();
  const syns = (c.synonyms ?? []).map((s) => s.toLowerCase());

  if (name === q || iupac === q || smiles === q || syns.includes(q)) return 100;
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
 * Searches the local offline curriculum database with relevance ranking.
 * Prioritizes exact matches and prefix matches on common/IUPAC names over deep substring matches.
 */
export function searchCurriculumCompounds(
  query: string,
  limit = 8
): CurriculumCompound[] {
  if (!query || query.trim().length === 0) return [];
  const q = query.trim().toLowerCase();

  return CURRICULUM_COMPOUNDS.map((c) => ({ compound: c, score: scoreCompound(c, q) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.compound.name.length - b.compound.name.length;
    })
    .slice(0, limit)
    .map((item) => item.compound);
}

/**
 * Resolves a chemical identifier (IUPAC name, common name, or SMILES).
 * 1. Checks local curriculum compounds (0ms, offline).
 * 2. Checks if query is a raw SMILES string.
 * 3. Falls back to PubChem PUG REST API if online.
 */
export async function resolveMolecule(
  query: string
): Promise<ResolvedMolecule | null> {
  if (!query || !query.trim()) return null;
  const cleaned = query.trim();
  const lower = cleaned.toLowerCase();

  // 1. Check local curriculum database
  const localMatch = CURRICULUM_COMPOUNDS.find(
    (c) =>
      c.name.toLowerCase() === lower ||
      c.iupacName.toLowerCase() === lower ||
      c.synonyms?.some((s) => s.toLowerCase() === lower) ||
      c.smiles.toLowerCase() === lower
  );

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

  // 2. Fallback to PubChem PUG REST API first for chemical names containing spaces or hyphens
  // so multi-word IUPAC names don't falsely trigger the SMILES heuristic.
  const hasSpaces = /\s/.test(cleaned);
  const looksLikeIupacWord = /[-,]/.test(cleaned) && /(acid|ane|ene|yne|ol|al|one|ate|amine|amide|benzene|phenol|ether|nitrile|chloride|bromide)$/i.test(cleaned);

  const isLikelySmiles =
    !hasSpaces &&
    !looksLikeIupacWord &&
    /^[A-Za-z0-9@+\-\[\]\(\)=#$:/\\%.]+$/.test(cleaned) &&
    (/[0-9]/.test(cleaned) ||
      /[=\(\)\[\]#]/.test(cleaned) ||
      cleaned.toLowerCase().includes("c1"));

  if (isLikelySmiles) {
    return {
      name: cleaned,
      iupacName: "Custom Structure",
      smiles: cleaned,
      formula: "",
      molecularWeight: 0,
      source: "custom_smiles",
    };
  }

  // 3. Query PubChem PUG REST API (if client has internet connectivity)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const encoded = encodeURIComponent(cleaned);
    const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encoded}/property/IUPACName,CanonicalSMILES,MolecularFormula,MolecularWeight/JSON`;

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const prop = data?.PropertyTable?.Properties?.[0];
      if (prop && prop.CanonicalSMILES) {
        return {
          name: cleaned,
          iupacName: prop.IUPACName || cleaned,
          smiles: prop.CanonicalSMILES,
          formula: prop.MolecularFormula || "",
          molecularWeight: Number(prop.MolecularWeight) || 0,
          source: "pubchem",
        };
      }
    }
  } catch {
    // Network offline, timed out, or sandbox blocking external API
  }

  return null;
}
