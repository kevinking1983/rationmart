"use client";

import { MEAL_LABEL, storeIdOf, type MealPlan } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { RowSkeleton, Thumb, TileButton } from "@/components/home/parts";
import { dishesApi } from "@/lib/api";
import { addLines } from "@/lib/discover";

import { PeopleStepper } from "./PlanList";

const MAX_DISHES = 21;

/**
 * A week of meals in one list (plan_meals): the customer picks dishes (a dish twice counts twice),
 * the people, then ticks what to add. Fixed rules on the recipe book and their own buying, not AI.
 */
export function WeekPlanner({ storeId }: { storeId: string }) {
  const dishes = useQuery({ queryKey: ["dishes", "all"], queryFn: () => dishesApi.list(null), staleTime: 30 * 60_000 });
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [people, setPeople] = useState(4);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState(false);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const make = useMutation({
    mutationFn: () => dishesApi.planMeals(Object.entries(counts).flatMap(([id, n]) => Array<string>(n).fill(id)), people, storeIdOf(storeId)),
    onSuccess: (p: MealPlan) => { setTicked(new Set(p.lines.filter((l) => l.suggested).map((l) => l.product_id))); setAdded(false); },
  });
  const plan = make.data;
  const change = (id: string, d: number) => setCounts((c) => {
    const n = Math.max(0, Math.min(7, (c[id] ?? 0) + d));
    if (d > 0 && total >= MAX_DISHES) return c;
    return { ...c, [id]: n };
  });
  const chosen = plan ? plan.lines.filter((l) => ticked.has(l.product_id)) : [];
  const sum = chosen.reduce((n, l) => n + l.line_total, 0);
  const add = useMutation({
    mutationFn: () => addLines(storeId, chosen.map((l) => ({ product_id: l.product_id, quantity: l.quantity }))),
    onSuccess: () => setAdded(true),
  });

  if (dishes.isPending) return <RowSkeleton />;
  return (
    <>
      <section className="mt-3.5 rounded-[20px] border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-section font-extrabold">Your meals this week</h2>
          <PeopleStepper value={people} onChange={setPeople} />
        </div>
        <ul className="mt-2 divide-y divide-line-soft">
          {(dishes.data ?? []).map((d) => (
            <li key={d.dish_id} className="flex items-center gap-3 py-2">
              <Thumb src={d.photo_url} alt="" tone="cream" className="h-10 w-10 rounded-btn" />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold">{d.name}</span>
                <span className="block text-small text-muted">{d.meals.map((m) => MEAL_LABEL[m]).join(", ")}{d.is_veg ? " · Veg" : ""}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <button type="button" onClick={() => change(d.dish_id, -1)} disabled={!counts[d.dish_id]} aria-label={`One ${d.name} fewer`}
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-line font-bold disabled:opacity-40">−</button>
                <span className="w-6 text-center text-label font-extrabold" aria-live="polite">{counts[d.dish_id] ?? 0}</span>
                <button type="button" onClick={() => change(d.dish_id, 1)} disabled={total >= MAX_DISHES} aria-label={`One ${d.name} more`}
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-primary-ink font-bold text-primary-ink disabled:opacity-40">+</button>
              </span>
            </li>
          ))}
        </ul>
        <TileButton className="mt-3 !min-h-11 !px-4 !text-body" disabled={!total} busy={make.isPending} onClick={() => make.mutate()}>
          {total ? `Make one list for ${total} ${total === 1 ? "meal" : "meals"}` : "Pick a few meals"}
        </TileButton>
        {make.isError ? <p className="mt-2 text-caption text-danger-ink" role="alert">We couldn&apos;t make the list just now. Try again in a moment.</p> : null}
      </section>
      {plan ? (
        <section className="mt-3.5 rounded-[20px] border border-line bg-card p-4" aria-label="Your week's list">
          <h2 className="text-section font-extrabold">Your week&apos;s list</h2>
          {plan.have.length ? <p className="text-caption text-mint-ink">Probably already in your kitchen: {plan.have.join(", ")}.</p> : null}
          {plan.unavailable.length ? <p className="text-caption text-muted">Not in stock here right now: {plan.unavailable.join(", ")}.</p> : null}
          <ul className="mt-1 divide-y divide-line-soft">
            {plan.lines.map((l) => (
              <li key={l.product_id}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2.5">
                  <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--primary)]" checked={ticked.has(l.product_id)}
                    onChange={() => setTicked((s) => { const n = new Set(s); if (n.has(l.product_id)) n.delete(l.product_id); else n.add(l.product_id); return n; })} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body"><b>{l.quantity} ×</b> {l.name} <span className="text-muted">{l.unit_label}</span></span>
                    <span className="block text-small text-muted">For {l.dishes.join(", ")}</span>
                    {!l.enough ? <span className="block text-small text-gold-ink">Fewer left than this needs</span> : null}
                  </span>
                  <span className="shrink-0 text-body font-extrabold">{formatInr(l.line_total)}</span>
                </label>
              </li>
            ))}
          </ul>
          <TileButton className="mt-3 !min-h-11 !px-4 !text-body" disabled={!chosen.length} busy={add.isPending} onClick={() => add.mutate()}>
            {added ? "Added to your cart ✓" : chosen.length ? `Add ${chosen.length} ${chosen.length === 1 ? "item" : "items"} · ${formatInr(sum)}` : "Tick what you need"}
          </TileButton>
        </section>
      ) : null}
    </>
  );
}
