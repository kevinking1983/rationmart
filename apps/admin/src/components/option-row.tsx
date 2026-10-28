"use client";

/** Which sections an option applies to, shown in brackets after it. */
export type OptionScope = "10 min" | "2 day" | "B2B" | "10 min, 2 day (B2C)" | "2 day, B2B" | "Real orders" | "Orders in progress" | "Every section";

/**
 * One yes/no option, numbered and worded as a statement with a "Yes" tick box:
 *   1) Send alerts to the customer, rider and shop (Every section)   [x] Yes
 * The hint says what happens either way, so a tick is never ambiguous.
 */
export function OptionRow({ n, label, scope, hint, checked, onChange, disabled }: {
  n: number;
  label: string;
  scope?: OptionScope;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 text-sm">
      <span className="w-5 shrink-0 pt-0.5 text-muted">{n})</span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {label}
          {scope ? <span className="ml-1.5 whitespace-nowrap text-xs font-normal text-muted">({scope})</span> : null}
        </p>
        {hint ? <p className="text-xs text-muted">{hint}</p> : null}
      </div>
      <label className="flex shrink-0 cursor-pointer items-center gap-1.5 pt-0.5 font-semibold">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={`${label}: yes`} />
        Yes
      </label>
    </div>
  );
}

/** A numbered list of options with a line saying where the ticks start from. */
export function OptionList({ children, fromSettings = true }: { children: React.ReactNode; fromSettings?: boolean }) {
  return (
    <div className="space-y-3">
      {children}
      {fromSettings ? <p className="text-xs text-muted">Ticks start from your Settings; changing one here applies to this action only.</p> : null}
    </div>
  );
}
