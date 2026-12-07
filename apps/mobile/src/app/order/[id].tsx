import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { firstNameOf } from "@/components/cart/checkoutRules";
import { ProductImage } from "@/components/catalog/ProductImage";
import { OptionCard } from "@/components/checkout/OptionCard";
import { ShareOrder } from "@/components/forOthers/ShareOrder";
import { DeliveryEstimate } from "@/components/orders/DeliveryEstimate";
import { DoorCode } from "@/components/orders/DoorCode";
import { HowHeard } from "@/components/orders/HowHeard";
import { MapOrFallback } from "@/components/orders/MapOrFallback";
import { OrderBill } from "@/components/orders/OrderBill";
import { OrderCold } from "@/components/orders/OrderCold";
import { OrderWait } from "@/components/orders/OrderWait";
import { PenaltyNote } from "@/components/orders/PenaltyNote";
import { RateDelivery } from "@/components/orders/RateDelivery";
import { RateItem } from "@/components/orders/RateItem";
import { TaxInvoiceButton } from "@/components/orders/TaxInvoice";
import { reorder } from "@/components/orders/reorder";
import { isActive, STATUS_LABEL } from "@/components/orders/status";
import { Timeline } from "@/components/orders/Timeline";
import { TwoDayChoices, TwoDayWindowLine, useTwoDayOrder } from "@/components/orders/TwoDay";
import { Button, Screen, Tag, Typography } from "@/components/ui";
import { b2bApi, orderWindowWords, STANDING_BILL_PAY_TEXT, standingBillPayable } from "@/lib/api/b2b";
import { browseApi } from "@/lib/api/browse";
import { useMyDues } from "@/lib/api/door";
import { coerceOrderError, ordersApi, type OrderItem } from "@/lib/api/orders";
import { isOpenTicket, isPendingOrder, TICKET_STATUS_CUSTOMER, useSupportTickets } from "@/lib/api/support";
import { goBack } from "@/lib/nav";
import { openCheckout, usePaymentOptions } from "@/lib/payments";
import { registerForPush } from "@/lib/push";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { PAYMENT_CHECKING_MESSAGE, PAYMENT_FAILED_MESSAGE, adjustmentWhere, amountDue, floorLiftLine, formatSlot, settlePayment } from "@ration/api";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** "1 kg × 3", or what the shop changed while the customer reviews it. */
const quantityLine = (i: OrderItem, items: OrderItem[]) =>
  `${i.unit_label} × ${i.change === "reduced" ? `${i.original_quantity} → ${i.quantity}` : i.change === "removed" ? word("common.notAvailable", { original_quantity: i.original_quantity }) : i.quantity}` +
  (i.change === "substitute" ? word("common.substituteFor", { value: items.find((x) => x.id === i.substitute_for)?.name ?? word("common.anItem") }) : "");

/**
 * The customer's order: what is happening now and when it arrives (the timeline with times), who
 * it is for and sharing it with them, the delivery code and the live map, then the address, the
 * items, the bill, and help. Any review or payment the order waits for comes first.
 */
export default function OrderScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const { id, placed } = useLocalSearchParams<{ id: string; placed?: string }>();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const order = useQuery({ queryKey: queryKeys.order(id), queryFn: () => ordersApi.get(id), enabled: !!id });

  // Live status: the orders table is in the realtime publication and RLS scopes it to the owner.
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`order-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.order(id) });
        void qc.invalidateQueries({ queryKey: queryKeys.orders(userId) });
        void qc.invalidateQueries({ queryKey: ["two-day-order", id] }); // twoday build (0194)
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, qc, userId]);

  // Just ordered: the moment notifications matter. Asked kindly (why first), a moment after the
  // "Order placed" screen shows; "Not now" holds for a week.
  useEffect(() => {
    if (placed !== "1" || !userId) return;
    const t = setTimeout(() => void registerForPush(userId, { ask: "auto" }), 1200);
    return () => clearTimeout(t);
  }, [placed, userId]);

  // The customer's rating of a delivered order (within 14 days).
  const [now] = useState(() => Date.now());
  const rating = useQuery({ queryKey: ["order-rating", id], queryFn: () => ordersApi.rating(id), enabled: !!id && !!userId && order.data?.status === "delivered" });
  const rate = useMutation({
    mutationFn: (stars: number) => ordersApi.rate(id, stars),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["order-rating", id] }),
    onError: (e) => Alert.alert(word("order.couldNotSaveThe"), coerceOrderError(e)),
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
  const onlineOk = usePaymentOptions().online;
  const payOnline = async () => {
    const result = await ordersApi.pay(id);
    if (!result.checkout) return;
    const outcome = await settlePayment(ordersApi, id, await openCheckout(result.checkout), { closeOnFailure: false });
    if (outcome === "failed") Alert.alert(word("order.paymentDidNotGo"), PAYMENT_FAILED_MESSAGE);
    if (outcome === "checking") Alert.alert(word("common.checkingYourPayment"), PAYMENT_CHECKING_MESSAGE);
  };
  // Money given back without a ticket: "₹80 refunded: Amul Butter was out of stock".
  const adjustments = useQuery({ queryKey: ["order-adjustments", id], queryFn: () => ordersApi.adjustments(id), enabled: !!id && !!userId });
  const pay = useMutation({ mutationFn: payOnline, onSettled: refresh, onError: (e) => Alert.alert(word("order.paymentFailed"), coerceOrderError(e)) });
  // The shop's changes (or a bill built from a photo) wait for the customer to accept or decline.
  const [payBy, setPayBy] = useState<"cod" | "upi" | null>(null);
  // Open dues turn cash on delivery off (0073): accepting a bill then switches it to online.
  const codOff = !!useMyDues().data?.cod_blocked;
  const respond = useMutation({
    mutationFn: async (accept: boolean) => {
      const status = await ordersApi.respond(id, accept, accept ? (payBy ?? (codOff && order.data?.payment_method === "cod" ? "upi" : undefined)) : undefined);
      if (status === "pending_payment") await payOnline();
    },
    onSettled: refresh,
    onError: (e) => Alert.alert(word("order.couldNotUpdateThe"), coerceOrderError(e)),
  });
  const billPhotoPath = order.data?.bill_photo_path ?? null;
  const billUrl = useQuery({ queryKey: ["bill-photo", billPhotoPath], queryFn: () => b2bApi.photoUrl(billPhotoPath!), enabled: !!billPhotoPath, staleTime: 30 * 60_000 }).data;

  const o = order.data;
  // twoday build (0194): a 2-day order's window from the released plan, and its slot choices; refreshed by the order's live updates.
  const twoDay = useTwoDayOrder(id, !!userId && o?.channel === "two_day" && !!o?.slot_start && isActive(o.status));
  // Help requests already open on this order (one per issue); new ones start from "Get help".
  const tickets = useSupportTickets(!!o && !isPendingOrder(o));
  const openTickets = (tickets.data ?? []).filter((t) => t.order_id === id && isOpenTicket(t));
  const reviewing = !!o && (o.status === "pending_payment" || o.status.startsWith("awaiting"));
  const chosenPay = payBy ?? (o?.payment_method === "cod" && !codOff ? "cod" : "upi");
  const back = () => goBack("/(tabs)/orders");
  const insets = useSafeAreaInsets();

  // Who it is for (0120): the address snapshot's kind; the receiver's name for "Share with Ravi".
  const snap = o?.address_snapshot;
  const forOther = snap?.kind === "family" || snap?.kind === "someone_else";
  const receiver = snap?.recipient_name ?? null;
  const forWho = snap?.kind === "family" ? (snap.for_name?.trim() || firstNameOf(receiver) || "your family") : firstNameOf(receiver);
  const events = (o?.order_events ?? []).map((e) => ({ status: e.status, at: e.created_at }));
  if (o && !events.some((e) => e.status === "placed")) events.unshift({ status: "placed", at: o.created_at });
  events.sort((a, b) => a.at.localeCompare(b.at));

  return (
    <Screen padded={false} edges={["top"]}>
      <View style={s.header}>
        <Pressable onPress={back} hitSlop={8} style={s.round} accessibilityRole="button" accessibilityLabel={word("common.back")}>
          <Ionicons name="chevron-back" size={20} color={c.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Typography variant="heading" weight="heavy" accessibilityRole="header">{o ? word("common.order3", { order_number: o.order_number }) : word("order.order")}</Typography>
          {o ? <Typography variant="caption" tone="muted">{new Date(o.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</Typography> : null}
        </View>
      </View>

      {order.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 40 }} accessibilityLabel={word("common.loading")} />
      ) : order.isError ? (
        <View style={s.notice}>
          <Typography tone="muted" center>{word("order.couldNotLoadThis")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void order.refetch()} />
        </View>
      ) : !o ? (
        <Typography tone="muted" center style={{ marginTop: 40 }}>{word("common.weCouldNotFind")}</Typography>
      ) : (
        <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 32 + insets.bottom }]} showsVerticalScrollIndicator={false}>
          {placed === "1" ? (
            <View style={s.success}>
              <View style={s.tick}><Ionicons name="checkmark" size={20} color={c.onPrimary} /></View>
              <View style={{ flex: 1 }}>
                <Typography variant="cardTitle">{word("order.orderPlaced")}</Typography>
                <Typography variant="caption" tone="muted">{word("order.weHaveSentIt")}</Typography>
              </View>
            </View>
          ) : null}

          {/* sources build (0190): the optional one-tap "How did you hear about us?" after the first order. */}
          {placed === "1" ? <HowHeard orderId={o.id} /> : null}

          {adjustments.data?.length ? (
            <View style={s.success}>
              <Ionicons name="wallet-outline" size={22} color={c.mintInk} />
              <View style={{ flex: 1 }}>
                {adjustments.data.map((a) => (
                  <Typography key={a.id} variant="label">
                    <Typography variant="label" weight="heavy" tone="mint">{a.note}</Typography>
                    {` ${adjustmentWhere(a, o.payment_method)}`}
                  </Typography>
                ))}
              </View>
            </View>
          ) : null}

          {o.status === "awaiting_confirmation" ? (
            <View style={s.info}>
              <Ionicons name="hourglass-outline" size={22} color={c.goldInk} />
              <Typography variant="label" style={{ flex: 1 }}>
                {word("common.theShopIsChecking")}{o.respond_by ? word("common.by", { respond_by: time(o.respond_by) }) : ""}{word("common.ifAnythingChangesYou")}
              </Typography>
            </View>
          ) : null}

          {o.status === "awaiting_customer" ? (
            <View style={[s.card, s.highlight]}>
              <Typography variant="heading" weight="heavy">{o.photo_request_id ? word("common.yourBillIsReady") : word("common.theShopSuggestedChanges")}</Typography>
              <Typography variant="label" tone="muted">
                {word("common.checkTheItemsAnd")}{o.respond_by ? word("common.andAcceptBy", { respond_by: time(o.respond_by) }) : ""}{word("common.decliningCancelsTheOrder")}
              </Typography>
              {billUrl ? (
                <Pressable onPress={() => void WebBrowser.openBrowserAsync(billUrl)} accessibilityRole="imagebutton" accessibilityLabel={word("common.theShopSBill")}>
                  <Image source={{ uri: billUrl }} cachePolicy="memory" style={s.billPhoto} contentFit="contain" transition={150} />
                </Pressable>
              ) : null}
              <View style={s.options}>
                {(["cod", "upi"] as const).filter((m) => (onlineOk || m === "cod") && !(m === "cod" && codOff)).map((m) => (
                  <OptionCard
                    key={m}
                    icon={m === "cod" ? "cash-outline" : "phone-portrait-outline"}
                    title={m === "cod" ? word("common.payOnDelivery") : word("common.payOnlineNow")}
                    subtitle={m === "cod" ? word("common.cashOrUpiWhen") : word("common.upiFirstCardsAnd")}
                    selected={chosenPay === m}
                    onPress={() => setPayBy(m)}
                  />
                ))}
              </View>
              <View style={s.actions}>
                <Button
                  title={word("order.accept", { total: formatInr(o.total) })}
                  loading={respond.isPending && respond.variables === true}
                  disabled={respond.isPending}
                  onPress={() => respond.mutate(true)}
                  style={{ flex: 1 }}
                />
                <Button
                  title={word("common.decline")}
                  variant="secondary"
                  loading={respond.isPending && respond.variables === false}
                  disabled={respond.isPending}
                  onPress={() =>
                    Alert.alert(word("order.declineThisOrder"), word("order.decliningCancelsTheOrder"), [
                      { text: word("order.keepReviewing"), style: "cancel" },
                      { text: word("common.decline"), style: "destructive", onPress: () => respond.mutate(false) },
                    ])
                  }
                />
              </View>
            </View>
          ) : null}

          {o.status === "pending_payment" && o.payment_method !== "cod" ? (
            <View style={[s.card, s.highlight]}>
              <Typography variant="heading" weight="heavy">{word("common.paymentDue")}</Typography>
              <Typography variant="label" tone="muted">{word("common.yourOrderIsConfirmed")}{formatInr(amountDue(o))}{o.wallet_paid ? word("common.isPaidFromYour", { wallet_paid: formatInr(o.wallet_paid) }) : ""}{o.respond_by ? word("common.by2", { respond_by: time(o.respond_by) }) : ""}{word("common.toKeepIt")}</Typography>
              <Button title={word("order.payNow", { o: formatInr(amountDue(o)) })} fullWidth loading={pay.isPending} onPress={() => pay.mutate()} style={{ marginTop: 8 }} />
            </View>
          ) : null}

          {/* standing build (0173): a prepaid standing order's bill, made as it left the shop. */}
          {standingBillPayable(o) ? (
            <View style={[s.card, s.highlight]}>
              <Typography variant="heading" weight="heavy">{word("common.yourBill")}{formatInr(amountDue(o))}</Typography>
              <Typography variant="label" tone="muted">{STANDING_BILL_PAY_TEXT}</Typography>
              <Button title={word("order.payNow", { o: formatInr(amountDue(o)) })} fullWidth loading={pay.isPending} onPress={() => pay.mutate()} style={{ marginTop: 8 }} />
            </View>
          ) : null}

          <View style={s.card}>
            <Typography variant="title">{STATUS_LABEL[o.status]}</Typography>
            {isActive(o.status) && twoDay.data?.window && !twoDay.data.live ? (
              <TwoDayWindowLine state={twoDay.data} />
            ) : isActive(o.status) && o.slot_start && o.slot_end ? (
              <Typography tone="muted">{word("order.deliverySlot")}{formatSlot({ slot_start: o.slot_start, slot_end: o.slot_end })}</Typography>
            ) : isActive(o.status) && o.promised_at ? (
              <>
                <Typography tone="muted">{word("order.arrivingBy")}{time(o.promised_at)}</Typography>
                <DeliveryEstimate orderId={o.id} />
              </>
            ) : o.delivered_at ? (
              <Typography tone="muted">{word("order.deliveredAt")}{time(o.delivered_at)}</Typography>
            ) : o.cancel_reason ? (
              <Typography tone="muted">{o.cancel_reason}</Typography>
            ) : null}

            {isActive(o.status) || o.status === "delivered" ? (
              <View style={{ marginTop: 12 }}>
                <Timeline status={o.status} events={events} />
              </View>
            ) : null}

            {isActive(o.status) ? (
              <Typography variant="caption" tone="muted" style={{ marginTop: 8 }}>{word("order.placedOrdersCannotBe")}</Typography>
            ) : null}
            {o.status === "delivered" && o.delivered_at && Date.parse(o.delivered_at) > now - 14 * 86_400_000 ? (
              <View style={s.stars} accessibilityRole="radiogroup" accessibilityLabel={word("common.rateThisOrder")}>
                <Typography variant="caption" tone="muted">{rating.data ? word("common.yourRating") : word("common.rateThisOrder")}</Typography>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable key={n} disabled={rate.isPending} onPress={() => rate.mutate(n)} accessibilityRole="radio" accessibilityLabel={word("common.star", { n, value: n > 1 ? word("common.s") : "" })} accessibilityState={{ checked: (rating.data ?? 0) >= n }} hitSlop={6}>
                    <Ionicons name={(rating.data ?? 0) >= n ? "star" : "star-outline"} size={26} color={(rating.data ?? 0) >= n ? c.gold : c.muted} />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>

          {/* An open order can be followed by the person it is for (or anyone the customer chooses). */}
          {isActive(o.status) && !reviewing ? <ShareOrder orderId={o.id} receiverName={receiver} forOther={forOther} /> : null}

          <OrderWait orderId={o.id} status={o.status} />
          <OrderCold orderId={o.id} status={o.status} />
          {isActive(o.status) && !reviewing ? <DoorCode orderId={o.id} status={o.status} /> : null}
          {o.status === "cancelled" ? <PenaltyNote orderId={o.id} /> : null}
          {o.status === "delivered" && o.rider_id ? <RateDelivery orderId={o.id} /> : null}

          {/* twoday build (0194): the slot change and the redelivery choice. */}
          {twoDay.data && isActive(o.status) ? <TwoDayChoices orderId={o.id} state={twoDay.data} /> : null}
          {/* A 2-day order shows its window until pickup, then the live map (point 218). */}
          {isActive(o.status) && !reviewing && (o.channel !== "two_day" || ["picked_up", "out_for_delivery"].includes(o.status)) ? (
            <MapOrFallback orderId={o.id} riderId={["picked_up", "out_for_delivery"].includes(o.status) ? o.rider_id : null} riderAssigned={!!o.rider_id} status={o.status} destination={{ lat: o.address_snapshot.lat, lng: o.address_snapshot.lng }} />
          ) : null}

          <View style={s.card}>
            <View style={s.titleRow}>
              <Typography variant="heading" weight="heavy" style={{ flex: 1 }}>{word("common.deliveringTo")}</Typography>
              {forOther && forWho ? <Tag label={word("common.for3", { forWho })} tone="cream" /> : null}
            </View>
            <Typography variant="label" weight="semibold">
              {forOther && receiver ? receiver : o.address_snapshot.label === "other" ? word("order.address") : o.address_snapshot.label.charAt(0).toUpperCase() + o.address_snapshot.label.slice(1)}
            </Typography>
            <Typography variant="caption" tone="muted">{[o.address_snapshot.line1, o.address_snapshot.line2, o.address_snapshot.landmark, o.address_snapshot.city, o.address_snapshot.pincode].filter(Boolean).join(", ")}</Typography>
            {/* heavy build: "3rd floor, no lift" (orders before, or an address saved before, show none). */}
            {floorLiftLine(o.address_snapshot) ? <Typography variant="caption" tone="muted">{floorLiftLine(o.address_snapshot)}</Typography> : null}
            {forOther && isActive(o.status) ? <Typography variant="caption" tone="muted">{word("order.theDeliveryPartnerCalls")}{forWho ?? word("common.them")}{word("order.firstAndYouOnly")}</Typography> : null}
            {o.customer_note ? <Typography variant="caption" tone="muted" style={{ marginTop: 4 }}>{word("common.note")}{o.customer_note}</Typography> : null}
            {/* b2border (0151): a Business order's delivery time inside the receiving hours, and where it came from. */}
            {orderWindowWords(o) ? <Typography variant="caption" weight="semibold" style={{ marginTop: 4 }}>{word("common.deliveryTime2")}{orderWindowWords(o)}</Typography> : null}
            {o.standing_order_id ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Typography variant="caption" tone="muted">{word("order.fromYourStandingOrder")}</Typography>
                <Button title={word("common.seeTheWeek")} variant="ghost" size="sm" onPress={() => router.push("/account/standing")} />
              </View>
            ) : null}
          </View>

          <View style={s.card}>
            <Typography variant="heading" weight="heavy" style={{ marginBottom: 4 }}>{o.order_items.length} {o.order_items.length === 1 ? word("common.item3") : word("common.items2")}</Typography>
            {o.order_items.map((i, n) => (
              <View key={i.id} style={[s.item, n > 0 && s.itemLine, i.change === "removed" && s.removed]}>
                <ProductImage uri={i.image_url} size={44} />
                <View style={{ flex: 1 }}>
                  <Typography variant="label" numberOfLines={2} style={i.change === "removed" ? s.strike : undefined}>{i.name}</Typography>
                  <Typography variant="caption" tone={i.change ? "gold" : "muted"}>{quantityLine(i, o.order_items)}</Typography>
                  {o.status === "delivered" && i.product_id && i.change !== "removed" && o.order_items.find((x) => x.product_id === i.product_id && x.change !== "removed") === i ? (
                    <RateItem key={`${i.product_id}:${ratingOf.get(i.product_id)?.rating ?? 0}`} productId={i.product_id} orderId={o.id} mine={ratingOf.get(i.product_id)} />
                  ) : null}
                </View>
                <Typography variant="label" weight="heavy">{formatInr(i.line_total)}</Typography>
              </View>
            ))}
          </View>

          <OrderBill orderId={o.id} />
          {/* b2bbill build (0155): the shop's GST tax invoice of a B2B order (off until delivered). */}
          <TaxInvoiceButton order={o} />

          <Button title={word("order.orderTheseAgain")} fullWidth onPress={() => void reorder(o)} style={{ marginTop: 8 }} />
          {/* leftovers build: a delivered Business order can become a standing order with its items. */}
          {o.channel === "b2b" && o.status === "delivered" && !o.standing_order_id ? (
            <Button title={word("order.repeatIt")} accessibilityLabel={word("order.repeatItAsA")} variant="secondary" fullWidth
              onPress={() => router.push({ pathname: "/account/standing-setup", params: { from: o.id } })} />
          ) : null}
          {openTickets.map((t) => (
            <Pressable key={t.id} onPress={() => router.push({ pathname: "/help/[id]", params: { id: t.id } })} style={s.ticket} accessibilityRole="button">
              <Ionicons name="chatbubbles-outline" size={22} color={c.primaryInk} />
              <View style={{ flex: 1 }}>
                <Typography variant="label" weight="semibold">{word("common.helpRequest")}{t.ticket_number}{word("common.inProgress")}</Typography>
                <Typography variant="caption" tone="muted">{TICKET_STATUS_CUSTOMER[t.status]}</Typography>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.muted} />
            </Pressable>
          ))}
          {isPendingOrder(o) ? (
            <Button title={word("order.needHelpContactSupport")} variant="ghost" fullWidth onPress={() => router.push("/account/support")} />
          ) : (
            <Button
              title={word("common.getHelpWithThis")}
              variant="ghost"
              fullWidth
              left={<Ionicons name="help-buoy-outline" size={18} color={c.primaryInk} />}
              onPress={() => router.push({ pathname: "/help/new", params: { orderId: o.id } })}
            />
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.line },
    round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
    scroll: { padding: 12, gap: 12 },
    notice: { marginTop: 40, paddingHorizontal: 16, gap: 12, alignItems: "center" },
    success: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: t.radius.tile, backgroundColor: c.mint },
    tick: { width: t.fs(40), height: t.fs(40), borderRadius: t.fs(20), backgroundColor: c.primary, alignItems: "center", justifyContent: "center" },
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 4 },
    titleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
    stars: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 12 },
    item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
    itemLine: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    removed: { opacity: 0.6 },
    strike: { textDecorationLine: "line-through" },
    info: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: t.radius.tile, backgroundColor: c.cream },
    highlight: { borderColor: c.gold, borderWidth: 1.5, gap: 8 },
    billPhoto: { width: "100%", height: 320, marginTop: 4, borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.sunken },
    options: { gap: 8, marginTop: 4 },
    actions: { flexDirection: "row", gap: 8, marginTop: 4 },
    ticket: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.primaryInk, backgroundColor: c.mint },
  }),
);
