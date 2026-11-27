"use client";

import { describeOrderError, type PlanItem, type Product } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop } from "@/components/home/ending";
import { Eyebrow, Thumb } from "@/components/home/parts";
import { Button, Spinner, TextField } from "@/components/ui";
import { catalogApi, uspApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";

type Line = { product: Product; quantity: number; reason: string | null };

/**
 * The monthly ration plan: a budget and household size give a month's staples from the brands the
 * customer usually buys (or the best value), within the budget. Fixed rules, not AI; the customer
 * edits it, saves it, and adds it to the cart in one go each month.
 */
function Plan({ storeId }: { storeId: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const section = useLocation((s) => s.section);
  const add = useCart((s) => s.add);
  const saved = useQuery({ queryKey: ["ration-plan", section], queryFn: () => uspApi.plan.get(section) });
  // The saved plan with today's prices and stock.
  const savedLines = useQuery({
    queryKey: ["ration-plan-lines", section, saved.data?.updated_at ?? ""],
    queryFn: async (): Promise<Line[]> => {
      const plan = saved.data!;
      const products = await catalogApi.byIds(storeId, plan.items.map((i) => i.product_id));
      return plan.items.flatMap((i) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: null }] : [];
      });
    },
    enabled: !!saved.data,
  });
  const [budgetInput, setBudget] = useState<string | null>(null);
  const [peopleInput, setPeople] = useState<string | null>(null);
  const [edited, setLines] = useState<Line[] | null>(null);
  const [leftOut, setLeftOut] = useState<{ label: string; why: string }[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const budget = budgetInput ?? (saved.data ? String(saved.data.monthly_budget / 100) : "");
  const people = peopleInput ?? (saved.data ? String(saved.data.people) : "3");
  const lines = edited ?? savedLines.data ?? null;

  const suggest = useMutation({
    mutationFn: async () => {
      const paise = Math.round(Number(budget) * 100);
      if (!paise || paise < 10000) throw new Error("Enter your monthly budget in rupees (at least ₹100).");
      const s = await uspApi.plan.suggest(storeId, paise, Number(people) || 1);
      const products = await catalogApi.byIds(storeId, s.items.map((i) => i.product_id));
      return { s, products };
    },
    onSuccess: ({ s, products }) => {
      setLines(s.items.flatMap((i: PlanItem) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: i.reason }] : [];
      }));
      setLeftOut(s.left_out);
      setMessage(null);
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : describeOrderError(e)),
  });

  const save = useMutation({
    mutationFn: () => uspApi.plan.save(section, Math.round(Number(budget) * 100), Number(people) || 1, (lines ?? []).map((l) => ({ product_id: l.product.id, quantity: l.quantity }))),
    onSuccess: () => { setMessage("Saved. Open it any month and add it to your cart."); void qc.invalidateQueries({ queryKey: ["ration-plan", section] }); },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Could not save the plan."),
  });

  const addAll = () => {
    for (const l of lines ?? []) {
      if (l.product.available <= 0) continue;
      for (let i = 0; i < Math.min(l.quantity, MAX_PER_LINE, l.product.available); i++) add(l.product, storeId);
    }
    router.push("/checkout");
  };

  const total = (lines ?? []).reduce((sum, l) => sum + l.product.price * l.quantity, 0);
  const setQty = (i: number, q: number) => setLines((lines ?? []).flatMap((l, j) => (j !== i ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, MAX_PER_LINE) }])));

  if (saved.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  const budgetPaise = Number(budget) * 100;
  return (
    <div className="mx-auto max-w-2xl space-y-3.5 py-6">
      <div>
        <h1 className="text-display font-black leading-tight">Your monthly list</h1>
        <p className="mt-1 text-caption text-muted">Your month&apos;s essentials, ready when you are. Tell us your budget and how many eat at home; we suggest a month of staples (rice, atta, dal, oil, sugar, salt, tea, detergent) from the brands you usually buy, or the best value, within your budget. You choose what stays.</p>
      </div>
      <section className="rounded-[20px] bg-mint p-4">
        <Eyebrow tone="primary">Budget and people</Eyebrow>
        <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <TextField label="Monthly budget (₹)" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, ""))} placeholder="4000" />
          <TextField label="People at home" inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value.replace(/[^\d]/g, "").slice(0, 2))} />
          <Button loading={suggest.isPending} onClick={() => suggest.mutate()}>{lines ? "Suggest again" : "Suggest my month"}</Button>
        </div>
      </section>
      {message ? <p className="text-caption font-semibold text-primary-ink" role="status">{message}</p> : null}
      {lines ? (
        <section className="rounded-[20px] border border-line bg-card p-4" aria-label="The list">
          <Eyebrow>{saved.data && !edited ? "Saved list" : "Suggested list"}</Eyebrow>
          {lines.length === 0 ? <p className="mt-2 text-body text-muted">Nothing fits yet. Try a higher budget.</p> : (
            <ul className="mt-1 divide-y divide-line-soft">
              {lines.map((l, i) => (
                <li key={l.product.id} className="flex items-center gap-3 py-2.5">
                  <Thumb src={l.product.images[0]} alt="" className="h-11 w-11 rounded-btn" />
                  <div className="min-w-0 flex-1">
                    <p className="text-body font-semibold">{l.product.name} <span className="text-caption font-normal text-muted">· {l.product.unit_label}</span></p>
                    {l.reason ? <p className="text-small text-muted">{l.reason}</p> : null}
                    {l.product.available <= 0 ? <p className="text-small text-danger-ink">Out of stock right now</p> : null}
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-btn bg-primary text-on-primary">
                    <button type="button" className="h-8 w-8 cursor-pointer font-bold" aria-label={`One less ${l.product.name}`} onClick={() => setQty(i, l.quantity - 1)}>−</button>
                    <span className="w-5 text-center text-caption font-extrabold" aria-live="polite">{l.quantity}</span>
                    <button type="button" className="h-8 w-8 cursor-pointer font-bold" aria-label={`One more ${l.product.name}`} onClick={() => setQty(i, l.quantity + 1)}>+</button>
                  </span>
                  <span className="w-20 text-right text-body font-extrabold">{formatInr(l.product.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
          )}
          {leftOut.length ? <p className="mt-2 text-small text-muted">Left out: {leftOut.map((x) => `${x.label} (${x.why.toLowerCase()})`).join(", ")}</p> : null}
          <div className="mt-3 border-t border-line-soft pt-3">
            <p className="flex justify-between text-body font-extrabold"><span>Month&apos;s total</span><span>{formatInr(total)}{budget ? <span className="text-caption font-normal text-muted"> of {formatInr(budgetPaise)}</span> : null}</span></p>
            {budgetPaise > 0 && lines.length ? (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
                <div className={`h-full rounded-full ${total <= budgetPaise ? "bg-primary" : "bg-gold"}`} style={{ width: `${Math.min(100, Math.round((total / budgetPaise) * 100))}%` }} />
              </div>
            ) : null}
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <Button disabled={!lines.length} onClick={addAll}>Add all to cart</Button>
            <Button variant="secondary" disabled={!lines.length || !budget} loading={save.isPending} onClick={() => save.mutate()}>Save this list</Button>
          </div>
        </section>
      ) : null}
      <BackToTop />
    </div>
  );
}

export default function PlanPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/account/plan");
  }, [status, router]);
  return <StoreGate>{(storeId) => <Plan storeId={storeId} />}</StoreGate>;
}
