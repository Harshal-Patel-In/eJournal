import type { CurriculumCompound } from "./curriculum-compounds";

export interface PeriodicElement {
  z: number;
  symbol: string;
  name: string;
  atomicWeight: number;
}

// All 118 IUPAC elements (Atomic number, symbol, name, standard atomic weight)
export const PERIODIC_ELEMENTS: PeriodicElement[] = [
  { z: 1, symbol: "H", name: "Hydrogen", atomicWeight: 1.008 },
  { z: 2, symbol: "He", name: "Helium", atomicWeight: 4.0026 },
  { z: 3, symbol: "Li", name: "Lithium", atomicWeight: 6.94 },
  { z: 4, symbol: "Be", name: "Beryllium", atomicWeight: 9.0122 },
  { z: 5, symbol: "B", name: "Boron", atomicWeight: 10.81 },
  { z: 6, symbol: "C", name: "Carbon", atomicWeight: 12.011 },
  { z: 7, symbol: "N", name: "Nitrogen", atomicWeight: 14.007 },
  { z: 8, symbol: "O", name: "Oxygen", atomicWeight: 15.999 },
  { z: 9, symbol: "F", name: "Fluorine", atomicWeight: 18.998 },
  { z: 10, symbol: "Ne", name: "Neon", atomicWeight: 20.18 },
  { z: 11, symbol: "Na", name: "Sodium", atomicWeight: 22.99 },
  { z: 12, symbol: "Mg", name: "Magnesium", atomicWeight: 24.305 },
  { z: 13, symbol: "Al", name: "Aluminum", atomicWeight: 26.982 },
  { z: 14, symbol: "Si", name: "Silicon", atomicWeight: 28.085 },
  { z: 15, symbol: "P", name: "Phosphorus", atomicWeight: 30.974 },
  { z: 16, symbol: "S", name: "Sulfur", atomicWeight: 32.06 },
  { z: 17, symbol: "Cl", name: "Chlorine", atomicWeight: 35.45 },
  { z: 18, symbol: "Ar", name: "Argon", atomicWeight: 39.948 },
  { z: 19, symbol: "K", name: "Potassium", atomicWeight: 39.098 },
  { z: 20, symbol: "Ca", name: "Calcium", atomicWeight: 40.078 },
  { z: 21, symbol: "Sc", name: "Scandium", atomicWeight: 44.956 },
  { z: 22, symbol: "Ti", name: "Titanium", atomicWeight: 47.867 },
  { z: 23, symbol: "V", name: "Vanadium", atomicWeight: 50.942 },
  { z: 24, symbol: "Cr", name: "Chromium", atomicWeight: 51.996 },
  { z: 25, symbol: "Mn", name: "Manganese", atomicWeight: 54.938 },
  { z: 26, symbol: "Fe", name: "Iron", atomicWeight: 55.845 },
  { z: 27, symbol: "Co", name: "Cobalt", atomicWeight: 58.933 },
  { z: 28, symbol: "Ni", name: "Nickel", atomicWeight: 58.693 },
  { z: 29, symbol: "Cu", name: "Copper", atomicWeight: 63.546 },
  { z: 30, symbol: "Zn", name: "Zinc", atomicWeight: 65.38 },
  { z: 31, symbol: "Ga", name: "Gallium", atomicWeight: 69.723 },
  { z: 32, symbol: "Ge", name: "Germanium", atomicWeight: 72.63 },
  { z: 33, symbol: "As", name: "Arsenic", atomicWeight: 74.922 },
  { z: 34, symbol: "Se", name: "Selenium", atomicWeight: 78.971 },
  { z: 35, symbol: "Br", name: "Bromine", atomicWeight: 79.904 },
  { z: 36, symbol: "Kr", name: "Krypton", atomicWeight: 83.798 },
  { z: 37, symbol: "Rb", name: "Rubidium", atomicWeight: 85.468 },
  { z: 38, symbol: "Sr", name: "Strontium", atomicWeight: 87.62 },
  { z: 39, symbol: "Y", name: "Yttrium", atomicWeight: 88.906 },
  { z: 40, symbol: "Zr", name: "Zirconium", atomicWeight: 91.224 },
  { z: 41, symbol: "Nb", name: "Niobium", atomicWeight: 92.906 },
  { z: 42, symbol: "Mo", name: "Molybdenum", atomicWeight: 95.95 },
  { z: 43, symbol: "Tc", name: "Technetium", atomicWeight: 98.0 },
  { z: 44, symbol: "Ru", name: "Ruthenium", atomicWeight: 101.07 },
  { z: 45, symbol: "Rh", name: "Rhodium", atomicWeight: 102.91 },
  { z: 46, symbol: "Pd", name: "Palladium", atomicWeight: 106.42 },
  { z: 47, symbol: "Ag", name: "Silver", atomicWeight: 107.87 },
  { z: 48, symbol: "Cd", name: "Cadmium", atomicWeight: 112.41 },
  { z: 49, symbol: "In", name: "Indium", atomicWeight: 114.82 },
  { z: 50, symbol: "Sn", name: "Tin", atomicWeight: 118.71 },
  { z: 51, symbol: "Sb", name: "Antimony", atomicWeight: 121.76 },
  { z: 52, symbol: "Te", name: "Tellurium", atomicWeight: 127.6 },
  { z: 53, symbol: "I", name: "Iodine", atomicWeight: 126.9 },
  { z: 54, symbol: "Xe", name: "Xenon", atomicWeight: 131.29 },
  { z: 55, symbol: "Cs", name: "Cesium", atomicWeight: 132.91 },
  { z: 56, symbol: "Ba", name: "Barium", atomicWeight: 137.33 },
  { z: 57, symbol: "La", name: "Lanthanum", atomicWeight: 138.91 },
  { z: 58, symbol: "Ce", name: "Cerium", atomicWeight: 140.12 },
  { z: 59, symbol: "Pr", name: "Praseodymium", atomicWeight: 140.91 },
  { z: 60, symbol: "Nd", name: "Neodymium", atomicWeight: 144.24 },
  { z: 61, symbol: "Pm", name: "Promethium", atomicWeight: 145.0 },
  { z: 62, symbol: "Sm", name: "Samarium", atomicWeight: 150.36 },
  { z: 63, symbol: "Eu", name: "Europium", atomicWeight: 151.96 },
  { z: 64, symbol: "Gd", name: "Gadolinium", atomicWeight: 157.25 },
  { z: 65, symbol: "Tb", name: "Terbium", atomicWeight: 158.93 },
  { z: 66, symbol: "Dy", name: "Dysprosium", atomicWeight: 162.5 },
  { z: 67, symbol: "Ho", name: "Holmium", atomicWeight: 164.93 },
  { z: 68, symbol: "Er", name: "Erbium", atomicWeight: 167.26 },
  { z: 69, symbol: "Tm", name: "Thulium", atomicWeight: 168.93 },
  { z: 70, symbol: "Yb", name: "Ytterbium", atomicWeight: 173.05 },
  { z: 71, symbol: "Lu", name: "Lutetium", atomicWeight: 174.97 },
  { z: 72, symbol: "Hf", name: "Hafnium", atomicWeight: 178.49 },
  { z: 73, symbol: "Ta", name: "Tantalum", atomicWeight: 180.95 },
  { z: 74, symbol: "W", name: "Tungsten", atomicWeight: 183.84 },
  { z: 75, symbol: "Re", name: "Rhenium", atomicWeight: 186.21 },
  { z: 76, symbol: "Os", name: "Osmium", atomicWeight: 190.23 },
  { z: 77, symbol: "Ir", name: "Iridium", atomicWeight: 192.22 },
  { z: 78, symbol: "Pt", name: "Platinum", atomicWeight: 195.08 },
  { z: 79, symbol: "Au", name: "Gold", atomicWeight: 196.97 },
  { z: 80, symbol: "Hg", name: "Mercury", atomicWeight: 200.59 },
  { z: 81, symbol: "Tl", name: "Thallium", atomicWeight: 204.38 },
  { z: 82, symbol: "Pb", name: "Lead", atomicWeight: 207.2 },
  { z: 83, symbol: "Bi", name: "Bismuth", atomicWeight: 208.98 },
  { z: 84, symbol: "Po", name: "Polonium", atomicWeight: 209.0 },
  { z: 85, symbol: "At", name: "Astatine", atomicWeight: 210.0 },
  { z: 86, symbol: "Rn", name: "Radon", atomicWeight: 222.0 },
  { z: 87, symbol: "Fr", name: "Francium", atomicWeight: 223.0 },
  { z: 88, symbol: "Ra", name: "Radium", atomicWeight: 226.0 },
  { z: 89, symbol: "Ac", name: "Actinium", atomicWeight: 227.0 },
  { z: 90, symbol: "Th", name: "Thorium", atomicWeight: 232.04 },
  { z: 91, symbol: "Pa", name: "Protactinium", atomicWeight: 231.04 },
  { z: 92, symbol: "U", name: "Uranium", atomicWeight: 238.03 },
  { z: 93, symbol: "Np", name: "Neptunium", atomicWeight: 237.0 },
  { z: 94, symbol: "Pu", name: "Plutonium", atomicWeight: 244.0 },
  { z: 95, symbol: "Am", name: "Americium", atomicWeight: 243.0 },
  { z: 96, symbol: "Cm", name: "Curium", atomicWeight: 247.0 },
  { z: 97, symbol: "Bk", name: "Berkelium", atomicWeight: 247.0 },
  { z: 98, symbol: "Cf", name: "Californium", atomicWeight: 251.0 },
  { z: 99, symbol: "Es", name: "Einsteinium", atomicWeight: 252.0 },
  { z: 100, symbol: "Fm", name: "Fermium", atomicWeight: 257.0 },
  { z: 101, symbol: "Md", name: "Mendelevium", atomicWeight: 258.0 },
  { z: 102, symbol: "No", name: "Nobelium", atomicWeight: 259.0 },
  { z: 103, symbol: "Lr", name: "Lawrencium", atomicWeight: 266.0 },
  { z: 104, symbol: "Rf", name: "Rutherfordium", atomicWeight: 267.0 },
  { z: 105, symbol: "Db", name: "Dubnium", atomicWeight: 268.0 },
  { z: 106, symbol: "Sg", name: "Seaborgium", atomicWeight: 269.0 },
  { z: 107, symbol: "Bh", name: "Bohrium", atomicWeight: 270.0 },
  { z: 108, symbol: "Hs", name: "Hassium", atomicWeight: 277.0 },
  { z: 109, symbol: "Mt", name: "Meitnerium", atomicWeight: 278.0 },
  { z: 110, symbol: "Ds", name: "Darmstadtium", atomicWeight: 281.0 },
  { z: 111, symbol: "Rg", name: "Roentgenium", atomicWeight: 282.0 },
  { z: 112, symbol: "Cn", name: "Copernicium", atomicWeight: 285.0 },
  { z: 113, symbol: "Nh", name: "Nihonium", atomicWeight: 286.0 },
  { z: 114, symbol: "Fl", name: "Flerovium", atomicWeight: 289.0 },
  { z: 115, symbol: "Mc", name: "Moscovium", atomicWeight: 290.0 },
  { z: 116, symbol: "Lv", name: "Livermorium", atomicWeight: 293.0 },
  { z: 117, symbol: "Ts", name: "Tennessine", atomicWeight: 294.0 },
  { z: 118, symbol: "Og", name: "Oganesson", atomicWeight: 294.0 },
];

// Common spelling aliases for elements
const ELEMENT_ALIASES: Record<string, string> = {
  aluminium: "Al",
  caesium: "Cs",
  wolfram: "W",
};

// Elements in the SMILES organic subset whose bare single-letter token means a hydrogenated molecule (C = CH4, O = H2O, N = NH3, etc.)
const ORGANIC_SUBSET_SMILES_TOKENS = new Set([
  "B",
  "C",
  "N",
  "O",
  "P",
  "S",
  "F",
  "Cl",
  "Br",
  "I",
]);

const SYMBOL_MAP = new Map<string, PeriodicElement>();
const LOWER_SYMBOL_MAP = new Map<string, PeriodicElement>();
const LOWER_NAME_MAP = new Map<string, PeriodicElement>();

for (const el of PERIODIC_ELEMENTS) {
  SYMBOL_MAP.set(el.symbol, el);
  LOWER_SYMBOL_MAP.set(el.symbol.toLowerCase(), el);
  LOWER_NAME_MAP.set(el.name.toLowerCase(), el);
}

export function elementToCurriculumCompound(el: PeriodicElement): CurriculumCompound {
  return {
    name: el.name,
    iupacName: `${el.name.toLowerCase()} (Z=${el.z})`,
    synonyms: [el.symbol],
    smiles: `[${el.symbol}]`,
    formula: el.symbol,
    molecularWeight: Number(el.atomicWeight.toFixed(2)),
    category: `Element (Z=${el.z})`,
  };
}

/**
 * Matches a bare element symbol (e.g. "Fe", "Au", "Na") to its bracketed SMILES atom "[Fe]".
 * Excludes bare SMILES organic-subset tokens (C, N, O, S, P, B, F, Cl, Br, I) so valid organic
 * SMILES like "C" or "Cl" are not accidentally rewritten unless bracketed.
 */
export function normalizeBareElementSymbolToSmiles(input: string): string | null {
  const trimmed = input.trim();
  const exact = SYMBOL_MAP.get(trimmed);
  if (!exact || ORGANIC_SUBSET_SMILES_TOKENS.has(exact.symbol)) {
    return null;
  }
  return `[${exact.symbol}]`;
}

/**
 * Resolves a periodic table element by full element name (including "Aluminium", "Caesium")
 * or non-organic-subset atomic symbol (e.g., "Fe", "fe", "Na", "Au", "Co", "K", "W").
 */
export function findPeriodicElement(query: string): CurriculumCompound | null {
  const cleaned = query.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  const aliasSymbol = ELEMENT_ALIASES[lower];
  if (aliasSymbol) {
    const el = SYMBOL_MAP.get(aliasSymbol);
    if (el) return elementToCurriculumCompound(el);
  }

  const byName = LOWER_NAME_MAP.get(lower);
  if (byName) return elementToCurriculumCompound(byName);

  // Match bracketed single-atom SMILES like "[Fe]" or "[Au]"
  const bracketMatch = /^\[([A-Z][a-z]?)\]$/.exec(cleaned);
  if (bracketMatch) {
    const el = SYMBOL_MAP.get(bracketMatch[1]);
    if (el) return elementToCurriculumCompound(el);
  }

  // Exact case symbol match (all elements, including Cl/Br/C/N/O only if explicit non-organic or exact)
  const byExactSymbol = SYMBOL_MAP.get(cleaned);
  if (byExactSymbol && !ORGANIC_SUBSET_SMILES_TOKENS.has(byExactSymbol.symbol)) {
    return elementToCurriculumCompound(byExactSymbol);
  }

  // Case-insensitive symbol match for lowercase 2-letter non-organic inputs (e.g. "fe", "na", "cu"),
  // while avoiding ALL-CAPS diatomic formulas like "NO", "CO", "HF", "HI", "HO", "CS", "OS".
  if (cleaned.length === 2 && cleaned === lower) {
    const byLowerSym = LOWER_SYMBOL_MAP.get(lower);
    if (byLowerSym && !ORGANIC_SUBSET_SMILES_TOKENS.has(byLowerSym.symbol)) {
      return elementToCurriculumCompound(byLowerSym);
    }
  }

  return null;
}

export function searchPeriodicElements(
  query: string,
  limit = 4
): CurriculumCompound[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const aliasSymbol = ELEMENT_ALIASES[q];
  const scored: Array<{ el: PeriodicElement; score: number }> = [];

  for (const el of PERIODIC_ELEMENTS) {
    const symLower = el.symbol.toLowerCase();
    const nameLower = el.name.toLowerCase();

    let score = 0;
    if (symLower === q || nameLower === q || aliasSymbol === el.symbol) {
      score = 95;
    } else if (nameLower.startsWith(q)) {
      score = 70;
    } else if (symLower.startsWith(q) && q.length >= 2) {
      score = 65;
    }

    if (score > 0) {
      scored.push({ el, score });
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.el.z - b.el.z;
    })
    .slice(0, limit)
    .map((item) => elementToCurriculumCompound(item.el));
}
