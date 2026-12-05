"use client";

import type { ReactNode } from "react";

import { useDialog } from "@/lib/dialog";
import { word } from "@ration/shared/src/words";

/**
 * A bottom sheet on a phone, a centred dialog on a wide screen (the app's Sheet, for the website's
 * shop pages): a title, a scrolling body and an optional footer that stays put.
 */
export function Sheet({ open, onClose, title, subtitle, footer, children, wide = false, bodyClass = "p-4" }: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
  /** A wider dialog on big screens (the filters' two panels, All details). */
  wide?: boolean;
  bodyClass?: string;
}) {
  const box = useDialog(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:items-center sm:p-6" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[92vh] w-full flex-col rounded-t-sheet bg-card text-ink shadow-xl outline-none sm:rounded-sheet ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <div className="flex items-start justify-between gap-3 px-4 pb-2 pt-4">
          <div className="min-w-0">
            <h2 className="text-section font-extrabold">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-caption text-muted">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label={word("common.close")} className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-sunken text-ink hover:brightness-95">✕</button>
        </div>
        <div className={`min-h-0 flex-1 overflow-y-auto ${bodyClass}`}>{children}</div>
        {footer ? <div className="border-t border-line-soft p-3">{footer}</div> : null}
      </div>
    </div>
  );
}
