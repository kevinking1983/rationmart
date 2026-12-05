"use client";

import Link from "next/link";

import { BasketSuggestions } from "@/components/cart/BasketSuggestions";
import { ProductImage } from "@/components/catalog/ProductCard";
import { Button } from "@/components/ui";
import { selectSubtotal, useCart, useCartLines } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { cartIssuesBlock, cartLineCutText, cartLineIssueText, deliveryPromise, honestPromise, openingSoonLine, storeIdOf } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useDialog } from "@/lib/dialog";
// checkout build (point 26): the busy rule re-checked while the cart shows; checkout made ready early.
import { useCartBusy, usePrefetchCheckout } from "@/lib/checkoutReady";
import { word } from "@ration/shared/src/words";

export function CartDrawer() {
  const { open, setOpen, increment, decrement, remove } = useCart();
  const atStore = useCart((s) => !!storeIdOf(s.storeId));
  const lines = useCartLines();
  const subtotal = useCart(selectSubtotal);
  const store = useLocation((s) => s.store);
  const section = useLocation((s) => s.section);
  // Honest while Opening soon (waitlist build).
  const soon = useLocation((s) => s.openingSoon);
  const box = useDialog<HTMLElement>(open, () => setOpen(false));
  const busy = useCartBusy(lines.length, open);
  usePrefetchCheckout(lines.length, open);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-overlay" onClick={() => setOpen(false)}>
      <aside ref={box} tabIndex={-1} className="flex h-full w-full max-w-md flex-col bg-page shadow-xl outline-none" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={word("common.cart")}>
        <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3">
          <h2 className="text-heading font-extrabold">{word("cart.yourCart")}</h2>
          <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2 py-1 text-muted hover:bg-sunken" aria-label={word("cart.closeCart")}>✕</button>
        </div>
        {lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-section font-extrabold">{word("common.yourCartIsEmpty")}</p>
            <p className="text-sm text-muted">{soon?.on ? word("cart.lookAroundAndAddWhat", { soon: openingSoonLine(soon) }) : word("cart.addFreshGroceriesAnd")}</p>
            <Button onClick={() => setOpen(false)}>{word("common.startShopping")}</Button>
          </div>
        ) : (
          <>
            {store ? <p className="mx-3 mt-3 rounded-box bg-mint px-4 py-3 text-label font-bold text-primary-ink">{honestPromise(soon, `${deliveryPromise(section, store)} from ${store.name}`)}</p> : null}
            <ul className="m-3 flex-1 divide-y divide-line-soft overflow-y-auto rounded-tile border border-line bg-card px-4">
              {lines.map((l) => (
                <li key={l.productId} className="flex items-center gap-3 py-3">
                  <ProductImage uri={l.image} alt={l.name} size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-label font-semibold">{l.name}</p>
                    <p className="text-small text-muted">{l.unit_label}</p>
                    {/* customer build (R44): the store's stock cut this line down; say so. */}
                    {cartLineCutText(l) ? <p className="text-xs text-danger-ink" role="status">{cartLineCutText(l)}</p> : null}
                    <p className="text-label font-extrabold">{l.mrp > l.price ? <s className="mr-1.5 text-small font-normal text-muted">{formatInr(l.mrp * l.quantity)}</s> : null}{formatInr(l.price * l.quantity)}</p>
                  </div>
                  {l.available <= 0 ? (
                    // Out of stock at the store, or not sold there: kept, marked, until removed (0098).
                    <span className="flex max-w-[130px] flex-col items-end gap-1 text-right">
                      <span className="text-xs font-semibold text-danger-ink">{cartLineIssueText(l, atStore)}</span>
                      <button type="button" onClick={() => remove(l.productId)} className="text-sm font-semibold text-primary-ink" aria-label={word("common.removeFromTheCart", { name: l.name })}>{word("common.remove")}</button>
                    </span>
                  ) : (
                    <span className="inline-flex h-8 min-w-[84px] items-center justify-between rounded-[9px] bg-primary text-on-primary">
                      <button type="button" onClick={() => decrement(l.productId)} className="h-full w-7 font-bold" aria-label={l.quantity === 1 ? word("common.removeFromTheCart", { name: l.name }) : word("common.removeOne", { name: l.name })}>{l.quantity === 1 ? "🗑" : "−"}</button>
                      <span className="text-sm font-bold">{l.quantity}</span>
                      <button type="button" onClick={() => increment(l.productId)} disabled={l.quantity >= l.available} className="h-full w-7 font-bold disabled:opacity-40" aria-label={word("common.addOneMore", { name: l.name })}>+</button>
                    </span>
                  )}
                </li>
              ))}
              {store ? <li className="list-none"><BasketSuggestions storeId={store.id} cartIds={lines.map((l) => l.productId)} /></li> : null}
            </ul>
            <div className="border-t border-line bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-muted">{word("cart.itemsTotal")}</span>
                <span className="text-section font-extrabold">{formatInr(subtotal)}</span>
              </div>
              {cartIssuesBlock(lines) ? <p className="mb-3 text-sm text-danger-ink" role="status">{cartIssuesBlock(lines)}</p> : null}
              {!store && section !== "b2b" ? <p className="mb-3 text-sm text-muted">{word("cart.youSetYourDelivery")}</p> : null}
              {/* Riders busy (or none online): the reason, and Checkout greyed until the next minute's answer opens it. */}
              {busy ? <p className="mb-3 text-sm font-semibold text-danger-ink" role="status">{busy}</p> : null}
              {busy ? (
                <span aria-disabled="true" className="block cursor-not-allowed rounded-xl bg-primary py-3 text-center font-extrabold text-on-primary opacity-50">
                  {word("common.goToCheckout")}
                </span>
              ) : (
                <Link href="/checkout" onClick={() => setOpen(false)} className="block rounded-xl bg-primary py-3 text-center font-extrabold text-on-primary hover:bg-primary-dark">
                  {word("common.goToCheckout")}
                </Link>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
