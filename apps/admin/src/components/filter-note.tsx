"use client";

import type { ReactNode } from "react";

/**
 * needs build (0178, point 211): a page opened from "Needs you today" shows only those items; this says so,
 * with one tap back to everything.
 */
export function FilterNote({ children, onClear }: { children: ReactNode; onClear: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-2 rounded-btn bg-cream px-3 py-2 text-sm text-gold-ink">
      <span className="font-bold">Showing only:</span>
      <span className="min-w-0 flex-1">{children}</span>
      <button type="button" onClick={onClear} className="cursor-pointer font-bold text-primary-ink hover:underline">Show everything</button>
    </p>
  );
}
