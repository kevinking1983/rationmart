"use client";

import { planCartLines, type AddSource, type PlanLine } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useEffect, useMemo, useState } from "react";

import { TileButton } from "@/components/home/parts";
import { addLines } from "@/lib/discover";
import { word } from "@ration/shared/src/words";

/** The lines a plan ticks to begin with: suggested ones (not at home, not garnish, not a basic). */
const startTicked = (lines: { label: string; suggested: boolean; product: unknown }[]) => new Set(lines.filter((l) => l.suggested && l.product).map((l) => l.label));

/** The customer's ticks on a list; they start from the suggestion again whenever the list changes. */
export function useTicks(lines: { label: string; suggested: boolean; product: unknown }[] | undefined) {
  const key = (lines ?? []).map((l) => `${l.label}:${l.suggested}`).join("|");
  const initial = useMemo(() => startTicked(lines ?? []), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ticked, setTicked] = useState<Set<string>>(initial);
  // A new dish or a new number of people: back to the suggestion (shown after the next paint, no flash of old ticks).
  useEffect(() => {
    const t = setTimeout(() => setTicked(initial), 0);
    return () => clearTimeout(t);
  }, [initial]);
  const toggle = (label: string) => setTicked((s) => { const n = new Set(s); if (n.has(label)) n.delete(label); else n.add(label); return n; });
  return { ticked, toggle };
}

/**
 * A dish's or a festival's list: each line with its amount, the product here and its price, ticked
 * when suggested; "Probably already in your kitchen" on what the customer bought recently. One Add
 * puts the ticked lines in the cart at their packs (the customer's own tap; nothing is added by itself).
 */
// search build (0191): `source`, a dish or the festival list, goes with each add.
export function PlanList({ storeId, lines, ticked, toggle, source }: { storeId: string; lines: PlanLine[]; ticked: Set<string>; toggle: (label: string) => void; source?: AddSource | null }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const chosen = planCartLines(lines, ticked);
  const total = lines.reduce((n, l) => n + (l.product && ticked.has(l.label) ? (l.line_total ?? 0) : 0), 0);
  const add = async () => {
    setState("busy");
    await addLines(storeId, chosen, [], source).catch(() => 0);
    setState("done");
    setTimeout(() => setState("idle"), 2500);
  };
  return (
    <>
      <ul className="divide-y divide-line-soft">
        {lines.map((l) => {
          const can = !!l.product;
          const on = can && ticked.has(l.label);
          return (
            <li key={l.label}>
              <label className={`flex min-h-12 items-center gap-3 py-2.5 ${can ? "cursor-pointer" : ""}`}>
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--primary)]" checked={on} disabled={!can} onChange={() => toggle(l.label)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-body"><b>{l.amount}</b> {l.label}{l.product && l.product.name.toLowerCase() !== l.label.toLowerCase() ? <span className="text-muted"> · {l.product.name} {l.product.unit_label}{l.quantity && l.quantity > 1 ? ` × ${l.quantity}` : ""}</span> : null}</span>
                  {l.have ? <span className="block text-small font-bold text-mint-ink">{word("common.probablyAlreadyInYour")}</span>
                    : l.basic ? <span className="block text-small text-muted">{word("cook.mostKitchensHaveThis")}</span>
                    : l.optional ? <span className="block text-small text-muted">{word("cook.ifYouLike")}</span> : null}
                  {!can ? <span className="block text-small text-muted">{word("cook.notInStockHere")}</span> : l.enough === false ? <span className="block text-small text-gold-ink">{word("cook.fewerLeftThanThis")}</span> : null}
                </span>
                {can && l.line_total != null ? <span className="shrink-0 text-body font-extrabold">{formatInr(l.line_total)}</span> : null}
              </label>
            </li>
          );
        })}
      </ul>
      <TileButton className="mt-3 !min-h-11 !px-4 !text-body" busy={state === "busy"} disabled={!chosen.length} onClick={() => void add()}>
        {state === "done" ? word("cook.addedToYourCart") : chosen.length ? word("common.add4", { length: chosen.length, value: chosen.length === 1 ? word("common.item3") : word("common.items2"), total: formatInr(total) }) : word("common.tickWhatYouNeed")}
      </TileButton>
    </>
  );
}

/** − N people + (1 to 12). */
export function PeopleStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const btn = "grid h-9 w-9 cursor-pointer place-items-center rounded-full text-section font-bold hover:bg-card disabled:opacity-40";
  return (
    <div className="inline-flex items-center gap-1 rounded-card bg-sunken p-1" role="group" aria-label={word("common.people")}>
      <button type="button" className={btn} onClick={() => onChange(Math.max(1, value - 1))} disabled={value <= 1} aria-label={word("cook.onePersonFewer")}>−</button>
      <span className="min-w-[5.5rem] text-center text-label font-extrabold" aria-live="polite">{value} {value === 1 ? word("common.person") : word("common.people2")}</span>
      <button type="button" className={btn} onClick={() => onChange(Math.min(12, value + 1))} disabled={value >= 12} aria-label={word("cook.onePersonMore")}>+</button>
    </div>
  );
}
