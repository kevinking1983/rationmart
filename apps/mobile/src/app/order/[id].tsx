import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { OptionCard } from "@/components/checkout/OptionCard";
import { ProductImage } from "@/components/catalog/ProductImage";
import { DeliveryEstimate } from "@/components/orders/DeliveryEstimate";
import { DoorCode } from "@/components/orders/DoorCode";
import { MapOrFallback } from "@/components/orders/MapOrFallback";
import { OrderBill } from "@/components/orders/OrderBill";
import { OrderWait } from "@/components/orders/OrderWait";
import { OrderCold } from "@/components/orders/OrderCold";
import { PenaltyNote } from "@/components/orders/PenaltyNote";
import { RateDelivery } from "@/components/orders/RateDelivery";
import { RateItem } from "@/components/orders/RateItem";
import { browseApi } from "@/lib/api/browse";
import { isActive, STATUS_LABEL, STATUS_STEPS, stepIndex } from "@/components/orders/status";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { b2bApi } from "@/lib/api/b2b";
import { useMyDues } from "@/lib/api/door";
import { coerceOrderError, ordersApi, type OrderItem } from "@/lib/api/orders";
import { isOpenTicket, isPendingOrder, TICKET_STATUS_CUSTOMER, useSupportTickets } from "@/lib/api/support";
import { openCheckout, usePaymentOptions } from "@/lib/payments";
import { registerForPush } from "@/lib/push";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { PAYMENT_CHECKING_MESSAGE, PAYMENT_FAILED_MESSAGE, adjustmentWhere, amountDue, formatSlot, settlePayment } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { goBack } from "@/lib/nav";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** "1 kg × 3", or what the shop changed while the customer reviews it. */
const quantityLine = (i: OrderItem, items: OrderItem[]) =>
  `${i.unit_label} × ${i.change === "reduced" ? `${i.original_quantity} → ${i.quantity}` : i.change === "removed" ? `${i.original_quantity} (not available)` : i.quantity}` +
  (i.change === "substitute" ? ` · substitute for ${items.find((x) => x.id === i.substitute_for)?.name ?? "an item"}` : "");

export default function OrderScreen() {
  const { id, placed } = useLocalSearchParams<{ id: string; placed?: string }>();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const order = useQuery({ queryKey: queryKeys.order(id), queryFn: () => ordersApi.get(id), enabled: !!id });

  // Live status: the orders table is in the realtime publication and RLS scopes it to the owner.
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
    onError: (e) => Alert.alert("Could not save the rating", coerceOrderError(e)),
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
    if (outcome === "failed") Alert.alert("Payment did not go through", PAYMENT_FAILED_MESSAGE);
    if (outcome === "checking") Alert.alert("Checking your payment", PAYMENT_CHECKING_MESSAGE);
  };
  // Money given back without a ticket: "₹80 refunded: Amul Butter was out of stock".
  const adjustments = useQuery({ queryKey: ["order-adjustments", id], queryFn: () => ordersApi.adjustments(id), enabled: !!id && !!userId });
  const pay = useMutation({ mutationFn: payOnline, onSettled: refresh, onError: (e) => Alert.alert("Payment failed", coerceOrderError(e)) });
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
    onError: (e) => Alert.alert("Could not update the order", coerceOrderError(e)),
  });
  const billPhotoPath = order.data?.bill_photo_path ?? null;
  const billUrl = useQuery({ queryKey: ["bill-photo", billPhotoPath], queryFn: () => b2bApi.photoUrl(billPhotoPath!), enabled: !!billPhotoPath, staleTime: 30 * 60_000 }).data;

  const o = order.data;
  // Help requests already open on this order (one per issue); new ones start from "Get help".
  const tickets = useSupportTickets(!!o && !isPendingOrder(o));
  const openTickets = (tickets.data ?? []).filter((t) => t.order_id === id && isOpenTicket(t));
  const reviewing = !!o && (o.status === "pending_payment" || o.status.startsWith("awaiting"));
  const chosenPay = payBy ?? (o?.payment_method === "cod" && !codOff ? "cod" : "upi");
  const back = () => goBack("/(tabs)/orders");
  const insets = useSafeAreaInsets();

  const reorder = () => {
    if (!o) return;
    const storeId = useLocation.getState().store?.id;
    if (!storeId) return router.push("/location");
    const add = useCart.getState().add;
    // Only what was actually delivered: lines the shop removed are left out.
    for (const item of o.order_items.filter((i) => i.quantity > 0 && i.change !== "removed")) {
      add(
        { id: item.product_id, slug: "", name: item.name, description: null, unit_label: item.unit_label, mrp: item.mrp, price: item.unit_price, images: item.image_url ? [item.image_url] : [], is_veg: null, category_id: "", brand_name: null, available: 50, orderable: true },
        storeId,
      );
      for (let i = 1; i < item.quantity; i++) useCart.getState().increment(item.product_id);
    }
    router.push("/cart");
  };

  return (
    <Screen padded={false} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={back} hitSlop={12} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header">{o ? `Order #${o.order_number}` : "Order"}</Typography>
        <View style={styles.iconButton} />
      </View>

      {order.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" />
      ) : order.isError ? (
        <View style={styles.notice}>
          <Typography tone="muted" center>Could not load this order. Check your internet connection.</Typography>
          <Button title="Try again" onPress={() => void order.refetch()} />
        </View>
      ) : !o ? (
        <Typography tone="muted" center style={{ marginTop: spacing.xxl }}>We could not find this order.</Typography>
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: spacing.xxxl + insets.bottom }]} showsVerticalScrollIndicator={false}>
          {placed === "1" ? (
            <View style={styles.success}>
              <Ionicons name="checkmark-circle" size={28} color={colors.success} />
              <View style={{ flex: 1 }}>
                <Typography weight="semibold" tone="success">Order placed</Typography>
                <Typography variant="caption" tone="muted">We have sent it to the store. Sit tight; you can follow it here.</Typography>
              </View>
            </View>
          ) : null}

          {adjustments.data?.length ? (
            <View style={styles.success}>
              <Ionicons name="wallet-outline" size={24} color={colors.success} />
              <View style={{ flex: 1 }}>
                {adjustments.data.map((a) => (
                  <Typography key={a.id} variant="label">
                    <Typography variant="label" weight="semibold" tone="success">{a.note}</Typography>
                    {` ${adjustmentWhere(a, o.payment_method)}`}
                  </Typography>
                ))}
              </View>
            </View>
          ) : null}

          {o.status === "awaiting_confirmation" ? (
            <View style={styles.info}>
              <Ionicons name="hourglass-outline" size={22} color={colors.goldText} />
              <Typography variant="label" style={{ flex: 1 }}>
                The shop is checking stock{o.respond_by ? ` (by ${time(o.respond_by)})` : ""}. If anything changes, you will review it here before the order is final.
              </Typography>
            </View>
          ) : null}

          {o.status === "awaiting_customer" ? (
            <View style={[styles.card, styles.highlight]}>
              <Typography variant="heading">{o.photo_request_id ? "Your bill is ready" : "The shop suggested changes"}</Typography>
              <Typography variant="label" tone="muted">
                Check the items and total below{o.respond_by ? `, and accept by ${time(o.respond_by)}` : ""}. Declining cancels the order.
              </Typography>
              {billUrl ? (
                <Pressable onPress={() => void WebBrowser.openBrowserAsync(billUrl)} accessibilityRole="imagebutton" accessibilityLabel="The shop's bill">
                  <Image source={{ uri: billUrl }} style={styles.billPhoto} contentFit="contain" transition={150} />
                </Pressable>
              ) : null}
              <View style={styles.options}>
                {(["cod", "upi"] as const).filter((m) => (onlineOk || m === "cod") && !(m === "cod" && codOff)).map((m) => (
                  <OptionCard
                    key={m}
                    icon={m === "cod" ? "cash-outline" : "phone-portrait-outline"}
                    title={m === "cod" ? "Pay on delivery" : "Pay online now"}
                    subtitle={m === "cod" ? "Cash or UPI when the order arrives" : "UPI first; cards and netbanking too"}
                    selected={chosenPay === m}
                    onPress={() => setPayBy(m)}
                  />
                ))}
              </View>
              <View style={styles.actions}>
                <Button
                  title={`Accept · ${formatInr(o.total)}`}
                  variant="accent"
                  loading={respond.isPending && respond.variables === true}
                  disabled={respond.isPending}
                  onPress={() => respond.mutate(true)}
                  style={{ flex: 1 }}
                />
                <Button
                  title="Decline"
                  variant="secondary"
                  loading={respond.isPending && respond.variables === false}
                  disabled={respond.isPending}
                  onPress={() =>
                    Alert.alert("Decline this order?", "Declining cancels the order.", [
                      { text: "Keep reviewing", style: "cancel" },
                      { text: "Decline", style: "destructive", onPress: () => respond.mutate(false) },
                    ])
                  }
                />
              </View>
            </View>
          ) : null}

          {o.status === "pending_payment" && o.payment_method !== "cod" ? (
            <View style={[styles.card, styles.highlight]}>
              <Typography variant="heading">Payment due</Typography>
              <Typography variant="label" tone="muted">Your order is confirmed. Pay {formatInr(amountDue(o))}{o.wallet_paid ? ` (${formatInr(o.wallet_paid)} is paid from your RationMart wallet)` : ""}{o.respond_by ? ` by ${time(o.respond_by)}` : ""} to keep it.</Typography>
              <Button title={`Pay now · ${formatInr(amountDue(o))}`} variant="accent" fullWidth loading={pay.isPending} onPress={() => pay.mutate()} style={{ marginTop: spacing.sm }} />
            </View>
          ) : null}

          <View style={styles.card}>
            <Typography variant="title">{STATUS_LABEL[o.status]}</Typography>
            {isActive(o.status) && o.slot_start && o.slot_end ? (
              <Typography tone="muted">Delivery slot: {formatSlot({ slot_start: o.slot_start, slot_end: o.slot_end })}</Typography>
            ) : isActive(o.status) && o.promised_at ? (
              <>
                <Typography tone="muted">Arriving by {new Date(o.promised_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</Typography>
                <DeliveryEstimate orderId={o.id} />
              </>
            ) : o.delivered_at ? (
              <Typography tone="muted">Delivered at {new Date(o.delivered_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</Typography>
            ) : o.cancel_reason ? (
              <Typography tone="muted">{o.cancel_reason}</Typography>
            ) : null}

            {isActive(o.status) || o.status === "delivered" ? (
              <View style={styles.steps}>
                {STATUS_STEPS.map((s, i) => {
                  const done = stepIndex(o.status) >= i;
                  return (
                    <View key={s} style={styles.step}>
                      <View style={[styles.stepDot, done && styles.stepDone]}>
                        {done ? <Ionicons name="checkmark" size={12} color={colors.textOnPrimary} /> : null}
                      </View>
                      <Typography variant="caption" tone={done ? "default" : "muted"} center numberOfLines={2}>{STATUS_LABEL[s]}</Typography>
                    </View>
                  );
                })}
                <View style={styles.track} />
              </View>
            ) : null}

            {isActive(o.status) ? (
              <Typography variant="caption" tone="muted" style={{ marginTop: spacing.md }}>Placed orders cannot be cancelled. If something is wrong, use Get help below.</Typography>
            ) : null}
            {o.status === "delivered" && o.delivered_at && Date.parse(o.delivered_at) > now - 14 * 86_400_000 ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: spacing.md }} accessibilityRole="radiogroup" accessibilityLabel="Rate this order">
                <Typography variant="caption" tone="muted">{rating.data ? "Your rating" : "Rate this order"}</Typography>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable key={n} disabled={rate.isPending} onPress={() => rate.mutate(n)} accessibilityRole="radio" accessibilityLabel={`${n} star${n > 1 ? "s" : ""}`} accessibilityState={{ checked: (rating.data ?? 0) >= n }} hitSlop={6}>
                    <Typography style={{ fontSize: 26, color: (rating.data ?? 0) >= n ? colors.rating : colors.textMuted }}>★</Typography>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>

          <OrderWait orderId={o.id} status={o.status} />
          <OrderCold orderId={o.id} status={o.status} />
          {isActive(o.status) && !reviewing ? <DoorCode orderId={o.id} status={o.status} /> : null}
          {o.status === "cancelled" ? <PenaltyNote orderId={o.id} /> : null}
          {o.status === "delivered" && o.rider_id ? <RateDelivery orderId={o.id} /> : null}

          {isActive(o.status) && !reviewing ? (
            <MapOrFallback orderId={o.id} riderId={["picked_up", "out_for_delivery"].includes(o.status) ? o.rider_id : null} riderAssigned={!!o.rider_id} status={o.status} destination={{ lat: o.address_snapshot.lat, lng: o.address_snapshot.lng }} />
          ) : null}

          <View style={styles.card}>
            <Typography variant="heading" style={{ marginBottom: spacing.sm }}>Delivering to</Typography>
            <Typography variant="label" weight="semibold">{o.address_snapshot.label === "other" ? "Address" : o.address_snapshot.label.charAt(0).toUpperCase() + o.address_snapshot.label.slice(1)}</Typography>
            <Typography variant="caption" tone="muted">{[o.address_snapshot.line1, o.address_snapshot.line2, o.address_snapshot.landmark, o.address_snapshot.city, o.address_snapshot.pincode].filter(Boolean).join(", ")}</Typography>
            {o.customer_note ? <Typography variant="caption" tone="muted" style={{ marginTop: spacing.xs }}>Note: {o.customer_note}</Typography> : null}
          </View>

          <View style={styles.card}>
            <Typography variant="heading" style={{ marginBottom: spacing.sm }}>{o.order_items.length} {o.order_items.length === 1 ? "item" : "items"}</Typography>
            {o.order_items.map((i) => (
              <View key={i.id} style={[styles.item, i.change === "removed" && styles.removed]}>
                <ProductImage uri={i.image_url} size={44} />
                <View style={{ flex: 1 }}>
                  <Typography variant="label" numberOfLines={2} style={i.change === "removed" ? styles.strike : undefined}>{i.name}</Typography>
                  <Typography variant="caption" tone={i.change ? "accent" : "muted"}>{quantityLine(i, o.order_items)}</Typography>
                  {o.status === "delivered" && i.product_id && i.change !== "removed" && o.order_items.find((x) => x.product_id === i.product_id && x.change !== "removed") === i ? (
                    <RateItem key={`${i.product_id}:${ratingOf.get(i.product_id)?.rating ?? 0}`} productId={i.product_id} orderId={o.id} mine={ratingOf.get(i.product_id)} />
                  ) : null}
                </View>
                <Typography variant="label" weight="semibold">{formatInr(i.line_total)}</Typography>
              </View>
            ))}
          </View>

          <OrderBill orderId={o.id} />

          <Button title="Reorder these items" variant="primary" fullWidth onPress={reorder} style={{ marginTop: spacing.xl }} />
          {openTickets.map((t) => (
            <Pressable key={t.id} onPress={() => router.push({ pathname: "/help/[id]", params: { id: t.id } })} style={styles.ticket}>
              <Ionicons name="chatbubbles-outline" size={22} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Typography variant="label" weight="semibold">Help request #{t.ticket_number} in progress</Typography>
                <Typography variant="caption" tone="muted">{TICKET_STATUS_CUSTOMER[t.status]}</Typography>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          ))}
          {isPendingOrder(o) ? (
            <Button title="Need help? Contact support" variant="ghost" fullWidth onPress={() => router.push("/account/support")} />
          ) : (
            <Button
              title="Get help with this order"
              variant="ghost"
              fullWidth
              left={<Ionicons name="help-buoy-outline" size={18} color={colors.primary} />}
              onPress={() => router.push({ pathname: "/help/new", params: { orderId: o.id } })}
            />
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  scroll: { padding: spacing.lg, gap: spacing.md },
  iconButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  notice: { marginTop: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md, alignItems: "center" },
  success: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.successTint },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg },
  steps: { flexDirection: "row", marginTop: spacing.lg, position: "relative" },
  step: { flex: 1, alignItems: "center", gap: spacing.xs, zIndex: 1 },
  stepDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  stepDone: { backgroundColor: colors.primary, borderColor: colors.primary },
  track: { position: "absolute", top: 10, left: "12%", right: "12%", height: 2, backgroundColor: colors.border },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  removed: { opacity: 0.6 },
  strike: { textDecorationLine: "line-through" },
  info: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.accentTint },
  highlight: { borderColor: colors.accent, gap: spacing.sm },
  billPhoto: { width: "100%", height: 320, marginTop: spacing.xs, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  options: { gap: spacing.sm, marginTop: spacing.xs },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  ticket: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primaryTint },
});
