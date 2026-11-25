"use client";

import { GSTIN_PATTERN, OrderError, cartIssuesBlock, cartLineIssueText, codBlockedText, PAYMENT_FAILED_MESSAGE, PaymentFailedError, closedNotice, deliveryPromise, describeOrderError, formatSlot, priceChangedTotal, ridersPaused, settlePayment, shopOrderPromise, slotLabel, walletSplit, type PlaceOrderResult } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { StoreClosedNotice } from "@/components/catalog/StoreGate";
import { useLocationModal } from "@/components/location/LocationModal";
import { ProductImage } from "@/components/catalog/ProductCard";
import { BillRows } from "@/components/checkout/BillRows";
import { Button, Card, TextField } from "@/components/ui";
import { InviteOnlyNotice, useSectionStatus } from "@/components/sections/sections";
import { SubstitutionChoice } from "@/components/preferences/SubstitutionChoice";
import { analytics } from "@/lib/analytics";
import { b2bApi, catalogApi, couponsApi, ordersApi, queryKeys, sectionsApi } from "@/lib/api";
import { useMyDues } from "@/lib/door";
import { openCheckout, usePaymentOptions } from "@/lib/payments";
import { useAuth } from "@/stores/auth";
import { useCart, useCartLines } from "@/stores/cart";
import { useCatalogSource, useLocation } from "@/stores/location";
import { computeB2bBill, computeBill, formatInr, type PaymentMethod } from "@ration/shared";

/** UPI first; cards and netbanking under "More ways to pay". The RATION wallet is a switch on top (0089). */
type PayChoice = "upi" | "card" | "netbanking" | "cod";
const ONLINE: PayChoice[] = ["upi", "card", "netbanking"];
const TIPS = [0, 1000, 2000, 3000];
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export default function CheckoutPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const lines = useCartLines();
  const { couponCode, tip, setCoupon, setTip, clear, increment, decrement, remove, priceAt } = useCart();
  const { location, store, status, section } = useLocation();
  const sectionStatus = useSectionStatus(section);
  // Opening the cart with items goes to the demand report (checkouts that never became an order).
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current || !lines.length) return;
    viewed.current = true;
    analytics.track({
      event: "checkout_view", section, store_id: store?.id ?? null, quantity: lines.length,
      payload: { lines: lines.slice(0, 40).map((l) => ({ product_id: l.productId, quantity: l.quantity, available: l.available })) },
    });
  }, [lines, section, store?.id]);
  const openLocation = useLocationModal((s) => s.open);
  const authStatus = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  // Online payment only when the server has a gateway's keys (payment-options), never from the build.
  const paymentOptions = usePaymentOptions();
  const onlineOk = paymentOptions.online;
  // The assistant may have opened checkout with the method the customer said; they still choose and pay.
  const [chosenPay, setPay] = useState<PayChoice | null>(() => {
    const asked = useCart.getState().prefillPay;
    return asked === "online" ? "upi" : asked === "ration_wallet" ? null : asked;
  });
  // The RATION wallet pays what it can (on unless the customer turns it off); the rest by the method chosen below.
  const [walletOff, setWalletOff] = useState(false);
  const [moreWays, setMoreWays] = useState(false);
  useEffect(() => {
    if (useCart.getState().prefillPay) useCart.getState().setPrefillPay(null);
  }, []);
  const [couponInput, setCouponInput] = useState(couponCode ?? "");
  const [note, setNote] = useState("");
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());

  useEffect(() => {
    if (authStatus === "signed_out") router.replace("/login?next=/checkout");
  }, [authStatus, router]);

  // The coupons offered here (store, area and customer targeting, 0087); a private code the customer
  // typed is looked up on its own (it is never listed).
  const coupons = useQuery({ queryKey: [...queryKeys.coupons, store?.id ?? ""], queryFn: () => couponsApi.list(store?.id ?? null) });
  const listed = useMemo(() => coupons.data?.find((c) => c.code.toUpperCase() === (couponCode ?? "").toUpperCase()) ?? null, [coupons.data, couponCode]);
  const typed = useQuery({
    queryKey: ["coupon-code", couponCode, store?.id ?? ""],
    queryFn: () => couponsApi.lookup(couponCode ?? "", store?.id ?? null),
    enabled: !!couponCode && coupons.isSuccess && !listed,
  });
  const coupon = listed ?? typed.data ?? null;
  // B2B: the shop's prices plus its delivery fee; no coupon, tip or RATION fees.
  const b2b = section === "b2b";
  const bill = useMemo(() => {
    const fees = store ?? { min_order_amount: 0, delivery_fee: 0, free_delivery_above: 0 };
    return b2b ? computeB2bBill(lines, fees) : computeBill(lines, fees, coupon, tip);
  }, [b2b, lines, store, coupon, tip]);
  const business = useQuery({ queryKey: queryKeys.business(userId), queryFn: () => b2bApi.businessProfile(userId), enabled: b2b && !!userId });
  const [biz, setBiz] = useState({ name: "", gstin: "" });
  const saveBusiness = useMutation({
    mutationFn: () => {
      const gstin = biz.gstin.trim().toUpperCase();
      const name = biz.name.trim() || business.data?.business_name || "";
      if (name.length < 2) throw new Error("Enter your business name.");
      if (!GSTIN_PATTERN.test(gstin)) throw new Error("Enter your 15-character GSTIN (for example 29ABCDE1234F1Z5). B2B orders need one.");
      return b2bApi.saveBusinessProfile(userId, { business_name: name, gstin });
    },
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: queryKeys.business(userId) }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save"),
  });
  const b2bBlocked = b2b && (!business.data?.gstin || !!bill.coupon_error);
  // Saved carts keep the price from when an item was added; bring them up to date at the store (or,
  // before a location is set, the default list), which also moves the cart there (0098).
  const source = useCatalogSource();
  const productIds = useMemo(() => lines.map((l) => l.productId).sort().join(","), [lines]);
  const prices = useQuery({
    queryKey: ["cart-prices", source, productIds],
    queryFn: () => catalogApi.byIds(source!, productIds.split(",")),
    enabled: !!source && productIds.length > 0,
  });
  useEffect(() => {
    if (prices.data && source) priceAt(source, productIds.split(","), prices.data);
  }, [prices.data, priceAt, source, productIds]);
  // Items the store is out of or does not sell stay in the cart, marked, until removed.
  const issues = cartIssuesBlock(lines);
  // The total the server quoted after a PRICE_CHANGED refusal, valid until the customer edits the order.
  const orderShape = `${lines.map((l) => `${l.productId}:${l.quantity}`).join(",")}|${tip}|${couponCode ?? ""}`;
  const [quoted, setQuoted] = useState<{ total: number; shape: string } | null>(null);
  const payable = quoted?.shape === orderShape ? quoted.total : bill.total;
  // 2-day orders are delivered in a slot chosen here.
  const twoDay = section === "two_day";
  const slots = useQuery({ queryKey: queryKeys.slots(store?.id ?? ""), queryFn: () => sectionsApi.slots(store!.id), enabled: twoDay && !!store, staleTime: 30_000 });
  const addressId = location?.addressId ?? null;
  const wallet = profile?.wallet_balance ?? 0;
  // Console > Settings > Payment options (0087): which online methods and whether cash on delivery is offered.
  const methodOn = (m: PayChoice) => (ONLINE.includes(m) ? onlineOk && (b2b || paymentOptions.methods.includes(m as "upi" | "card" | "netbanking")) : m === "cod" ? b2b || paymentOptions.cod : true);
  const firstOnline: PayChoice = (paymentOptions.methods[0] as PayChoice | undefined) ?? "upi";
  // Nothing is offered, and nothing ticked, until the options are known: the placeholder (cash only)
  // used to tick "Cash on delivery" as the fallback, so a click on it changed nothing (a ticked radio
  // sends no change) and the real options then redrew the choice to UPI.
  const optionsLoading = paymentOptions.loading;
  const fallback: PayChoice | null = optionsLoading ? null : b2b ? (onlineOk ? "upi" : "cod") : onlineOk ? firstOnline : paymentOptions.cod ? "cod" : null;
  const picked: PayChoice | null = optionsLoading ? null : chosenPay && methodOn(chosenPay) && (!b2b || chosenPay === "upi" || chosenPay === "cod") ? chosenPay : fallback;
  // Open dues turn cash on delivery off (0073): online instead, where it is offered.
  const dues = useMyDues();
  const codOff = !!dues.data?.cod_blocked;
  const pay: PayChoice | null = picked === "cod" && codOff && onlineOk ? firstOnline : picked;
  // Wallet first (not for B2B orders, which are paid after the shop confirms them).
  const walletUsable = !b2b && wallet > 0;
  const split = walletSplit(payable, wallet, walletUsable && !walletOff);
  const method: PaymentMethod | null = split.covers ? "ration_wallet" : pay;
  const online = !split.covers && pay !== null && ONLINE.includes(pay);

  const place = useMutation({
    mutationFn: async (): Promise<{ orderId: string; paid: boolean }> => {
      if (!store || !addressId) throw new Error("Choose a saved delivery address first.");
      if (twoDay && !slot) throw new Error("Choose a delivery slot.");
      if (!method) throw new Error("Choose how to pay.");
      // Place order pressed: the Usage report's "started checkout" step.
      analytics.track({ event: "checkout_started", section, store_id: store.id, quantity: lines.length });
      const result: PlaceOrderResult = await ordersApi.place(
        { store_id: store.id, address_id: addressId, items: lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })), payment_method: method, coupon_code: b2b ? null : bill.coupon_code, tip: b2b ? 0 : tip, note: note.trim() || null, expected_total: payable, slot_start: twoDay ? slot : null, section, use_wallet: split.wallet > 0 && !split.covers },
        key.current,
      );
      if (result.checkout) {
        // The order exists now. Paid: done. Failed or cancelled: the server closed it (nothing was
        // taken) and the cart stays for another try. Not sure yet: never place it again from here;
        // the order page shows its payment state (audit X-H3).
        const sheet = await openCheckout(result.order_id, result.checkout);
        const outcome = await settlePayment(ordersApi, result.order_id, sheet);
        // The order closed: a wallet part went back to the wallet with it.
        if (outcome === "failed") throw new PaymentFailedError(result.wallet_paid ?? 0);
        return { orderId: result.order_id, paid: outcome === "paid" };
      }
      return { orderId: result.order_id, paid: true };
    },
    onSuccess: ({ orderId, paid }) => {
      // The Usage report's last step; sent now, as the page changes next.
      analytics.track({ event: "order_placed", section, store_id: store?.id ?? null, payload: { order_id: orderId } });
      void analytics.flush();
      clear();
      void qc.invalidateQueries({ queryKey: queryKeys.orders(userId) });
      void useAuth.getState().refreshProfile();
      router.replace(`/account/orders/${orderId}?${paid ? "placed=1" : "checking=1"}`);
    },
    onError: (e) => {
      // A payment that failed has its own code, so the Usage report can count failed payments.
      analytics.track({ event: "checkout_error", section, store_id: store?.id ?? null, payload: { code: e instanceof PaymentFailedError ? "PAYMENT_FAILED" : e instanceof OrderError ? e.code : "other" } });
      setError(e instanceof PaymentFailedError ? e.message || PAYMENT_FAILED_MESSAGE : describeOrderError(e));
      // A wallet part taken and given back, or a balance that changed: show the wallet as it is now.
      if (walletUsable) void useAuth.getState().refreshProfile();
      // Paused while riders are busy (0081): show it on the store too, which then looks again each minute.
      if (ridersPaused(e)) void useLocation.getState().refreshStore();
      const total = priceChangedTotal(e);
      if (total !== null) {
        setQuoted({ total, shape: orderShape });
        void prices.refetch();
      }
      // A new attempt is a new order only when this one was refused or closed. A lost answer keeps
      // the key, so trying again gets the same order back instead of a second one.
      if (e instanceof PaymentFailedError || (e instanceof OrderError && e.code !== "INTERNAL")) key.current = newKey();
    },
  });

  if (lines.length === 0) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-xl font-bold">Your cart is empty</h1>
        <Link href="/" className="mt-4 inline-block rounded-xl bg-primary px-4 py-2 font-semibold text-white">Start shopping</Link>
      </div>
    );
  }

  return (
    <div className="grid gap-6 py-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <h1 className="text-2xl font-bold">Checkout</h1>
        <Card>
          <h2 className="mb-2 font-semibold">{lines.length} {lines.length === 1 ? "item" : "items"}{store ? ` · ${deliveryPromise(section, store).toLowerCase()}` : ""}</h2>
          <ul className="divide-y divide-divider">
            {lines.map((l) => (
              <li key={l.productId} className="flex items-center gap-3 py-2">
                <ProductImage uri={l.image} alt={l.name} size={48} />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{l.name}</p><p className="text-xs text-muted">{l.unit_label}</p></div>
                {l.available <= 0 ? (
                  <span className="flex flex-col items-end text-right">
                    <span className="text-xs font-semibold text-danger">{cartLineIssueText(l, !!store)}</span>
                    <button type="button" className="text-sm font-semibold text-primary" onClick={() => remove(l.productId)} aria-label={`Remove ${l.name} from the cart`}>Remove</button>
                  </span>
                ) : (
                  <span className="inline-flex h-8 items-center rounded-lg bg-primary text-white"><button type="button" className="w-7" onClick={() => decrement(l.productId)} aria-label={`Remove one ${l.name}`}>−</button><span className="w-6 text-center text-sm font-bold">{l.quantity}</span><button type="button" className="w-7" onClick={() => increment(l.productId)} disabled={l.quantity >= l.available} aria-label={`Add one ${l.name}`}>+</button></span>
                )}
                <span className="w-20 text-right text-sm font-bold">{formatInr(l.price * l.quantity)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="font-semibold">Deliver to</h2>
          {addressId && location ? (
            <p className="mt-1 text-sm"><b className="capitalize">{location.label}</b> · <span className="text-muted">{location.line1}</span></p>
          ) : (
            <p className="mt-1 text-sm text-muted">{status === "unserviceable" ? "This location is not serviceable." : !location && !b2b ? "Add your delivery address. Your cart then moves to your nearest store, at its prices." : "Save an address with your house or flat number to continue."}</p>
          )}
          <Button variant="secondary" size="sm" className="mt-3" onClick={openLocation}>{addressId ? "Change" : "Add address"}</Button>
        </Card>

        {b2b ? (
          <Card>
            <h2 className="font-semibold">Your business</h2>
            {business.data?.gstin ? (
              <p className="mt-1 text-sm">{business.data.business_name} · GSTIN {business.data.gstin}</p>
            ) : (
              <>
                {business.data ? <p className="mt-1 text-sm">{business.data.business_name}: add your GSTIN to order from shops.</p> : null}
                <form className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); saveBusiness.mutate(); }}>
                  {business.data ? null : <TextField name="business_name" placeholder="Business name" value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} />}
                  <TextField name="gstin" placeholder="GSTIN" aria-label="GSTIN" value={biz.gstin} onChange={(e) => setBiz({ ...biz, gstin: e.target.value.toUpperCase() })} maxLength={15} />
                  <Button type="submit" variant="secondary" loading={saveBusiness.isPending}>Save</Button>
                </form>
                <p className="mt-1 text-xs text-muted">B2B orders are billed with GST, so the shop needs your GSTIN.</p>
              </>
            )}
            <p className="mt-2 text-xs text-muted">{shopOrderPromise(store)}</p>
          </Card>
        ) : null}

        {b2b ? null : <>
        <Card><SubstitutionChoice /></Card>
        <Card>
          <h2 className="font-semibold">Coupon</h2>
          <div className="mt-2 flex gap-2">
            <div className="flex-1"><TextField name="coupon" placeholder="Enter coupon code" value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase())} error={bill.coupon_error} /></div>
            <Button variant="secondary" onClick={async () => {
              if (couponCode) { setCoupon(null); setCouponInput(""); return; }
              const code = couponInput.trim().toUpperCase();
              const m = coupons.data?.find((c) => c.code.toUpperCase() === code) ?? (await couponsApi.lookup(code, store?.id ?? null).catch(() => null));
              if (!m) setError("That coupon code is not valid here.");
              else { setError(null); setCoupon(m.code); }
            }}>{couponCode ? "Remove" : "Apply"}</Button>
          </div>
          {coupons.data?.length ? (
            <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
              {coupons.data.map((c) => (
                <button key={c.id} type="button" onClick={() => { setCouponInput(c.code); setCoupon(c.code); setError(null); }} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${couponCode === c.code ? "border-primary bg-primary text-white" : "border-border bg-surface"}`}><b>{c.code}</b> · {c.title}</button>
              ))}
            </div>
          ) : null}
        </Card>

        <Card>
          <h2 className="font-semibold">Tip your delivery partner</h2>
          <div className="mt-2 flex gap-2">{TIPS.map((t) => <button key={t} type="button" onClick={() => setTip(t)} className={`rounded-full border px-4 py-1.5 text-sm ${tip === t ? "border-primary bg-primary text-white" : "border-border bg-surface"}`}>{t === 0 ? "No tip" : formatInr(t)}</button>)}</div>
        </Card>
        </>}

        <Card>
          <h2 className="font-semibold">Payment</h2>
          {codOff && dues.data ? (
            <p className="mt-2 rounded-lg bg-danger-tint p-2 text-sm text-danger">{codBlockedText(dues.data)} <Link href="/account/dues" className="font-semibold text-primary">Pay dues</Link></p>
          ) : null}
          <div className="mt-2 space-y-2">
            {walletUsable ? (
              <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${walletOff ? "border-border" : "border-primary bg-primary-tint"}`}>
                <input type="checkbox" checked={!walletOff} onChange={(e) => setWalletOff(!e.target.checked)} className="accent-primary" />
                <span>
                  <span className="block text-sm font-semibold">Use RATION wallet</span>
                  <span className="block text-xs text-muted">
                    {walletOff ? `Balance ${formatInr(wallet)}`
                      : split.covers ? `${formatInr(split.wallet)} from your balance of ${formatInr(wallet)}: pays the whole order`
                      : `${formatInr(split.wallet)} from your wallet · pay the other ${formatInr(split.rest)} below`}
                  </span>
                </span>
              </label>
            ) : null}
            {split.covers ? null : optionsLoading ? <p className="px-1 py-2 text-sm text-muted" role="status">Checking ways to pay…</p> : <>
            {split.wallet > 0 ? <p className="px-1 text-xs font-semibold text-muted">Pay the other {formatInr(split.rest)} with</p> : null}
            {((b2b ? [
              ["cod", "Pay on delivery", "Cash or UPI when the order arrives", true],
              ...(onlineOk ? [["upi", "Pay online after the shop confirms", "We will ask you to pay once your order is confirmed", true]] : []),
            ] : [
              ...(methodOn("upi") ? [["upi", "UPI", "Google Pay, PhonePe, Paytm, BHIM or any UPI app", true]] : []),
              ...(methodOn("cod") ? [["cod", "Cash on delivery", split.wallet > 0 ? `Pay the delivery partner ${formatInr(split.rest)} when your order arrives` : "Pay the delivery partner when your order arrives", true]] : []),
            ]) as [PayChoice, string, string, boolean][]).filter(([v]) => !(v === "cod" && codOff)).map(([v, t, sub, ok]) => (
              <PayOption key={v} value={v} title={t} subtitle={sub} ok={ok} checked={pay === v} onChoose={setPay} />
            ))}
            {!b2b && (methodOn("card") || methodOn("netbanking")) ? (
              moreWays || pay === "card" || pay === "netbanking" ? (
                <div className="space-y-2 rounded-xl border border-dashed border-border p-2">
                  <p className="px-1 text-xs font-semibold text-muted">More ways to pay</p>
                  {methodOn("card") ? <PayOption value="card" title="Debit or credit card" subtitle="Visa, Mastercard, RuPay" ok checked={pay === "card"} onChoose={setPay} /> : null}
                  {methodOn("netbanking") ? <PayOption value="netbanking" title="Netbanking" subtitle="All major banks" ok checked={pay === "netbanking"} onChoose={setPay} /> : null}
                </div>
              ) : (
                <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => setMoreWays(true)}>More ways to pay</button>
              )
            ) : null}
            {!split.covers && pay === null ? <p className="text-sm text-danger">{split.wallet > 0 ? "Your wallet does not cover this order, and no other way to pay is on right now." : "No way to pay is on right now. Please try again later."}</p> : null}
            </>}
          </div>
        </Card>

        {twoDay ? (
          <Card>
            <h2 className="font-semibold">Delivery slot</h2>
            {slots.isLoading ? <p className="mt-2 text-sm text-muted">Loading slots…</p> : null}
            {slots.data && slots.data.length === 0 ? <p className="mt-2 text-sm text-muted">No slots are open right now. Please check again later.</p> : null}
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {slots.data?.map((s) => (
                <button
                  key={s.slot_start}
                  type="button"
                  disabled={s.remaining < 1}
                  onClick={() => setSlot(s.slot_start)}
                  aria-pressed={slot === s.slot_start}
                  className={`rounded-xl border p-3 text-left text-sm ${slot === s.slot_start ? "border-primary bg-primary-tint" : "border-border"} disabled:opacity-50`}
                >
                  <span className="block font-semibold">{formatSlot(s)}</span>
                  <span className="text-xs text-muted">{slotLabel(s)}</span>
                </button>
              ))}
            </div>
          </Card>
        ) : null}

        <Card>
          <h2 className="font-semibold">Delivery instructions</h2>
          <TextField name="note" placeholder="e.g. Leave at the door, call on arrival" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Card>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <Card>
          <h2 className="mb-3 font-semibold">Bill details</h2>
          <BillRows bill={bill} />
          {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
          <StoreClosedNotice className="mt-3" />
          {sectionStatus && !sectionStatus.has_access ? (
            <div className="mt-4"><InviteOnlyNotice status={sectionStatus} compact /></div>
          ) : (
            <>
            <Button variant="accent" size="lg" full className="mt-4" loading={place.isPending} disabled={!addressId || status !== "ready" || !!issues || (twoDay && !slot) || b2bBlocked || !!closedNotice(store) || method === null || (!split.covers && pay === "cod" && codOff)} onClick={() => { setError(null); place.mutate(); }}>
              {b2b ? "Send order to the shop" : online ? "Pay and place order" : "Place order"} · {formatInr(split.covers ? payable : split.rest)}
            </Button>
            {split.wallet > 0 ? <p className="mt-2 text-center text-xs text-muted">{split.covers ? `Paid from your RATION wallet` : `+ ${formatInr(split.wallet)} from your RATION wallet`}</p> : null}
            </>
          )}
          {issues ? <p className="mt-2 text-center text-xs text-danger" role="status">{issues}</p> : null}
          {!addressId ? <p className="mt-2 text-center text-xs text-muted">Add a delivery address to continue.</p> : null}
        </Card>
      </aside>
    </div>
  );
}

function PayOption({ value, title, subtitle, ok, checked, onChoose }: { value: PayChoice; title: string; subtitle: string; ok: boolean; checked: boolean; onChoose: (v: PayChoice) => void }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${checked ? "border-primary bg-primary-tint" : "border-border"} ${ok ? "" : "opacity-50"}`}>
      {/* onClick too: a click on the option already ticked (the fallback) makes it the customer's own choice. */}
      <input type="radio" name="pay" value={value} checked={checked} disabled={!ok} onChange={() => onChoose(value)} onClick={() => onChoose(value)} className="accent-primary" />
      <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-muted">{subtitle}</span></span>
    </label>
  );
}
