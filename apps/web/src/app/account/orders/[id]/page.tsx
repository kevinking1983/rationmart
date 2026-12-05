"use client";

import { PAYMENT_CHECKING_MESSAGE, PAYMENT_FAILED_MESSAGE, STANDING_BILL_PAY_TEXT, STATUS_LABEL, STATUS_STEPS, TICKET_STATUS_CUSTOMER, adjustmentWhere, amountDue, describeOrderError, floorLiftLine, formatSlot, isActiveStatus, orderWindowWords, settlePayment, standingBillPayable, stepIndex } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import dynamic from "next/dynamic";

import { ProductImage } from "@/components/catalog/ProductCard";
import { DoorCode } from "@/components/door/DoorCode";
import { useLocationModal } from "@/components/location/LocationModal";
import { PenaltyNote } from "@/components/door/PenaltyNote";
import { ShareOrder } from "@/components/forOthers/ShareOrder";
import { OrderBill } from "@/components/orders/OrderBill";
import { TaxInvoiceButton } from "@/components/orders/TaxInvoice";
import { OrderWait } from "@/components/orders/OrderWait";
import { reorderLines } from "@/components/orders/reorder";
import { OrderCold } from "@/components/orders/OrderCold";
import { RateDelivery } from "@/components/orders/RateDelivery";
import { RateItem } from "@/components/orders/RateItem";
import { browseApi } from "@/lib/browse";
import { Button, Card, Empty, Spinner, formatTime } from "@/components/ui";
import { b2bApi, ordersApi, queryKeys, supportApi } from "@/lib/api";
import { useMyDues } from "@/lib/door";
import { openCheckout, usePaymentOptions } from "@/lib/payments";
import { isOpenTicket } from "@/lib/support";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";

const LiveMap = dynamic(() => import("@/components/tracking/LiveMap").then((m) => m.LiveMap), { ssr: false });
const DeliveryEstimate = dynamic(() => import("@/components/tracking/DeliveryEstimate").then((m) => m.DeliveryEstimate), { ssr: false });
import { formatInr } from "@ration/shared";

function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const placed = search.get("placed") === "1";
  // Back from checkout with the payment not confirmed yet: say so, and never offer to order again.
  const checking = search.get("checking") === "1";
  const onlineOk = usePaymentOptions().online;
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const order = useQuery({ queryKey: queryKeys.order(id), queryFn: () => ordersApi.get(id), enabled: !!id && !!userId });

  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`order-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.order(id) });
        void qc.invalidateQueries({ queryKey: queryKeys.orders(userId) });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, qc, userId]);

  // The customer's rating of a delivered order (within 14 days).
  const [now] = useState(() => Date.now());
  const rating = useQuery({ queryKey: ["order-rating", id], queryFn: () => ordersApi.rating(id), enabled: !!id && !!userId && order.data?.status === "delivered" });
  const rate = useMutation({
    mutationFn: (stars: number) => ordersApi.rate(id, stars),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["order-rating", id] }),
    onError: (e) => alert(describeOrderError(e)),
  });
  // The customer's own stars for each item (from this or an earlier order), filled in.
  const myRatings = useQuery({ queryKey: ["my-ratings", id], queryFn: () => browseApi.ratings.mine(id), enabled: !!id && !!userId && order.data?.status === "delivered" });
  const ratingOf = new Map((myRatings.data ?? []).map((r) => [r.product_id, r]));

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.order(id) });
    void qc.invalidateQueries({ queryKey: queryKeys.orders(userId) });
  };
  // Pay online for an order waiting for payment (B2B after confirmation, an accepted photo bill).
  // An open Cashfree checkout is reopened, so trying another UPI app or a card never charges twice.
  const [payNote, setPayNote] = useState<string | null>(null);
  const pay = useMutation({
    mutationFn: async () => {
      setPayNote(null);
      const result = await ordersApi.pay(id);
      if (!result.checkout) return;
      const outcome = await settlePayment(ordersApi, id, await openCheckout(id, result.checkout, { existing: true }), { closeOnFailure: false });
      if (outcome === "failed") setPayNote(PAYMENT_FAILED_MESSAGE);
      if (outcome === "checking") setPayNote(PAYMENT_CHECKING_MESSAGE);
    },
    onSettled: refresh,
    onError: (e) => alert(describeOrderError(e)),
  });
  // Money given back without a ticket: "₹80 refunded: Amul Butter was out of stock".
  const adjustments = useQuery({ queryKey: ["order-adjustments", id], queryFn: () => ordersApi.adjustments(id), enabled: !!id && !!userId });
  const [payBy, setPayBy] = useState<"cod" | "upi" | null>(null);
  // Open dues turn cash on delivery off (0073): accepting a bill then switches it to online.
  const codOff = !!useMyDues().data?.cod_blocked;
  const respond = useMutation({
    mutationFn: async (accept: boolean) => {
      const status = await ordersApi.respond(id, accept, accept ? (payBy ?? (codOff && order.data?.payment_method === "cod" ? "upi" : undefined)) : undefined);
      if (status === "pending_payment") await pay.mutateAsync();
    },
    onSettled: refresh,
    onError: (e) => alert(describeOrderError(e)),
  });
  const billPhoto = useQuery({ queryKey: ["bill-photo", order.data?.bill_photo_path], queryFn: () => b2bApi.photoUrl(order.data!.bill_photo_path!), enabled: !!order.data?.bill_photo_path });
  // Help requests about this order that are still being worked on.
  const tickets = useQuery({ queryKey: queryKeys.myTickets(userId), queryFn: supportApi.mine, enabled: !!userId });
  const openTickets = (tickets.data ?? []).filter((t) => t.order_id === id && isOpenTicket(t));

  const o = order.data;
  if (order.isLoading || !userId) return <div className="py-20 text-center"><Spinner /></div>;
  if (!o) return <Empty title="Order not found" action="Your orders" href="/account/orders" />;

  const reorder = async () => {
    // b2border (0151, the fix): into the order's own section's cart. A Business order fills the
    // Business cart at that same shop (not the 10-minute store); a 2-day order the 2-day cart.
    const loc = useLocation.getState();
    if (!loc.location) return useLocationModal.getState().open();
    const section = o.channel === "b2b" ? "b2b" : o.channel === "two_day" ? "two_day" : "ten_min";
    if (section === "b2b") {
      // The same shop, if it still delivers here (its list is behind the login and GSTIN, 0099).
      const shops = await b2bApi.retailers(loc.location.lat, loc.location.lng).catch(() => null);
      const shop = shops?.find((r) => r.id === o.store_id) ?? null;
      if (!shop) return alert(shops ? "That shop does not deliver to this address now. Choose another shop on Business." : "Could not reach us. Check your internet connection and try again.");
      loc.setSection("b2b");
      useLocation.getState().chooseRetailer(shop);
    } else {
      loc.setSection(section);
    }
    const storeId = useLocation.getState().store?.id;
    // No store yet (no delivery location): ask for one, as the app does, instead of doing nothing.
    if (!storeId) return useLocationModal.getState().open();
    const cart = useCart.getState();
    for (const i of reorderLines(o.order_items)) {
      cart.add({ id: i.product_id, slug: "", name: i.name, description: null, unit_label: i.unit_label, mrp: i.mrp, price: i.unit_price, images: i.image_url ? [i.image_url] : [], is_veg: null, category_id: "", brand_name: null, available: 50, orderable: true }, storeId);
      for (let n = 1; n < i.quantity; n++) cart.increment(i.product_id);
    }
    cart.setOpen(true);
  };

  return (
    <div className="grid gap-6 py-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-4">
        {placed ? <div className="rounded-box bg-mint p-4 text-body"><b className="text-mint-ink">Order placed.</b> We have sent it to the store.</div> : null}
        {checking && o.status === "pending_payment" ? <div className="rounded-xl bg-cream p-3 text-body"><b>Checking your payment.</b> {PAYMENT_CHECKING_MESSAGE}</div> : null}
        {adjustments.data?.length ? (
          <div className="space-y-1 rounded-xl bg-mint p-3 text-body">
            {adjustments.data.map((a) => (
              <p key={a.id}><b className="text-mint-ink">{a.note}</b> <span className="text-muted">{adjustmentWhere(a, o.payment_method)}</span></p>
            ))}
          </div>
        ) : null}
        <h1 className="text-display font-black">Order #{o.order_number}</h1>
        {o.status === "awaiting_confirmation" ? (
          <div className="rounded-xl bg-cream p-3 text-body">The shop is checking stock{o.respond_by ? ` (by ${formatTime(o.respond_by)})` : ""}. If anything changes, you will review it here before the order is final.</div>
        ) : null}
        {o.status === "awaiting_customer" ? (
          <Card tone="cream">
            <h2 className="text-card-title font-extrabold">{o.photo_request_id ? "Your bill is ready" : "The shop suggested changes"}</h2>
            <p className="mt-1 text-body text-muted">Check the items and total below{o.respond_by ? `, and accept by ${formatTime(o.respond_by)}` : ""}. Declining cancels the order.</p>
            {billPhoto.data ? (
              <a href={billPhoto.data} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimisable asset */}
                <img src={billPhoto.data} alt="The shop's bill" className="mt-3 max-h-80 rounded-lg border border-line" />
              </a>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2 text-body">
              {(["cod", "upi"] as const).filter((m) => (onlineOk || m === "cod") && !(m === "cod" && codOff)).map((m) => (
                <label key={m} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 ${(payBy ?? (o.payment_method === "cod" && !codOff ? "cod" : "upi")) === m ? "border-primary-ink bg-mint" : "border-line"}`}>
                  <input type="radio" name="payBy" checked={(payBy ?? (o.payment_method === "cod" && !codOff ? "cod" : "upi")) === m} onChange={() => setPayBy(m)} className="accent-primary" />
                  {m === "cod" ? "Pay on delivery (cash or UPI)" : "Pay online now"}
                </label>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <Button variant="accent" loading={respond.isPending && respond.variables === true} onClick={() => respond.mutate(true)}>Accept · {formatInr(o.total)}</Button>
              <Button variant="secondary" loading={respond.isPending && respond.variables === false} onClick={() => confirm("Decline and cancel this order?") && respond.mutate(false)}>Decline</Button>
            </div>
          </Card>
        ) : null}
        {o.status === "pending_payment" && o.payment_method !== "cod" ? (
          <Card tone="cream">
            <h2 className="text-card-title font-extrabold">Payment due</h2>
            <p className="mt-1 text-body text-muted">Your order is confirmed. Pay {formatInr(amountDue(o))}{o.wallet_paid ? ` (${formatInr(o.wallet_paid)} is paid from your RationMart wallet)` : ""}{o.respond_by ? ` by ${formatTime(o.respond_by)}` : ""} to keep it.</p>
            {payNote ? <p className="mt-2 text-body text-danger-ink">{payNote}</p> : null}
            <Button className="mt-3" variant="accent" loading={pay.isPending} onClick={() => pay.mutate()}>{payNote ? "Try again" : "Pay now"} · {formatInr(amountDue(o))}</Button>
          </Card>
        ) : null}
        {/* standing build (0173): a prepaid standing order's bill, made as it left the shop. */}
        {standingBillPayable(o) ? (
          <Card tone="cream">
            <h2 className="text-card-title font-extrabold">Your bill: {formatInr(amountDue(o))}</h2>
            <p className="mt-1 text-body text-muted">{STANDING_BILL_PAY_TEXT}</p>
            {payNote ? <p className="mt-2 text-body text-danger-ink">{payNote}</p> : null}
            <Button className="mt-3" variant="accent" loading={pay.isPending} onClick={() => pay.mutate()}>{payNote ? "Try again" : "Pay now"} · {formatInr(amountDue(o))}</Button>
          </Card>
        ) : null}
        <Card>
          <h2 className="text-title font-black">{STATUS_LABEL[o.status]}</h2>
          <p className="text-body text-muted">
            {isActiveStatus(o.status) && o.slot_start && o.slot_end ? `Delivery slot: ${formatSlot({ slot_start: o.slot_start, slot_end: o.slot_end })}` : isActiveStatus(o.status) && o.promised_at ? `Arriving by ${formatTime(o.promised_at)}` : o.delivered_at ? `Delivered at ${formatTime(o.delivered_at)}` : o.cancel_reason ?? ""}
          </p>
          {isActiveStatus(o.status) && o.channel === "ten_min" ? <DeliveryEstimate orderId={o.id} /> : null}
          {isActiveStatus(o.status) || o.status === "delivered" ? (
            <ol className="mt-4 grid grid-cols-4 gap-2">
              {STATUS_STEPS.map((s, i) => {
                const done = stepIndex(o.status) >= i;
                return <li key={s} className="flex flex-col items-center gap-1 text-center text-caption"><span className={`grid h-6 w-6 place-items-center rounded-full border-2 ${done ? "border-transparent bg-primary text-on-primary" : "border-line bg-card"}`}>{done ? "✓" : ""}</span><span className={done ? "" : "text-muted"}>{STATUS_LABEL[s]}</span></li>;
              })}
            </ol>
          ) : null}
          {isActiveStatus(o.status) ? <p className="mt-4 text-caption text-muted">Placed orders cannot be cancelled. If something is wrong, use Get help with this order.</p> : null}
          {o.status === "delivered" && o.delivered_at && Date.parse(o.delivered_at) > now - 14 * 86_400_000 ? (
            <div className="mt-4 flex flex-wrap items-center gap-1 text-body" role="group" aria-label="Rate this order">
              <span className="mr-1 text-muted">{rating.data ? "Your rating" : "Rate this order"}</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" disabled={rate.isPending} aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-pressed={(rating.data ?? 0) >= n}
                  className={`text-display leading-none ${(rating.data ?? 0) >= n ? "text-gold-ink" : "text-line"}`} onClick={() => rate.mutate(n)}>★</button>
              ))}
            </div>
          ) : null}
        </Card>
        <OrderWait orderId={o.id} status={o.status} />
        <OrderCold orderId={o.id} status={o.status} />
        {isActiveStatus(o.status) && !o.status.startsWith("awaiting") && o.status !== "pending_payment" ? <DoorCode orderId={o.id} status={o.status} /> : null}
        {o.status === "cancelled" ? <PenaltyNote orderId={o.id} /> : null}
        {o.status === "delivered" && o.rider_id ? <RateDelivery orderId={o.id} /> : null}
        {isActiveStatus(o.status) && !o.status.startsWith("awaiting") && o.status !== "pending_payment" ? (
          <LiveMap orderId={o.id} riderId={["picked_up", "out_for_delivery"].includes(o.status) ? o.rider_id : null} riderAssigned={!!o.rider_id} status={o.status} destination={{ lat: o.address_snapshot.lat, lng: o.address_snapshot.lng }} />
        ) : null}
        {isActiveStatus(o.status) && !o.status.startsWith("awaiting") && o.status !== "pending_payment" ? <ShareOrder order={o} /> : null}
        <Card>
          <h2 className="text-card-title font-extrabold">Delivering to</h2>
          {o.address_snapshot.kind === "family" || o.address_snapshot.kind === "someone_else" ? (
            <p className="mt-1 text-body"><b>{o.address_snapshot.kind === "family" ? o.address_snapshot.for_name ?? o.address_snapshot.recipient_name : o.address_snapshot.recipient_name}</b>{o.address_snapshot.recipient_name ? <span className="text-muted"> · handed to {o.address_snapshot.recipient_name}</span> : null}</p>
          ) : null}
          <p className="mt-1 text-body">{o.address_snapshot.kind === "family" || o.address_snapshot.kind === "someone_else" ? null : <><b className="capitalize">{o.address_snapshot.label}</b> · </>}<span className="text-muted">{[o.address_snapshot.line1, o.address_snapshot.line2, o.address_snapshot.landmark, o.address_snapshot.city, o.address_snapshot.pincode].filter(Boolean).join(", ")}</span></p>
          {/* heavy build: "3rd floor, no lift" (orders before, or an address saved before, show none). */}
          {floorLiftLine(o.address_snapshot) ? <p className="text-caption text-muted">{floorLiftLine(o.address_snapshot)}</p> : null}
          {o.customer_note ? <p className="mt-1 text-caption text-muted">Note: {o.customer_note}</p> : null}
          {/* b2border (0151): a Business order's delivery time inside the receiving hours, and where it came from. */}
          {orderWindowWords(o) ? <p className="mt-1 text-caption font-bold">Delivery time: {orderWindowWords(o)}</p> : null}
          {o.standing_order_id ? (
            <p className="text-caption text-muted">
              From your standing order. <Link href="/account/standing" className="font-extrabold text-primary-ink hover:underline">See the week ›</Link>
            </p>
          ) : null}
        </Card>
        <Card>
          <h2 className="text-card-title font-extrabold">{o.order_items.length} {o.order_items.length === 1 ? "item" : "items"}</h2>
          <ul className="mt-2 divide-y divide-line-soft">
            {o.order_items.map((i) => (
              <li key={i.id} className={`flex items-center gap-3 py-2 ${i.change === "removed" ? "opacity-60" : ""}`}>
                <ProductImage uri={i.image_url} alt={i.name} size={44} />
                <span className="flex-1 text-body">
                  <span className={`block font-medium ${i.change === "removed" ? "line-through" : ""}`}>{i.name}</span>
                  <span className="text-caption text-muted">
                    {i.unit_label} × {i.change === "reduced" ? `${i.original_quantity} → ${i.quantity}` : i.change === "removed" ? `${i.original_quantity} (not available)` : i.quantity}
                    {i.change === "substitute" ? ` · substitute for ${o.order_items.find((x) => x.id === i.substitute_for)?.name ?? "an item"}` : ""}
                  </span>
                  {o.status === "delivered" && i.product_id && i.change !== "removed" && o.order_items.find((x) => x.product_id === i.product_id && x.change !== "removed") === i ? (
                    <RateItem key={`${i.product_id}:${ratingOf.get(i.product_id)?.rating ?? 0}`} productId={i.product_id} orderId={o.id} mine={ratingOf.get(i.product_id)} name={i.name} />
                  ) : null}
                </span>
                <span className="text-body font-semibold">{formatInr(i.line_total)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <OrderBill orderId={o.id} />
        {/* b2bbill build (0155): the shop's GST tax invoice of a B2B order (off until delivered). */}
        <TaxInvoiceButton order={o} />
        <Button full onClick={() => void reorder()}>Reorder these items</Button>
        {o.status !== "pending_payment" ? (
          <Card>
            <h2 className="text-card-title font-extrabold">Need help?</h2>
            {openTickets.map((t) => (
              <Link key={t.id} href={`/help/${t.id}`} className="mt-2 block rounded-xl bg-cream px-3 py-2 text-body hover:brightness-95">
                <b>Help request #{t.ticket_number} in progress</b>
                <span className="block text-caption text-muted">{TICKET_STATUS_CUSTOMER[t.status]}</span>
              </Link>
            ))}
            <Link href={`/help/new?order=${o.id}`} className="mt-3 flex h-11 w-full items-center justify-center rounded-xl border border-primary-ink font-semibold text-primary-ink hover:bg-mint">Get help with this order</Link>
          </Card>
        ) : null}
      </aside>
    </div>
  );
}

export default function OrderPage() {
  return <Suspense><OrderDetail /></Suspense>;
}
