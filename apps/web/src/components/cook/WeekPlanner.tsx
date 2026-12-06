"use client";

import { MEAL_LABEL, storeIdOf, type MealPlan } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { RowSkeleton, Thumb, TileButton } from "@/components/home/parts";
import { dishesApi } from "@/lib/api";
import { addLines } from "@/lib/discover";

import { PeopleStepper } from "./PlanList";
import { word } from "@ration/shared/src/words";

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
    mutationFn: () => addLines(storeId, chosen.map((l) => ({ product_id: l.product_id, quantity: l.quantity })), [], { from: "dish", dish: "meal plan" }),
    onSuccess: () => setAdded(true),
  });

  if (dishes.isPending) return <RowSkeleton />;
  return (
    <>
      <section className="mt-3.5 rounded-[20px] border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-section font-extrabold">{word("cook.yourMealsThisWeek")}</h2>
          <PeopleStepper value={people} onChange={setPeople} />
        </div>
        <ul className="mt-2 divide-y divide-line-soft">
          {(dishes.data ?? []).map((d) => (
            <li key={d.dish_id} className="flex items-center gap-3 py-2">
              <Thumb src={d.photo_url} alt="" tone="cream" className="h-10 w-10 rounded-btn" />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold">{d.name}</span>
                <span className="block text-small text-muted">{d.meals.map((m) => MEAL_LABEL[m]).join(", ")}{d.is_veg ? word("cook.veg") : ""}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <button type="button" onClick={() => change(d.dish_id, -1)} disabled={!counts[d.dish_id]} aria-label={word("cook.oneFewer", { name: d.name })}
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-line font-bold disabled:opacity-40">−</button>
                <span className="w-6 text-center text-label font-extrabold" aria-live="polite">{counts[d.dish_id] ?? 0}</span>
                <button type="button" onClick={() => change(d.dish_id, 1)} disabled={total >= MAX_DISHES} aria-label={word("cook.oneMore", { name: d.name })}
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-primary-ink font-bold text-primary-ink disabled:opacity-40">+</button>
              </span>
            </li>
          ))}
        </ul>
        <TileButton className="mt-3 !min-h-11 !px-4 !text-body" disabled={!total} busy={make.isPending} onClick={() => make.mutate()}>
          {total ? word("cook.makeOneListFor", { total, value: total === 1 ? word("common.meal2") : word("common.meals") }) : word("cook.pickAFewMeals")}
        </TileButton>
        {make.isError ? <p className="mt-2 text-caption text-danger-ink" role="alert">{word("cook.weCouldnTMake")}</p> : null}
      </section>
      {plan ? (
        <section className="mt-3.5 rounded-[20px] border border-line bg-card p-4" aria-label={word("cook.yourWeekSList")}>
          <h2 className="text-section font-extrabold">{word("cook.yourWeekSList")}</h2>
          {plan.have.length ? <p className="text-caption text-mint-ink">{word("cook.probablyAlreadyInYour")}{plan.have.join(", ")}.</p> : null}
          {plan.unavailable.length ? <p className="text-caption text-muted">{word("common.notInStockHere")}{plan.unavailable.join(", ")}.</p> : null}
          <ul className="mt-1 divide-y divide-line-soft">
            {plan.lines.map((l) => (
              <li key={l.product_id}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2.5">
                  <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--primary)]" checked={ticked.has(l.product_id)}
                    onChange={() => setTicked((s) => { const n = new Set(s); if (n.has(l.product_id)) n.delete(l.product_id); else n.add(l.product_id); return n; })} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body"><b>{l.quantity} ×</b> {l.name} <span className="text-muted">{l.unit_label}</span></span>
                    <span className="block text-small text-muted">{word("common.for2")}{l.dishes.join(", ")}</span>
                    {!l.enough ? <span className="block text-small text-gold-ink">{word("cook.fewerLeftThanThis")}</span> : null}
                  </span>
                  <span className="shrink-0 text-body font-extrabold">{formatInr(l.line_total)}</span>
                </label>
              </li>
            ))}
          </ul>
          <TileButton className="mt-3 !min-h-11 !px-4 !text-body" disabled={!chosen.length} busy={add.isPending} onClick={() => add.mutate()}>
            {added ? word("cook.addedToYourCart") : chosen.length ? word("cook.add2", { chosen: chosen.length, value: chosen.length === 1 ? word("common.item3") : word("common.items2"), sum: formatInr(sum) }) : word("common.tickWhatYouNeed")}
          </TileButton>
        </section>
      ) : null}
    </>
  );
}
