"use client";

import React, { useCallback, useState } from "react";
import {
  detectSymbolSuggestion,
  SymbolSuggestion,
} from "@/lib/math-shortcuts";

interface CaretCoords {
  left: number;
  top: number;
  flipBelow: boolean;
}

const MIRROR_STYLE_PROPS: ReadonlyArray<keyof CSSStyleDeclaration> = [
  "boxSizing",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "textTransform",
  "wordSpacing",
  "tabSize",
];

/**
 * Measure exact pixel (left, top) of `caretIndex` inside a <textarea> using
 * a transient offscreen mirror element, flipping below when near the top viewport edge.
 */
function measureTextareaWordAnchor(
  textarea: HTMLTextAreaElement,
  wordStartIndex: number,
  sourceText: string
): CaretCoords | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;

  const computed = window.getComputedStyle(textarea);
  const mirror = document.createElement("div");

  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.top = "-9999px";
  mirror.style.left = "-9999px";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.style.wordBreak = computed.wordBreak || "normal";
  mirror.style.width = `${textarea.clientWidth}px`;

  for (const prop of MIRROR_STYLE_PROPS) {
    (mirror.style as unknown as Record<string, string>)[prop as string] =
      computed[prop] as string;
  }

  mirror.textContent = sourceText.slice(0, wordStartIndex);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);

  document.body.appendChild(mirror);
  const markerLeft = marker.offsetLeft;
  const markerTop = marker.offsetTop;
  document.body.removeChild(mirror);

  const relTop = textarea.offsetTop + markerTop - textarea.scrollTop;
  const maxLeft = Math.max(0, textarea.clientWidth - 150);
  const relLeft = Math.max(0, Math.min(textarea.offsetLeft + markerLeft, maxLeft));

  // Flip pill below caret line if near top sticky toolbar or viewport top
  const rect = textarea.getBoundingClientRect();
  const screenTop = rect.top + markerTop - textarea.scrollTop;
  const flipBelow = screenTop < 105;

  return {
    left: relLeft,
    top: flipBelow ? relTop + parseFloat(computed.lineHeight || "20") + 4 : relTop - 36,
    flipBelow,
  };
}

interface UseSymbolSuggestionOptions {
  text: string;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onCommitText: (nextText: string) => void;
  disabled?: boolean;
}

export function useSymbolSuggestion({
  text,
  textareaRef,
  onCommitText,
  disabled = false,
}: UseSymbolSuggestionOptions) {
  const [caretIndex, setCaretIndex] = useState<number | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [coords, setCoords] = useState<CaretCoords | null>(null);

  const candidate: SymbolSuggestion | null =
    !disabled && !isComposing && caretIndex !== null
      ? detectSymbolSuggestion(text, caretIndex)
      : null;

  const suggestionKey = candidate ? `${candidate.start}:${candidate.word}` : null;
  const activeSuggestion =
    candidate && suggestionKey !== dismissedKey ? candidate : null;

  const syncCaretFromInput = useCallback(
    (el: HTMLTextAreaElement | null, overrideText?: string, overrideCaret?: number) => {
      if (!el || disabled || isComposing) {
        setCaretIndex(null);
        setCoords(null);
        return;
      }

      const targetText = overrideText ?? el.value;
      const idx = overrideCaret ?? el.selectionStart;

      if (overrideCaret === undefined && el.selectionStart !== el.selectionEnd) {
        setCaretIndex(null);
        setCoords(null);
        return;
      }

      setCaretIndex(idx);
      const nextCand = detectSymbolSuggestion(targetText, idx);
      const nextKey = nextCand ? `${nextCand.start}:${nextCand.word}` : null;

      if (dismissedKey && nextKey !== dismissedKey) {
        setDismissedKey(null);
      }

      if (nextCand && nextKey !== dismissedKey) {
        setCoords(measureTextareaWordAnchor(el, nextCand.start, targetText));
      } else {
        setCoords(null);
      }
    },
    [disabled, dismissedKey, isComposing]
  );

  const acceptSuggestion = useCallback(() => {
    if (!activeSuggestion) return false;
    const { start, end, symbol } = activeSuggestion;
    const nextText = text.slice(0, start) + symbol + text.slice(end);
    setDismissedKey(null);
    setCaretIndex(start + symbol.length);
    setCoords(null);
    onCommitText(nextText);

    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const cursorPos = start + symbol.length;
        el.setSelectionRange(cursorPos, cursorPos);
      }
    });
    return true;
  }, [activeSuggestion, onCommitText, text, textareaRef]);

  const dismissSuggestion = useCallback(() => {
    if (!suggestionKey) return;
    setDismissedKey(suggestionKey);
    setCoords(null);
  }, [suggestionKey]);

  const handleSuggestionKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (!activeSuggestion) return false;
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        return acceptSuggestion();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismissSuggestion();
        return true;
      }
      return false;
    },
    [activeSuggestion, acceptSuggestion, dismissSuggestion]
  );

  const resetSuggestion = useCallback(() => {
    setCaretIndex(null);
    setDismissedKey(null);
    setCoords(null);
  }, []);

  const handleTextareaChange = useCallback(
    (
      e: React.ChangeEvent<HTMLTextAreaElement>,
      transform?: (raw: string) => string
    ) => {
      const rawVal = e.target.value;
      const rawCaret = e.target.selectionStart ?? rawVal.length;
      const nextVal = transform ? transform(rawVal) : rawVal;
      const nextCaret = Math.max(0, rawCaret - (rawVal.length - nextVal.length));

      onCommitText(nextVal);
      syncCaretFromInput(e.currentTarget, nextVal, nextCaret);

      if (nextVal !== rawVal) {
        requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (el) {
            el.setSelectionRange(nextCaret, nextCaret);
          }
        });
      }
    },
    [onCommitText, syncCaretFromInput, textareaRef]
  );

  return {
    activeSuggestion,
    coords,
    syncCaretFromInput,
    handleTextareaChange,
    acceptSuggestion,
    dismissSuggestion,
    handleSuggestionKeyDown,
    resetSuggestion,
    setIsComposing,
  };
}

interface SymbolSuggestionPillProps {
  suggestion: SymbolSuggestion | null;
  coords: CaretCoords | null;
  onAccept: () => void;
}

export function SymbolSuggestionPill({
  suggestion,
  coords,
  onAccept,
}: SymbolSuggestionPillProps) {
  if (!suggestion || !coords) return null;

  return (
    <button
      type="button"
      onMouseDown={(e) => {
        // Keep <textarea> focused so block blur does not dismiss or drop replacement
        e.preventDefault();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onAccept();
      }}
      aria-label={`Convert ${suggestion.word} to ${suggestion.symbol}`}
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
      }}
      className="absolute z-40 inline-flex items-center gap-1.5 rounded-lg bg-popover/95 text-popover-foreground border border-border shadow-md px-2 py-1 text-xs backdrop-blur-md cursor-pointer select-none animate-in fade-in-0 duration-150 hover:bg-accent transition-colors print:hidden"
    >
      <span className="font-serif font-semibold text-sm leading-none text-primary">
        {suggestion.symbol}
      </span>
      <span className="text-[11px] text-muted-foreground font-medium">
        {suggestion.label}
      </span>
      <kbd className="hidden sm:inline-flex items-center rounded bg-muted px-1 py-0.2 text-[10px] font-mono text-muted-foreground border border-border/70">
        Tab
      </kbd>
    </button>
  );
}
