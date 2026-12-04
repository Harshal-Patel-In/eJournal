/**
 * Utility helper functions for math auto-completion and opt-in symbol suggestions
 * inside text-based document blocks (Paragraph, Heading, Observation, Result, Table).
 */

export interface SymbolSuggestion {
  word: string;
  symbol: string;
  label: string;
  start: number;
  end: number;
}

const SUPERSCRIPTS: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", "/": "/", ",": "ˏ", ".": "·",
  "a": "ᵃ", "b": "ᵇ", "c": "ᶜ", "d": "ᵈ", "e": "ᵉ", "f": "ᶠ", "g": "ᵍ", "h": "ʰ", "i": "ⁱ", "j": "ʲ", "k": "ᵏ", "l": "ˡ", "m": "ᵐ", "n": "ⁿ", "o": "ᵒ", "p": "ᵖ", "r": "ʳ", "s": "ˢ", "t": "ᵗ", "u": "ᵘ", "v": "ᵛ", "w": "ʷ", "x": "ˣ", "y": "ʸ", "z": "ᶻ",
  "A": "ᴬ", "B": "ᴮ", "D": "ᴰ", "E": "ᴱ", "G": "ᴳ", "H": "ᴴ", "I": "ᴵ", "J": "ᴶ", "K": "ᴷ", "L": "ᴸ", "M": "ᴹ", "N": "ᴺ", "O": "ᴼ", "P": "ᴾ", "R": "ᴿ", "T": "ᵀ", "U": "ᵁ", "V": "ⱽ", "W": "ᵂ"
};

const SUBSCRIPTS: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", "/": "/", ",": "ˏ", ".": "·",
  "a": "ₐ", "e": "ₑ", "h": "ₕ", "i": "ᵢ", "j": "ⱼ", "k": "ₖ", "l": "ₗ", "m": "ₘ", "n": "ₙ", "o": "ₒ", "p": "ₚ", "r": "ᵣ", "s": "ₛ", "t": "ₜ", "u": "ᵤ", "v": "ᵥ", "x": "ₓ", "y": "ᵧ"
};

/**
 * Unambiguous rules applied immediately during typing.
 * Bare English words like "pi", "alpha", "mu", etc. are intentionally excluded
 * so normal vocabulary (e.g. "pipette", "alphabet", "multiple") is never corrupted.
 */
const UNAMBIGUOUS_REPLACEMENT_RULES = [
  { pattern: /sqrt\(([^)]*)\)/g, replacement: "√$1" },
  { pattern: /<=/g, replacement: "≤" },
  { pattern: />=/g, replacement: "≥" },
  { pattern: /!=/g, replacement: "≠" },
  { pattern: /<->/g, replacement: "↔" },
  { pattern: /->/g, replacement: "→" },
  { pattern: /\+\/-/g, replacement: "±" },
  // Explicit backslash triggers still convert cleanly once delimited by whitespace
  { pattern: /\\alpha(?=\s)/g, replacement: "α" },
  { pattern: /\\beta(?=\s)/g, replacement: "β" },
  { pattern: /\\gamma(?=\s)/g, replacement: "γ" },
  { pattern: /\\theta(?=\s)/g, replacement: "θ" },
  { pattern: /\\pi(?=\s)/g, replacement: "π" },
  { pattern: /\\mu(?=\s)/g, replacement: "μ" },
  { pattern: /\\sigma(?=\s)/g, replacement: "σ" },
  { pattern: /\\Sigma(?=\s)/g, replacement: "Σ" },
  { pattern: /\\lambda(?=\s)/g, replacement: "λ" },
  { pattern: /\\omega(?=\s)/g, replacement: "ω" },
  { pattern: /\\Omega(?=\s)/g, replacement: "Ω" },
  { pattern: /\\delta(?=\s)/g, replacement: "δ" },
  { pattern: /\\Delta(?=\s)/g, replacement: "Δ" },
  { pattern: /\\phi(?=\s)/g, replacement: "φ" },
  { pattern: /\\infty(?=\s)/g, replacement: "∞" },
];

/**
 * Opt-in word-to-symbol suggestion dictionary displayed non-destructively above/below the caret.
 */
export const WORD_SYMBOL_SUGGESTIONS: Record<string, { symbol: string; label: string }> = {
  alpha: { symbol: "α", label: "alpha" },
  beta: { symbol: "β", label: "beta" },
  gamma: { symbol: "γ", label: "gamma" },
  delta: { symbol: "δ", label: "delta" },
  Delta: { symbol: "Δ", label: "Delta" },
  theta: { symbol: "θ", label: "theta" },
  pi: { symbol: "π", label: "pi" },
  mu: { symbol: "μ", label: "mu" },
  sigma: { symbol: "σ", label: "sigma" },
  Sigma: { symbol: "Σ", label: "Sigma" },
  lambda: { symbol: "λ", label: "lambda" },
  omega: { symbol: "ω", label: "omega" },
  Omega: { symbol: "Ω", label: "Omega" },
  phi: { symbol: "φ", label: "phi" },
  infty: { symbol: "∞", label: "infinity" },
  deg: { symbol: "°", label: "degree" },
};

/**
 * Detects whether the word ending directly at `caretIndex` matches a mathematical/scientific
 * symbol spelling. Returns null inside `$...$` math spans, mid-word edits, or after whitespace.
 */
export function detectSymbolSuggestion(
  text: string,
  caretIndex: number
): SymbolSuggestion | null {
  if (!text || caretIndex <= 0 || caretIndex > text.length) return null;

  // Do not suggest inside slash command mode on line start
  if (text.startsWith("/") && !text.includes("\n")) return null;

  // Do not interrupt if the cursor is placed in the middle of an existing word
  const charAfterCaret = text[caretIndex];
  if (charAfterCaret && /[a-zA-Z0-9_]/.test(charAfterCaret)) {
    return null;
  }

  const beforeCaret = text.slice(0, caretIndex);

  // Skip inside inline LaTeX ($...$) spans where KaTeX syntax handles Greek directly
  let dollarCount = 0;
  for (let i = 0; i < beforeCaret.length; i++) {
    if (beforeCaret[i] === "$" && beforeCaret[i - 1] !== "\\") {
      dollarCount++;
    }
  }
  if (dollarCount % 2 === 1) return null;

  const match = beforeCaret.match(/(?:^|[\s(\[{=+\-*/<>.,;:])([a-zA-Z]+)$/);
  if (!match) return null;

  const word = match[1];
  const entry = WORD_SYMBOL_SUGGESTIONS[word];
  if (!entry) return null;

  return {
    word,
    symbol: entry.symbol,
    label: entry.label,
    start: caretIndex - word.length,
    end: caretIndex,
  };
}

function replaceBalancedGroupWithoutWrapping(text: string, prefix: string, mapDict: Record<string, string>): string {
  let result = "";
  let i = 0;
  while (i < text.length) {
    if (text.substring(i, i + prefix.length) === prefix) {
      const start = i + prefix.length;
      let depth = 1;
      let j = start;
      while (j < text.length && depth > 0) {
        if (text[j] === "(") depth++;
        else if (text[j] === ")") depth--;
        j++;
      }
      if (depth === 0) {
        const inner = text.substring(start, j - 1);
        const converted = inner.split("").map((c) => mapDict[c] || c).join("");
        result += converted;
        i = j;
        continue;
      }
    }
    result += text[i];
    i++;
  }
  return result;
}

function translateSuperscripts(text: string): string {
  // 1. Grouped with curly braces: ^{2x+22} -> ²ˣ⁺²²
  let result = text.replace(/\^\{([^}]+)\}/g, (_, group) => {
    return group.split("").map((c: string) => SUPERSCRIPTS[c] || c).join("");
  });

  // 2. Grouped with parentheses: ^(2x+22) -> ²ˣ⁺²²
  result = replaceBalancedGroupWithoutWrapping(result, "^(", SUPERSCRIPTS);

  // 3. Standalone un-grouped sequence of letters/digits/operators after ^: ^2x+22 -> ²ˣ⁺²²
  result = result.replace(/\^([0-9+\-=/a-zA-Z._]+)/g, (_, group) => {
    return group.split("").map((c: string) => SUPERSCRIPTS[c] || c).join("");
  });

  return result;
}

function translateSubscripts(text: string): string {
  // 1. Grouped with curly braces: _{i+1} -> ᵢ₊₁
  let result = text.replace(/_\{([^}]+)\}/g, (_, group) => {
    return group.split("").map((c: string) => SUBSCRIPTS[c] || c).join("");
  });

  // 2. Grouped with parentheses: _(i+1,j-1) -> ᵢ₊₁,ⱼ₋₁
  result = replaceBalancedGroupWithoutWrapping(result, "_(", SUBSCRIPTS);

  // 3. Standalone un-grouped sequence of letters/digits/operators after _: _i+1 -> ᵢ₊₁
  result = result.replace(/_([0-9+\-=/a-zA-Z._]+)/g, (_, group) => {
    return group.split("").map((c: string) => SUBSCRIPTS[c] || c).join("");
  });

  // 4. Extend active subscript sequence when typing contiguous letters directly following a Unicode subscript (e.g. Vᵢ + n -> Vᵢₙ)
  const UNICODE_SUBS = "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓᵧ";
  const subRegex = new RegExp(`([${UNICODE_SUBS}]+)([a-zA-Z0-9]+)`, "g");
  let prev = "";
  while (result !== prev) {
    prev = result;
    result = result.replace(subRegex, (_, subs, rest) => {
      const converted = rest.split("").map((c: string) => SUBSCRIPTS[c] || c).join("");
      return subs + converted;
    });
  }

  return result;
}

export function applyMathShortcuts(text: string): string {
  // If text contains LaTeX inline delimiters ($...$), don't corrupt the inside of $...$ with Unicode replacements
  const parts = text.split(/(\$[^$]+\$)/g);
  return parts
    .map((part) => {
      if (part.startsWith("$") && part.endsWith("$") && part.length > 1) {
        return part; // keep LaTeX untouched
      }
      let updated = part;
      for (const rule of UNAMBIGUOUS_REPLACEMENT_RULES) {
        updated = updated.replace(rule.pattern, rule.replacement);
      }
      updated = translateSuperscripts(updated);
      updated = translateSubscripts(updated);
      return updated;
    })
    .join("");
}
