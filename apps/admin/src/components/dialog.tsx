"use client";

import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from "react";

import { Button } from "./ui";

// console1 build (p30): the Console's own confirm and reason dialogs, in place of the browser's
// confirm() and prompt() (grey boxes the mockups replace with these). The Shell holds one
// <DialogProvider>; a page asks with `const ask = useDialog()` and awaits the person's answer:
//
//   if (!(await ask.confirm({ title: "Cancel order #RT…?", confirmLabel: "Cancel order", danger: true }))) return;
//   const why = await ask.prompt({ title: "Why waive ₹62?", label: "Reason" }); // null when they step back
//
// A prompt's reason is required unless `optional` is set (OK stays off until something is typed),
// so the same rule the database checks (REASON_REQUIRED) is met before anything is sent.

export type ConfirmOptions = {
  /** The question, short ("Cancel order #RT2611284830?"). */
  title: ReactNode;
  /** What happens if they go ahead, in a line or two. */
  body?: ReactNode;
  /** The button that goes ahead ("Cancel order", "Take it off"); "OK" by default. */
  confirmLabel?: string;
  /** The button that steps back; "Keep it" by default for a danger, otherwise "Cancel". */
  cancelLabel?: string;
  /** A red go-ahead button: the step cancels, removes or gives money away. */
  danger?: boolean;
};

export type PromptOptions = ConfirmOptions & {
  /** The box's label ("Reason", "Where and to whom?"). */
  label?: string;
  placeholder?: string;
  /** Text already in the box. */
  initial?: string;
  /** Empty is allowed (an optional note). */
  optional?: boolean;
  /** A bigger box for a longer note. */
  multiline?: boolean;
  maxLength?: number;
  /** "number" for a count; the answer is still the typed text. */
  inputType?: "text" | "number";
};

type Pending =
  | { kind: "confirm"; opts: ConfirmOptions; resolve: (ok: boolean) => void }
  | { kind: "prompt"; opts: PromptOptions; resolve: (text: string | null) => void };

type Ask = { confirm: (opts: ConfirmOptions) => Promise<boolean>; prompt: (opts: PromptOptions) => Promise<string | null> };

const DialogContext = createContext<Ask | null>(null);

/** Asks one question at a time over the page; on every Console page through the Shell. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ kind: "confirm", opts, resolve })), []);
  const prompt = useCallback((opts: PromptOptions) => new Promise<string | null>((resolve) => setPending({ kind: "prompt", opts, resolve })), []);
  const [ask] = useState<Ask>(() => ({ confirm, prompt }));
  return (
    <DialogContext.Provider value={ask}>
      {children}
      {pending?.kind === "confirm" ? (
        <ConfirmDialog {...pending.opts} onClose={(ok) => { pending.resolve(ok); setPending(null); }} />
      ) : pending?.kind === "prompt" ? (
        <PromptDialog {...pending.opts} onClose={(text) => { pending.resolve(text); setPending(null); }} />
      ) : null}
    </DialogContext.Provider>
  );
}

/**
 * `confirm` and `prompt` that show the Console's dialog. Outside a DialogProvider (a page rendered on
 * its own in a test) it falls back to the browser's, so nothing is lost.
 */
export function useDialog(): Ask {
  const ask = useContext(DialogContext);
  return ask ?? fallback;
}

const fallback: Ask = {
  confirm: async (o) => window.confirm(plain(o.title)),
  prompt: async (o) => {
    const t = window.prompt(plain(o.title), o.initial ?? "");
    return t === null ? null : o.optional || t.trim() ? t.trim() : null;
  },
};
const plain = (n: ReactNode) => (typeof n === "string" || typeof n === "number" ? String(n) : "Are you sure?");

/** The dialog's frame: the page dimmed behind, Escape steps back, focus starts inside. */
function Frame({ titleId, children, onCancel }: { titleId: string; children: ReactNode; onCancel: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-overlay p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-md rounded-box border border-line bg-card p-4 shadow-xl">
        {children}
      </div>
    </div>
  );
}

/** A yes/no question over the page. `onClose(true)` goes ahead. */
export function ConfirmDialog({ title, body, confirmLabel = "OK", cancelLabel, danger, onClose }: ConfirmOptions & { onClose: (ok: boolean) => void }) {
  const titleId = useId();
  return (
    <Frame titleId={titleId} onCancel={() => onClose(false)}>
      <h2 id={titleId} className="text-card-title font-extrabold">{title}</h2>
      {body ? <div className="mt-1 text-sm text-muted">{body}</div> : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => onClose(false)}>{cancelLabel ?? (danger ? "Keep it" : "Cancel")}</Button>
        <Button autoFocus variant={danger ? "danger" : "primary"} size="sm" onClick={() => onClose(true)}>{confirmLabel}</Button>
      </div>
    </Frame>
  );
}

/** A question that needs a typed answer (a reason, a note, a count). `onClose(null)` steps back. */
export function PromptDialog({ title, body, label, placeholder, initial = "", optional, multiline, maxLength = 500, inputType = "text", confirmLabel = "OK", cancelLabel, danger, onClose }: PromptOptions & { onClose: (text: string | null) => void }) {
  const titleId = useId();
  const inputId = useId();
  const [text, setText] = useState(initial);
  const ready = optional || text.trim().length > 0;
  const submit = () => { if (ready) onClose(text.trim()); };
  const field = "w-full rounded-lg border border-line bg-card px-3 text-sm text-ink outline-none focus:border-primary-ink focus:ring-1 focus:ring-primary-ink";
  return (
    <Frame titleId={titleId} onCancel={() => onClose(null)}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h2 id={titleId} className="text-card-title font-extrabold">{title}</h2>
        {body ? <div className="mt-1 text-sm text-muted">{body}</div> : null}
        <label htmlFor={inputId} className={label ? "mt-3 block text-xs font-bold" : "sr-only"}>{label ?? "Your answer"}{optional ? <span className="font-normal text-muted"> (optional)</span> : null}</label>
        {multiline ? (
          <textarea id={inputId} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={maxLength} rows={3} className={`${field} mt-1 py-2`} />
        ) : (
          <input id={inputId} autoFocus type={inputType} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={maxLength} className={`${field} mt-1 h-10`} />
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => onClose(null)}>{cancelLabel ?? "Cancel"}</Button>
          <Button type="submit" variant={danger ? "danger" : "primary"} size="sm" disabled={!ready}>{confirmLabel}</Button>
        </div>
      </form>
    </Frame>
  );
}
