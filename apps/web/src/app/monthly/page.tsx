"use client";

import { storeIdOf, type Product } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop } from "@/components/home/ending";
import { Eyebrow, Thumb } from "@/components/home/parts";
import { Button, Spinner, Tag } from "@/components/ui";
import { catalogApi, notifierApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";

type Line = { product: Product; quantity: number; similarFor: string | null };

const dayText = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const card = "rounded-[20px] border border-line bg-card p-4";

/**
 * notify build (0143): the smart monthly list (what the month's message and For you's "Take a look"
 * open): the customer's usual items and amounts, leaving out what they bought recently, a "similar"
 * item where theirs is out of stock, within their monthly budget, seasonal extras apart, the total.
 * Fixed rules, not AI: nothing reaches the cart until they approve it.
 */
function Monthly({ storeId }: { storeId: string }) {
  const router = useRouter();
  const add = useCart((s) => s.add);
  const section = useLocation((s) => s.section);
  const store = storeIdOf(storeId);
  const list = useQuery({ queryKey: ["monthly-smart", store, section], queryFn: () => notifierApi.monthlyList(store!, section), enabled: !!store });
  const d = list.data;
  const ids = useMemo(() => (d ? [...new Set([...d.lines, ...d.extras, ...d.left_out, ...d.over_budget].map((l) => l.product_id))] : []), [d]);
  const products = useQuery({ queryKey: ["monthly-smart-products", store, ids.join(",")], queryFn: () => catalogApi.byIds(store!, ids), enabled: !!store && ids.length > 0 });
  const byId = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  // The list as the database made it; the customer's changes are kept on top until the list changes.
  const base = useMemo<Line[] | null>(() => {
    if (!d || !products.data) return null;
    return d.lines.flatMap((l) => {
      const p = byId.get(l.product_id);
      return p ? [{ product: p, quantity: l.quantity, similarFor: l.similar_for ? `${l.similar_for.name} ${l.similar_for.unit_label}` : null }] : [];
    });
  }, [d, products.data, byId]);
  const [edit, setEdit] = useState<{ base: Line[] | null; lines: Line[]; added: string[] } | null>(null);
  const mine = edit && edit.base === base ? edit : null;
  const lines = mine ? mine.lines : base;
  const added = mine ? mine.added : [];
  const setLines = (next: Line[]) => setEdit({ base, lines: next, added });
  const [note, setNote] = useState<string | null>(null);

  if (!store) {
    return (
      <section className={`${card} mt-5`}>
        <h1 className="text-section font-extrabold">Set your delivery location</h1>
        <p className="text-caption text-muted">The list uses today&apos;s prices and stock at the store that delivers to you.</p>
      </section>
    );
  }
  if (list.isLoading || (ids.length > 0 && products.isLoading)) return <div className="py-20 text-center"><Spinner /></div>;
  if (list.isError) {
    return (
      <section className={`${card} mt-5`}>
        <p className="text-body text-muted">Could not load the list. Check your internet connection.</p>
        <Button variant="secondary" className="mt-3" onClick={() => void list.refetch()}>Try again</Button>
      </section>
    );
  }

  const putBack = (productId: string, quantity = 1) => {
    const p = byId.get(productId);
    if (!p || !lines) return;
    setEdit({ base, lines: [...lines, { product: p, quantity, similarFor: null }], added: [...added, productId] });
  };
  const setQty = (i: number, q: number) => setLines((lines ?? []).flatMap((l, j) => (j !== i ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, MAX_PER_LINE) }])));
  const total = (lines ?? []).reduce((n, l) => n + l.product.price * l.quantity, 0);
  const approve = () => {
    let n = 0;
    for (const l of lines ?? []) {
      const times = Math.min(l.quantity, MAX_PER_LINE, l.product.available);
      for (let i = 0; i < times; i++) add(l.product, storeId);
      if (times > 0) n += 1;
    }
    if (!n) return setNote("Those aren't in stock here right now.");
    router.push("/checkout");
  };
  const shown = <T extends { product_id: string }>(arr: T[]) => arr.filter((x) => !added.includes(x.product_id));

  if (!d || (!lines?.length && !d.left_out.length && !d.over_budget.length)) {
    return (
      <section className="mt-5 rounded-[20px] bg-mint p-4">
        <Eyebrow tone="primary">Your monthly list</Eyebrow>
        <h1 className="mt-0.5 text-section font-extrabold">A month of staples, in one list</h1>
        <p className="text-caption text-muted">Tell us your budget and how many eat at home. We suggest the staples; you choose what stays.</p>
        <Link href="/account/plan" className="mt-3 inline-flex h-10 items-center rounded-btn bg-primary px-4 text-label font-extrabold text-on-primary">Make my list</Link>
      </section>
    );
  }

  return (
    <div className="space-y-3.5 py-5 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
      <section className={card} aria-labelledby="monthly-title">
        <Eyebrow>The monthly list · {d.month.split(" ")[0]}</Eyebrow>
        <h1 id="monthly-title" className="mt-0.5 text-section font-extrabold">{lines?.length ?? 0} {(lines?.length ?? 0) === 1 ? "item" : "items"} · {formatInr(total)}</h1>
        <p className="text-caption text-muted">
          {d.budget ? (total <= d.budget ? `Fits your monthly budget of ${formatInr(d.budget)}. ` : `A little over your monthly budget of ${formatInr(d.budget)}. `) : ""}
          Change any amount; remove anything.
        </p>
        <ul className="mt-2 divide-y divide-line-soft">
          {(lines ?? []).map((l, i) => (
            <li key={l.product.id} className="flex items-center gap-3 py-2.5">
              <Thumb src={l.product.images[0]} alt="" className="h-11 w-11 rounded-btn" />
              <div className="min-w-0 flex-1">
                <p className="text-body font-semibold">{l.product.name} <span className="text-caption font-normal text-muted">· {l.product.unit_label} · {formatInr(l.product.price)}</span></p>
                {l.similarFor ? <p className="mt-0.5 flex items-center gap-1.5 text-small text-muted"><Tag label="Similar" tone="cream" /> for {l.similarFor}, out of stock</p> : null}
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
        <p className="mt-2 flex justify-between border-t border-line pt-3 text-card-title font-extrabold"><span>Total</span><span>{formatInr(total)}</span></p>
        {note ? <p className="mt-2 text-caption font-semibold text-mint-ink" role="status">{note}</p> : null}
        <div className="mt-3.5 flex flex-wrap gap-2">
          <Button disabled={!lines?.length} onClick={approve}>Approve and add to cart</Button>
          <Link href={`/account/plan`} className="inline-flex h-10 items-center rounded-btn border-[1.5px] border-primary-ink px-4 text-label font-extrabold text-primary-ink hover:bg-mint">Edit</Link>
        </div>
        <p className="mt-2 text-small text-muted">The list is yours: nothing is added, swapped or paid without your tap.</p>
      </section>

      <div className="space-y-3.5">
        {shown(d.left_out).length ? (
          <section className={card} aria-label="Left out this month">
            <Eyebrow>Left out this month</Eyebrow>
            <ul className="mt-1.5 space-y-2">
              {shown(d.left_out).map((x) => (
                <li key={x.product_id} className="flex items-center justify-between gap-3 text-body">
                  <span>{x.name} {x.unit_label}{x.bought_at ? `, bought on ${dayText(x.bought_at)}` : ""}</span>
                  {byId.get(x.product_id) ? <Button size="sm" variant="secondary" onClick={() => putBack(x.product_id, x.quantity ?? 1)}>Add back</Button> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {shown(d.over_budget).length ? (
          <section className={card} aria-label="Over the budget">
            <Eyebrow>Over the budget</Eyebrow>
            <ul className="mt-1.5 space-y-2">
              {shown(d.over_budget).map((x) => (
                <li key={x.product_id} className="flex items-center justify-between gap-3 text-body">
                  <span>{x.name} {x.unit_label}</span>
                  {byId.get(x.product_id) ? <Button size="sm" variant="secondary" onClick={() => putBack(x.product_id, x.quantity ?? 1)}>Add back</Button> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {d.unavailable.length ? (
          <section className={card} aria-label="Not in stock now">
            <Eyebrow>Not in stock now</Eyebrow>
            <p className="mt-1 text-body text-muted">{d.unavailable.map((x) => `${x.name} ${x.unit_label}`).join(", ")}</p>
          </section>
        ) : null}
        {shown(d.extras).some((x) => byId.get(x.product_id)) ? (
          <section className="rounded-[20px] bg-cream p-4" aria-label="Seasonal extras">
            <Eyebrow tone="gold">{d.extras[0].why} extras · not in the total</Eyebrow>
            <ul className="mt-1.5 space-y-2">
              {shown(d.extras).flatMap((x) => {
                const p = byId.get(x.product_id);
                return p ? [(
                  <li key={x.product_id} className="flex items-center justify-between gap-3 text-body">
                    <span>{p.name} {p.unit_label} · {formatInr(p.price)}</span>
                    <Button size="sm" variant="secondary" onClick={() => putBack(x.product_id, x.quantity)}>Add</Button>
                  </li>
                )] : [];
              })}
            </ul>
          </section>
        ) : null}
      </div>
      <BackToTop />
    </div>
  );
}

export default function MonthlyPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status === "signed_out") router.replace(`/login?next=${encodeURIComponent("/monthly")}`);
  }, [status, router]);
  return <StoreGate>{(storeId) => <Monthly storeId={storeId} />}</StoreGate>;
}
