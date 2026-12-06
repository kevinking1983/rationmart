"use client";

import { cartLineCutText, cartLineIssueText, type Coupon, type Product, type Section, type ServingStore } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { AddButton, ProductImage } from "@/components/catalog/ProductCard";
import { Button, Chip, TextField } from "@/components/ui";
import { catalogApi, dishesApi, uspApi } from "@/lib/api";
import { MAX_PER_LINE, useCart, type CartLine } from "@/stores/cart";

import { INSTRUCTIONS, type Instruction } from "./checkoutRules";
import { word } from "@ration/shared/src/words";

// w-account build: the pieces of checkout (mockup screen 5, "Cart and checkout"). Fixed rules only:
// replacements are the same shelf and size at the store, "Don't forget" is basket_suggestions, the
// dish card is the recipe book matched to the customer's orders. Nothing is added unless tapped.

const box = "rounded-box border border-line bg-card";

/**
 * "Free delivery unlocked" with the promise, or how much more brings free delivery (and how far
 * along). deliveryFee is the bill's: 0 when a free-delivery coupon is on, which unlocks it too.
 */
export function FreeDeliveryBar({ store, section, subtotal, items, promise, deliveryFee }: { store: Pick<ServingStore, "delivery_fee" | "free_delivery_above"> | null; section: Section; subtotal: number; items: number; promise: string | null; deliveryFee?: number }) {
  if (!store || section === "b2b") return null;
  const count = `${items} ${items === 1 ? "item" : "items"}`;
  const free = store.delivery_fee === 0 || subtotal >= store.free_delivery_above || deliveryFee === 0;
  const left = Math.max(0, store.free_delivery_above - subtotal);
  const pct = store.free_delivery_above > 0 ? Math.min(100, Math.round((subtotal / store.free_delivery_above) * 100)) : 100;
  return (
    <div className="flex items-center gap-3 rounded-box bg-mint p-4">
      <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${free ? "bg-primary text-on-primary" : "bg-card text-primary-ink"}`}>{free ? "✓" : "🚚"}</span>
      <div className="min-w-0 flex-1">
        <p className="text-card-title font-extrabold text-ink">{free ? word("common.freeDeliveryUnlocked") : word("checkout.addMoreForFree", { left: formatInr(left) })}</p>
        {free ? <p className="text-caption text-muted">{[promise, count].filter(Boolean).join(" · ")}</p> : (
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-card" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={word("checkout.towardsFreeDelivery")}>
            <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

function Stepper({ line }: { line: CartLine }) {
  const { increment, decrement } = useCart();
  return (
    <span className="inline-flex h-8 min-w-[84px] items-center justify-between rounded-[9px] bg-primary text-on-primary">
      <button type="button" onClick={() => decrement(line.productId)} className="h-full w-7 cursor-pointer font-extrabold" aria-label={line.quantity === 1 ? word("common.removeFromTheCart", { name: line.name }) : word("common.removeOne", { name: line.name })}>−</button>
      <span className="text-label font-extrabold" aria-label={word("checkout.inTheCart", { quantity: line.quantity })}>{line.quantity}</span>
      <button type="button" onClick={() => increment(line.productId)} disabled={line.quantity >= Math.min(line.available, MAX_PER_LINE)} className="h-full w-7 cursor-pointer font-extrabold disabled:opacity-40" aria-label={word("checkout.addOne", { name: line.name })}>+</button>
    </span>
  );
}

/** "Pick a replacement, or leave it": small boxes from the same shelf and size at the store (never "Swap for X"). */
function Replacements({ storeId, productId }: { storeId: string; productId: string }) {
  const similar = useQuery({ queryKey: ["similar", storeId, productId], queryFn: () => catalogApi.similar(storeId, productId), staleTime: 5 * 60_000 });
  const list = (similar.data ?? []).filter((p) => p.available > 0).slice(0, 6);
  if (!list.length) return null;
  return (
    <div className="mt-2">
      <p className="text-label font-extrabold text-ink">{word("common.pickAReplacementOr")}</p>
      <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
        {list.map((p) => (
          <div key={p.id} className="w-32 shrink-0 rounded-card border border-line bg-card p-2">
            <div className="relative aspect-square overflow-hidden rounded-lg"><ProductImage uri={p.images[0]} alt={p.name} fill /></div>
            <p className="mt-1 line-clamp-2 text-caption font-semibold leading-tight">{p.name}</p>
            <p className="mt-0.5 text-label font-extrabold">{formatInr(p.price)} <span className="text-small font-normal text-muted">{p.unit_label}</span></p>
            <div className="mt-1"><AddButton product={p} compact /></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The cart's lines: photo, name and size, stepper, MRP struck; a line the store can't sell offers replacements or Remove. */
export function CartLines({ lines, storeId, atStore }: { lines: CartLine[]; storeId: string | null; atStore: boolean }) {
  const remove = useCart((s) => s.remove);
  return (
    <ul className={`${box} divide-y divide-line-soft px-4`} aria-label={word("checkout.itemsInYourCart")}>
      {lines.map((l) => (
        <li key={l.productId} className="py-3">
          <div className="flex items-center gap-3">
            <ProductImage uri={l.image} alt={l.name} size={56} className={l.available <= 0 ? "opacity-60 grayscale" : ""} />
            <div className="min-w-0 flex-1">
              <p className={`line-clamp-2 text-label font-semibold ${l.available <= 0 ? "text-muted" : "text-ink"}`}>{l.name}</p>
              <p className="text-small text-muted">{l.unit_label}</p>
              {l.available <= 0 ? <p className="text-small font-extrabold text-danger-ink">{cartLineIssueText(l, atStore)}</p> : null}
              {/* customer build (R44): the store's stock cut this line down; say so. */}
              {cartLineCutText(l) ? <p className="text-small text-danger-ink" role="status">{cartLineCutText(l)}</p> : null}
            </div>
            {l.available <= 0 ? (
              <button type="button" onClick={() => remove(l.productId)} className="cursor-pointer text-label font-extrabold text-muted hover:text-ink" aria-label={word("common.removeFromTheCart", { name: l.name })}>{word("common.remove")}</button>
            ) : (
              <div className="flex flex-col items-end gap-1">
                <Stepper line={l} />
                <p className="text-label font-extrabold">{l.mrp > l.price ? <s className="mr-1 text-small font-normal text-muted">{formatInr(l.mrp * l.quantity)}</s> : null}{formatInr(l.price * l.quantity)}</p>
              </div>
            )}
          </div>
          {l.available <= 0 && storeId && atStore ? <Replacements storeId={storeId} productId={l.productId} /> : null}
        </li>
      ))}
    </ul>
  );
}

/** "Making sambar? You're 2 items away": the closest dish from the recipe book (login only; hidden when none is close). */
export function CloseDish({ storeId, cartIds }: { storeId: string; cartIds: string[] }) {
  const add = useCart((s) => s.add);
  const dish = useQuery({ queryKey: ["dishes-close", storeId], queryFn: () => dishesApi.closeTo(storeId, 3), staleTime: 5 * 60_000 });
  // The first dish whose missing items aren't all in the cart already.
  const d = (dish.data ?? []).find((x) => x.need.length > 0 && x.need.some((n) => !cartIds.includes(n.product_id)));
  const addAll = useMutation({
    mutationFn: async () => {
      const need = d!.need.filter((n) => !cartIds.includes(n.product_id));
      const products = await catalogApi.byIds(storeId, need.map((n) => n.product_id));
      for (const n of need) {
        const p = products.find((x) => x.id === n.product_id);
        if (!p || p.available <= 0) continue;
        for (let i = 0; i < Math.max(1, n.quantity); i++) add(p, storeId, { from: "dish", dish: d!.name }); // search build (0191)
      }
    },
  });
  if (!d) return null;
  const need = d.need.filter((n) => !cartIds.includes(n.product_id));
  const total = need.reduce((s, n) => s + n.line_total, 0);
  return (
    <div className="flex items-center gap-3 rounded-box bg-cream p-4">
      <ProductImage uri={d.photo_url} alt={d.name} size={56} />
      <div className="min-w-0 flex-1">
        <p className="text-card-title font-extrabold leading-snug text-ink">{word("common.making")}{d.name.toLowerCase()}{word("common.tonight")}</p>
        <p className="text-caption text-muted">{need.map((n) => n.label).join(" and ")}{word("checkout.go")}{need.length === 1 ? word("checkout.es") : ""}{word("common.wellWithIt")}</p>
      </div>
      <Button size="sm" variant="secondary" loading={addAll.isPending} onClick={() => addAll.mutate()} aria-label={word("common.addFor", { value: need.map((n) => n.label).join(" and "), total: formatInr(total) })}>{word("common.add6")}{formatInr(total)}</Button>
    </div>
  );
}

/** "Don't forget": things often added with these, as a grid of small boxes (whole rows of three, at least one row). */
export function DontForget({ storeId, cartIds }: { storeId: string; cartIds: string[] }) {
  const key = [...cartIds].sort().join(",");
  const list = useQuery({
    queryKey: ["basket-suggestions", storeId, key],
    queryFn: async () => {
      const suggestions = await uspApi.basket(storeId, cartIds, 6);
      const products = await catalogApi.byIds(storeId, suggestions.map((s) => s.product_id));
      return suggestions.map((s) => products.find((p) => p.id === s.product_id)).filter((p): p is Product => !!p && p.available > 0 && !cartIds.includes(p.id));
    },
    staleTime: 60_000,
  });
  const items = list.data ?? [];
  const shown = items.slice(0, Math.floor(items.length / 3) * 3);
  if (shown.length < 3) return null;
  return (
    <section className={`${box} p-4`} aria-labelledby="dont-forget">
      <h2 id="dont-forget" className="text-section font-extrabold">{word("common.goesWellWithYour")}</h2>
      <p className="text-caption text-muted">{word("common.oftenPickedTogetherHere")}</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {shown.map((p) => (
          <div key={p.id} className="min-w-0 rounded-card border border-line bg-card p-2">
            <div className="relative aspect-square overflow-hidden rounded-lg"><ProductImage uri={p.images[0]} alt={p.name} fill /></div>
            <p className="mt-1 line-clamp-2 min-h-[2.2em] text-caption font-semibold leading-tight">{p.name} {p.unit_label}</p>
            <div className="mt-1 flex items-center justify-between gap-1">
              <span className="text-label font-extrabold">{formatInr(p.price)}</span>
              <AddButton product={p} compact />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Offers and coupons: the ones that fit this store and customer, tap to apply; a private code typed in. */
export function Coupons({ coupons, applied, error, onApply, onRemove, onCode }: {
  coupons: Coupon[];
  applied: string | null;
  error: string | null;
  onApply: (code: string) => void;
  onRemove: () => void;
  onCode: (code: string) => Promise<boolean>;
}) {
  const [typing, setTyping] = useState(false);
  const [code, setCode] = useState("");
  const [bad, setBad] = useState<string | null>(null);
  return (
    <section className={`${box} p-4`} aria-labelledby="offers">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="offers" className="text-card-title font-extrabold">{word("common.offersAndCoupons")}</h2>
          <p className="text-caption text-muted">{applied ? word("checkout.isApplied", { applied }) : coupons.length ? word("checkout.thisCart", { coupons: coupons.length, value: coupons.length === 1 ? word("common.couponFits") : word("common.couponsFit") }) : word("checkout.haveACouponCode")}</p>
        </div>
        {applied ? <button type="button" className="cursor-pointer text-label font-extrabold text-primary-ink hover:underline" onClick={onRemove}>{word("common.remove")}</button>
          : <button type="button" className="cursor-pointer text-label font-extrabold text-primary-ink hover:underline" onClick={() => setTyping((t) => !t)}>{typing ? word("common.close") : word("checkout.enterACode")}</button>}
      </div>
      {coupons.length ? (
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {coupons.map((c) => (
            <Chip key={c.id} selected={applied === c.code} onClick={() => (applied === c.code ? onRemove() : onApply(c.code))} className="shrink-0">
              <b>{c.code}</b> · {c.title}
            </Chip>
          ))}
        </div>
      ) : null}
      {typing && !applied ? (
        <form className="mt-3 flex gap-2" onSubmit={async (e) => { e.preventDefault(); setBad(null); if (!(await onCode(code.trim().toUpperCase()))) setBad("That coupon code isn't valid here."); else { setTyping(false); setCode(""); } }}>
          <div className="flex-1"><TextField name="coupon" aria-label={word("common.couponCode")} placeholder={word("common.enterCouponCode")} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} error={bad} /></div>
          <Button type="submit" variant="secondary" disabled={!code.trim()}>{word("common.apply")}</Button>
        </form>
      ) : null}
      {error ? <p className="mt-2 text-caption text-danger-ink">{error}</p> : null}
    </section>
  );
}

export { INSTRUCTIONS, orderNote, type Instruction } from "./checkoutRules";

/**
 * The delivery instructions. checkout build (0176, point 127): `save` with a saved address: the note
 * and tiles came from it (fromAddress), and "Save for next time at this address" when they differ.
 */
export function DeliveryInstructions({ ticked, onToggle, typed, onType, save }: {
  ticked: readonly Instruction[]; onToggle: (i: Instruction) => void; typed: string; onType: (t: string) => void;
  save?: { fromAddress: boolean; show: boolean; on: boolean; onChange: (on: boolean) => void };
}) {
  return (
    <section className={`${box} p-4`} aria-labelledby="instructions">
      <h2 id="instructions" className="text-section font-extrabold">{word("common.deliveryInstructions")}</h2>
      <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 lg:mx-0 lg:grid lg:grid-cols-2 lg:overflow-visible lg:px-0">
        {INSTRUCTIONS.map((i) => {
          const on = ticked.includes(i);
          return (
            <button key={i} type="button" role="checkbox" aria-checked={on} onClick={() => onToggle(i)}
              className={`flex w-32 shrink-0 cursor-pointer flex-col items-start gap-2 rounded-card border-[1.5px] p-3 text-left lg:w-auto ${on ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
              <span aria-hidden className={`grid h-5 w-5 place-items-center rounded-[5px] border-[1.5px] text-small font-black ${on ? "border-transparent bg-primary text-on-primary" : "border-muted"}`}>{on ? "✓" : ""}</span>
              <span className="text-label font-bold text-ink">{i}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3">
        <TextField name="note" aria-label={word("checkout.anythingElseForThe")} placeholder={word("checkout.anythingElseEG")} value={typed} onChange={(e) => onType(e.target.value)} maxLength={160} />
      </div>
      {save?.fromAddress ? <p className="mt-2 text-caption text-muted">{word("common.savedWithThisAddress")}</p> : null}
      {save?.show ? (
        <label className="mt-2 flex cursor-pointer items-center gap-2 text-caption text-ink">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={save.on} onChange={(e) => save.onChange(e.target.checked)} />
          {word("common.saveForNextTime")}
        </label>
      ) : null}
    </section>
  );
}

const TIPS = [1000, 2000, 3000];

/** "Thank your delivery partner": ₹10 / ₹20 / ₹30 / Other; the whole tip goes to them (true since 0060). Tap again to take it off. */
export function TipCard({ tip, onTip, max }: { tip: number; onTip: (paise: number) => void; max: number }) {
  const [other, setOther] = useState(false);
  const [typed, setTyped] = useState("");
  const custom = tip > 0 && !TIPS.includes(tip);
  return (
    <section className={`${box} p-4`} aria-labelledby="tip">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="tip" className="text-section font-extrabold">{word("common.thankYourDeliveryPartner")}</h2>
          <p className="text-caption text-muted">{word("common.yourWholeTipGoes")}</p>
        </div>
        <span aria-hidden className="grid h-10 w-10 place-items-center rounded-full bg-cream text-heading">🛵</span>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label={word("common.tip")}>
        {TIPS.map((t) => (
          <button key={t} type="button" aria-pressed={tip === t} onClick={() => { setOther(false); onTip(tip === t ? 0 : t); }}
            className={`h-11 cursor-pointer rounded-btn border-[1.5px] text-label font-extrabold ${tip === t ? "border-primary-ink bg-mint text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}>{formatInr(t)}</button>
        ))}
        <button type="button" aria-pressed={other || custom} onClick={() => setOther((o) => !o)}
          className={`h-11 cursor-pointer rounded-btn border-[1.5px] text-label font-extrabold ${other || custom ? "border-primary-ink bg-mint text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}>{custom ? formatInr(tip) : word("common.other")}</button>
      </div>
      {other ? (
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const r = Math.round(Number(typed)); if (r > 0) { onTip(Math.min(r * 100, max)); setOther(false); } }}>
          <div className="flex-1"><TextField name="tip" aria-label={word("checkout.tipInRupees")} prefix="₹" inputMode="numeric" maxLength={3} placeholder={word("checkout.upTo", { value: max / 100 })} value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} /></div>
          <Button type="submit" variant="secondary" disabled={!typed}>{word("checkout.addTip")}</Button>
          {tip > 0 ? <Button type="button" variant="ghost" onClick={() => { onTip(0); setOther(false); setTyped(""); }}>{word("checkout.noTip")}</Button> : null}
        </form>
      ) : null}
    </section>
  );
}

/** "Cancelling and refunds" in plain words (the same rules the order page and the policy state). */
export function RefundsNote() {
  return (
    <section className={`${box} p-4`} aria-labelledby="refunds">
      <h2 id="refunds" className="text-card-title font-extrabold">{word("common.cancellingAndRefunds")}</h2>
      <p className="mt-1 text-caption text-muted">
        {word("checkout.yourOrderGoesTo")}
      </p>
    </section>
  );
}

