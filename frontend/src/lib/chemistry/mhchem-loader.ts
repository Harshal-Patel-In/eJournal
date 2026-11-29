"use client";

import katex from "katex";
import "katex/dist/contrib/mhchem.mjs";

/**
 * Normalizes and formats chemical equations using KaTeX mhchem.
 * Wraps in \ce{...} if not already wrapped, and protects arrows and conditions.
 */
export function formatChemicalEquation(input: string): string {
  if (!input) return "";
  const trimmed = input.trim();
  if (trimmed.startsWith("\\ce{") || trimmed.startsWith("$\\ce{")) {
    return trimmed;
  }
  // Auto-wrap in \ce{...}
  return `\\ce{${trimmed}}`;
}

/**
 * Renders a chemical equation string to HTML using KaTeX + mhchem.
 */
export function renderChemicalEquation(
  input: string,
  displayMode = true
): string {
  if (!input) return "";
  const formatted = formatChemicalEquation(input);
  try {
    return katex.renderToString(formatted, {
      displayMode,
      throwOnError: false,
    });
  } catch (err) {
    console.warn("KaTeX mhchem render error:", err);
    return `<span class="text-rose-500 font-mono text-xs">Error parsing equation: ${input}</span>`;
  }
}
