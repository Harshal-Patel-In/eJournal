"use client";

import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const emptySubscribe = () => () => {};

/**
 * Renders modals directly inside `document.body` so they escape ancestor
 * `isolation: isolate`, `transform`, or `overflow` stacking context traps
 * (such as `.bg-textured-workspace` colliding with `MobileBottomDock`).
 */
export function ModalPortal({ children }: { children: ReactNode }) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (!isClient || typeof document === "undefined") {
    return null;
  }

  return createPortal(children, document.body);
}
