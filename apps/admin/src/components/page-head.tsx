import type { ReactNode } from "react";

// console-b build (wave 2): the page header of mockup screen 10 (ConsolePhoto), for every Console page
// and Console 2's own: a small breadcrumb, the title in heavy type, an optional line under it, and the
// page's actions or tags on the right (they wrap under the title on a narrow window).

export const CONSOLE_NAME = "RationMart Business Console";

export function PageHead({ crumb, title, beside, sub, actions, className = "" }: {
  /** The part of the Console the page sits in ("Buying", "Reports"...), after the Console's name. */
  crumb?: ReactNode;
  title: ReactNode;
  /** Beside the title: Console 2's "Real numbers" filter on the reports (its panel opens to the right). */
  beside?: ReactNode;
  /** What the page is for, in a sentence or two. */
  sub?: ReactNode;
  /** Buttons, filters or tags, on the right. */
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0 max-w-3xl">
        <p className="text-caption font-semibold text-muted">{CONSOLE_NAME}{crumb ? <> › {crumb}</> : null}</p>
        {beside ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h1 className="text-[22px] font-black leading-tight text-ink">{title}</h1>{beside}</div>
        ) : <h1 className="text-[22px] font-black leading-tight text-ink">{title}</h1>}
        {sub ? <div className="mt-1 space-y-1 text-sm text-muted">{sub}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-end gap-2">{actions}</div> : null}
    </header>
  );
}

/** An empty list that says what to do next, instead of a blank box. */
export function EmptyNote({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-line bg-page px-4 py-6 text-center">
      <p className="text-sm font-extrabold text-ink">{title}</p>
      {children ? <div className="mx-auto mt-1 max-w-md text-xs text-muted">{children}</div> : null}
      {action ? <div className="mt-3 flex justify-center gap-2">{action}</div> : null}
    </div>
  );
}
