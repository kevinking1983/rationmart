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
// sources build (0190): "How did you hear about us?" after the first order.
import { HowHeard } from "@/components/orders/HowHeard";
import { TaxInvoiceButton } from "@/components/orders/TaxInvoice";
import { OrderWait } from "@/components/orders/OrderWait";
import { reorderLines } from "@/components/orders/reorder";
import { OrderCold } from "@/components/orders/OrderCold";
import { RateDelivery } from "@/components/orders/RateDelivery";
import { RateItem } from "@/components/orders/RateItem";
import { TwoDayChoices, TwoDayWindowLine, twoDayOrderKey, useTwoDayOrder } from "@/components/orders/TwoDay";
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
import { word } from "@ration/shared/src/words";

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
        void qc.invalidateQueries({ queryKey: twoDayOrderKey(id) }); // twoday build (0194)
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
  // twoday build (0194): a 2-day order's window from the released plan, and its slot choices.
  const twoDay = useTwoDayOrder(id, !!userId && o?.channel === "two_day" && !!o?.slot_start && isActiveStatus(o.status));
  if (order.isLoading || !userId) return <div className="py-20 text-center"><Spinner /></div>;
  if (!o) return <Empty title={word("common.orderNotFound")} action={word("common.yourOrders")} href="/account/orders" />;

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
      if (!shop) return alert(shops ? word("account.thatShopDoesNot") : word("account.couldNotReachUs"));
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
        {placed ? <div className="rounded-box bg-mint p-4 text-body"><b className="text-mint-ink">{word("account.orderPlaced")}</b>{word("account.weHaveSentIt")}</div> : null}
        {placed || checking ? <HowHeard orderId={o.id} /> : null}
        {checking && o.status === "pending_payment" ? <div className="rounded-xl bg-cream p-3 text-body"><b>{word("account.checkingYourPayment")}</b> {PAYMENT_CHECKING_MESSAGE}</div> : null}
        {adjustments.data?.length ? (
          <div className="space-y-1 rounded-xl bg-mint p-3 text-body">
            {adjustments.data.map((a) => (
              <p key={a.id}><b className="text-mint-ink">{a.note}</b> <span className="text-muted">{adjustmentWhere(a, o.payment_method)}</span></p>
            ))}
          </div>
        ) : null}
        <h1 className="text-display font-black">{word("common.order2")}{o.order_number}</h1>
        {o.status === "awaiting_confirmation" ? (
          <div className="rounded-xl bg-cream p-3 text-body">{word("common.theShopIsChecking")}{o.respond_by ? word("common.by", { respond_by: formatTime(o.respond_by) }) : ""}{word("common.ifAnythingChangesYou")}</div>
        ) : null}
        {o.status === "awaiting_customer" ? (
          <Card tone="cream">
            <h2 className="text-card-title font-extrabold">{o.photo_request_id ? word("common.yourBillIsReady") : word("common.theShopSuggestedChanges")}</h2>
            <p className="mt-1 text-body text-muted">{word("common.checkTheItemsAnd")}{o.respond_by ? word("common.andAcceptBy", { respond_by: formatTime(o.respond_by) }) : ""}{word("common.decliningCancelsTheOrder")}</p>
            {billPhoto.data ? (
              <a href={billPhoto.data} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimisable asset */}
                <img src={billPhoto.data} alt={word("common.theShopSBill")} className="mt-3 max-h-80 rounded-lg border border-line" />
              </a>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2 text-body">
              {(["cod", "upi"] as const).filter((m) => (onlineOk || m === "cod") && !(m === "cod" && codOff)).map((m) => (
                <label key={m} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 ${(payBy ?? (o.payment_method === "cod" && !codOff ? "cod" : "upi")) === m ? "border-primary-ink bg-mint" : "border-line"}`}>
                  <input type="radio" name="payBy" checked={(payBy ?? (o.payment_method === "cod" && !codOff ? "cod" : "upi")) === m} onChange={() => setPayBy(m)} className="accent-primary" />
                  {m === "cod" ? word("common.payOnDeliveryCash") : word("common.payOnlineNow")}
                </label>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <Button variant="accent" loading={respond.isPending && respond.variables === true} onClick={() => respond.mutate(true)}>{word("account.accept")}{formatInr(o.total)}</Button>
              <Button variant="secondary" loading={respond.isPending && respond.variables === false} onClick={() => confirm(word("account.declineAndCancelThis")) && respond.mutate(false)}>{word("common.decline")}</Button>
            </div>
          </Card>
        ) : null}
        {o.status === "pending_payment" && o.payment_method !== "cod" ? (
          <Card tone="cream">
            <h2 className="text-card-title font-extrabold">{word("common.paymentDue")}</h2>
            <p className="mt-1 text-body text-muted">{word("common.yourOrderIsConfirmed")}{formatInr(amountDue(o))}{o.wallet_paid ? word("common.isPaidFromYour", { wallet_paid: formatInr(o.wallet_paid) }) : ""}{o.respond_by ? word("common.by2", { respond_by: formatTime(o.respond_by) }) : ""}{word("common.toKeepIt")}</p>
            {payNote ? <p className="mt-2 text-body text-danger-ink">{payNote}</p> : null}
            <Button className="mt-3" variant="accent" loading={pay.isPending} onClick={() => pay.mutate()}>{payNote ? word("common.tryAgain") : word("account.payNow")} · {formatInr(amountDue(o))}</Button>
          </Card>
        ) : null}
        {/* standing build (0173): a prepaid standing order's bill, made as it left the shop. */}
        {standingBillPayable(o) ? (
          <Card tone="cream">
            <h2 className="text-card-title font-extrabold">{word("common.yourBill")}{formatInr(amountDue(o))}</h2>
            <p className="mt-1 text-body text-muted">{STANDING_BILL_PAY_TEXT}</p>
            {payNote ? <p className="mt-2 text-body text-danger-ink">{payNote}</p> : null}
            <Button className="mt-3" variant="accent" loading={pay.isPending} onClick={() => pay.mutate()}>{payNote ? word("common.tryAgain") : word("account.payNow")} · {formatInr(amountDue(o))}</Button>
          </Card>
        ) : null}
        <Card>
          <h2 className="text-title font-black">{STATUS_LABEL[o.status]}</h2>
          <p className="text-body text-muted">
            {isActiveStatus(o.status) && twoDay.data?.window && !twoDay.data.live ? <TwoDayWindowLine state={twoDay.data} /> : isActiveStatus(o.status) && o.slot_start && o.slot_end ? word("account.deliverySlot", { value: formatSlot({ slot_start: o.slot_start, slot_end: o.slot_end }) }) : isActiveStatus(o.status) && o.promised_at ? word("account.arrivingBy", { promised_at: formatTime(o.promised_at) }) : o.delivered_at ? word("account.deliveredAt", { delivered_at: formatTime(o.delivered_at) }) : o.cancel_reason ?? ""}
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
          {isActiveStatus(o.status) ? <p className="mt-4 text-caption text-muted">{word("account.placedOrdersCannotBe")}</p> : null}
          {o.status === "delivered" && o.delivered_at && Date.parse(o.delivered_at) > now - 14 * 86_400_000 ? (
            <div className="mt-4 flex flex-wrap items-center gap-1 text-body" role="group" aria-label={word("common.rateThisOrder")}>
              <span className="mr-1 text-muted">{rating.data ? word("common.yourRating") : word("common.rateThisOrder")}</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" disabled={rate.isPending} aria-label={word("common.star", { n, value: n > 1 ? word("common.s") : "" })} aria-pressed={(rating.data ?? 0) >= n}
                  className={`text-display leading-none ${(rating.data ?? 0) >= n ? "text-gold-ink" : "text-line"}`} onClick={() => rate.mutate(n)}>★</button>
              ))}
            </div>
          ) : null}
        </Card>
        {/* twoday build (0194): the slot change and the redelivery choice. */}
        {twoDay.data && isActiveStatus(o.status) ? <TwoDayChoices orderId={o.id} state={twoDay.data} /> : null}
        <OrderWait orderId={o.id} status={o.status} />
        <OrderCold orderId={o.id} status={o.status} />
        {isActiveStatus(o.status) && !o.status.startsWith("awaiting") && o.status !== "pending_payment" ? <DoorCode orderId={o.id} status={o.status} /> : null}
        {o.status === "cancelled" ? <PenaltyNote orderId={o.id} /> : null}
        {o.status === "delivered" && o.rider_id ? <RateDelivery orderId={o.id} /> : null}
        {/* A 2-day order shows its window until pickup, then the live map (point 218). */}
        {isActiveStatus(o.status) && !o.status.startsWith("awaiting") && o.status !== "pending_payment" && (o.channel !== "two_day" || ["picked_up", "out_for_delivery"].includes(o.status)) ? (
          <LiveMap orderId={o.id} riderId={["picked_up", "out_for_delivery"].includes(o.status) ? o.rider_id : null} riderAssigned={!!o.rider_id} status={o.status} destination={{ lat: o.address_snapshot.lat, lng: o.address_snapshot.lng }} />
        ) : null}
        {isActiveStatus(o.status) && !o.status.startsWith("awaiting") && o.status !== "pending_payment" ? <ShareOrder order={o} /> : null}
        <Card>
          <h2 className="text-card-title font-extrabold">{word("common.deliveringTo")}</h2>
          {o.address_snapshot.kind === "family" || o.address_snapshot.kind === "someone_else" ? (
            <p className="mt-1 text-body"><b>{o.address_snapshot.kind === "family" ? o.address_snapshot.for_name ?? o.address_snapshot.recipient_name : o.address_snapshot.recipient_name}</b>{o.address_snapshot.recipient_name ? <span className="text-muted">{word("account.handedTo")}{o.address_snapshot.recipient_name}</span> : null}</p>
          ) : null}
          <p className="mt-1 text-body">{o.address_snapshot.kind === "family" || o.address_snapshot.kind === "someone_else" ? null : <><b className="capitalize">{o.address_snapshot.label}</b> · </>}<span className="text-muted">{[o.address_snapshot.line1, o.address_snapshot.line2, o.address_snapshot.landmark, o.address_snapshot.city, o.address_snapshot.pincode].filter(Boolean).join(", ")}</span></p>
          {/* heavy build: "3rd floor, no lift" (orders before, or an address saved before, show none). */}
          {floorLiftLine(o.address_snapshot) ? <p className="text-caption text-muted">{floorLiftLine(o.address_snapshot)}</p> : null}
          {o.customer_note ? <p className="mt-1 text-caption text-muted">{word("common.note")}{o.customer_note}</p> : null}
          {/* b2border (0151): a Business order's delivery time inside the receiving hours, and where it came from. */}
          {orderWindowWords(o) ? <p className="mt-1 text-caption font-bold">{word("common.deliveryTime2")}{orderWindowWords(o)}</p> : null}
          {o.standing_order_id ? (
            <p className="text-caption text-muted">
              {word("account.fromYourStandingOrder")}<Link href="/account/standing" className="font-extrabold text-primary-ink hover:underline">{word("common.seeTheWeek")}</Link>
            </p>
          ) : null}
        </Card>
        <Card>
          <h2 className="text-card-title font-extrabold">{o.order_items.length} {o.order_items.length === 1 ? word("common.item3") : word("common.items2")}</h2>
          <ul className="mt-2 divide-y divide-line-soft">
            {o.order_items.map((i) => (
              <li key={i.id} className={`flex items-center gap-3 py-2 ${i.change === "removed" ? "opacity-60" : ""}`}>
                <ProductImage uri={i.image_url} alt={i.name} size={44} />
                <span className="flex-1 text-body">
                  <span className={`block font-medium ${i.change === "removed" ? "line-through" : ""}`}>{i.name}</span>
                  <span className="text-caption text-muted">
                    {i.unit_label} × {i.change === "reduced" ? `${i.original_quantity} → ${i.quantity}` : i.change === "removed" ? word("common.notAvailable", { original_quantity: i.original_quantity }) : i.quantity}
                    {i.change === "substitute" ? word("common.substituteFor", { value: o.order_items.find((x) => x.id === i.substitute_for)?.name ?? word("common.anItem") }) : ""}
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
        <Button full onClick={() => void reorder()}>{word("account.reorderTheseItems")}</Button>
        {/* leftovers build: a delivered Business order can become a standing order with its items. */}
        {o.channel === "b2b" && o.status === "delivered" && !o.standing_order_id ? (
          <Link href={`/account/standing/setup?from=${encodeURIComponent(o.id)}`} aria-label={word("order.repeatItAsA")}
            className="flex h-12 w-full items-center justify-center rounded-xl border-[1.5px] border-primary-ink bg-card text-label font-extrabold text-primary-ink hover:bg-mint">{word("order.repeatIt")}</Link>
        ) : null}
        {o.status !== "pending_payment" ? (
          <Card>
            <h2 className="text-card-title font-extrabold">{word("account.needHelp")}</h2>
            {openTickets.map((t) => (
              <Link key={t.id} href={`/help/${t.id}`} className="mt-2 block rounded-xl bg-cream px-3 py-2 text-body hover:brightness-95">
                <b>{word("common.helpRequest")}{t.ticket_number}{word("common.inProgress")}</b>
                <span className="block text-caption text-muted">{TICKET_STATUS_CUSTOMER[t.status]}</span>
              </Link>
            ))}
            <Link href={`/help/new?order=${o.id}`} className="mt-3 flex h-11 w-full items-center justify-center rounded-xl border border-primary-ink font-semibold text-primary-ink hover:bg-mint">{word("common.getHelpWithThis")}</Link>
          </Card>
        ) : null}
      </aside>
    </div>
  );
}

export default function OrderPage() {
  return <Suspense><OrderDetail /></Suspense>;
}
