import Ionicons from "@expo/vector-icons/Ionicons";
import { distanceMetres, firstName, formatSlot, maskPhone, STATUS_LABEL, type Order } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { DoorCard } from "@/components/DoorCard";
import { MapOrFallback } from "@/components/MapOrFallback";
import { ProblemCard } from "@/components/ProblemCard";
import { RiderAssistant } from "@/components/RiderAssistant";
import { RiderHelp } from "@/components/RiderHelp";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { RIDER_CAN_DECLINE, RIDER_NEXT, doorApi, forOthersApi, riderApi } from "@/lib/api";
import { openInMaps, openUrl } from "@/lib/maps";
import { useRiderAssistantOn } from "@/lib/assistant";
import { currentPosition, sendPositionNow } from "@/lib/location";
import { goBack } from "@/lib/nav";
import { STORE_KIND_LABEL, amountToCollect, fetchStores } from "@/lib/orders";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { tapError } from "@/lib/taps";
import { formatInr } from "@ration/shared";

const ORDER_COLUMNS = "id, order_number, user_id, store_id, status, payment_method, subtotal, discount, delivery_fee, handling_fee, tip, total, coupon_code, promised_at, delivered_at, cancelled_at, cancel_reason, rider_id, customer_note, channel, slot_start, slot_end, wallet_paid, for_whom, address_snapshot, created_at, order_items(id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)";

const STEP_LABEL: Record<string, string> = { picked_up: "Picked up from store", out_for_delivery: "Start delivery", delivered: "Delivered to customer" };

type CollectedVia = "cash" | "upi";
const VIA_CHOICES: { via: CollectedVia; title: string; hint: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { via: "cash", title: "Cash", hint: "Customer paid you in cash", icon: "cash-outline" },
  { via: "upi", title: "UPI", hint: "Customer paid to RationMart's QR", icon: "qr-code-outline" },
];

export default function RiderOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  // Each tap goes live and says whether it went through (never kept to send later).
  const [done, setDone] = useState<string | null>(null);
  const [via, setVia] = useState<CollectedVia | null>(null);
  // At the door (0073): the delivery code where it is needed, and a reason when away from the pin.
  const [code, setCode] = useState("");
  const [away, setAway] = useState(false);
  const [awayReason, setAwayReason] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const order = useQuery({
    queryKey: queryKeys.order(id),
    queryFn: async () => {
      const { data, error: e } = await supabase.from("orders").select(ORDER_COLUMNS).eq("id", id).maybeSingle();
      if (e) throw e;
      return data as unknown as Order | null;
    },
    enabled: !!id,
    // Keeps the next step current while waiting at the store (the Deliveries tab's live updates refresh it too).
    refetchInterval: 20_000,
  });
  const storeId = order.data?.store_id;
  const store = useQuery({ queryKey: queryKeys.stores(storeId ? [storeId] : []), queryFn: async () => (await fetchStores([storeId!]))[0] ?? null, enabled: !!storeId, staleTime: 10 * 60_000 });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.order(id) });
    void qc.invalidateQueries({ queryKey: queryKeys.active });
    void qc.invalidateQueries({ queryKey: queryKeys.summary });
  };
  // Notes the store or support marked "show to rider" (0086); other private notes never come here.
  const staffNotes = useQuery({
    queryKey: ["rider-order-notes", id],
    queryFn: async () => {
      const { data, error: e } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Error | null }> }).rpc("rider_order_notes", { p_order_id: id });
      if (e) throw e;
      return (data ?? []) as { body: string; created_at: string }[];
    },
    enabled: !!id,
    refetchInterval: 60_000,
  });
  // Cold items (0088): in the insulated bag, delivered first.
  const cold = useQuery({
    queryKey: ["rider-order-cold", id],
    queryFn: async () => {
      const { data, error: e } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Error | null }> }).rpc("order_cold", { p_order_id: id });
      if (e) throw e;
      return data as { frozen: number; chilled: number } | null;
    },
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
  // For family or someone else (0120): who receives it and who ordered it, numbers only while it is open.
  const forOther = !!order.data?.for_whom && order.data.for_whom !== "me";
  const contacts = useQuery({ queryKey: ["rider-order-contacts", id], queryFn: () => forOthersApi.rider.contacts(id), enabled: !!id && forOther, staleTime: 60_000 });
  const atDoor = order.data?.status === "picked_up" || order.data?.status === "out_for_delivery";
  const door = useQuery({ queryKey: ["rider-door", id], queryFn: () => doorApi.rider.state(id), enabled: !!id && atDoor, refetchInterval: 20_000 });
  const pull = usePullRefresh(async () => {
    await Promise.all([order.refetch(), atDoor ? door.refetch() : Promise.resolve(), forOther ? contacts.refetch() : Promise.resolve()]);
  });
  // The rider assistant (AI feature rider_assistant): voice commands, each confirmed on a card.
  const assistantOn = useRiderAssistantOn();
  // A failed tap re-reads the order: if the step did reach the server, the screen shows it done.
  const failed = (e: unknown) => {
    setDone(null);
    setError(tapError(e));
    refresh();
  };
  const advance = useMutation({
    mutationFn: (s: keyof typeof STEP_LABEL) => riderApi.advance(id, s as Order["status"]),
    onMutate: () => { setError(null); setDone(null); },
    onSuccess: (_d, s) => { setDone(`Done: ${STEP_LABEL[s].toLowerCase()}.`); refresh(); },
    onError: failed,
  });
  // Delivery always goes through completeDelivery: pay-on-delivery orders must say how the customer paid,
  // and the door rules apply (the server checks the location sent just before).
  const complete = useMutation({
    mutationFn: async (v?: CollectedVia) => {
      await sendPositionNow();
      return riderApi.completeDelivery(id, v, undefined, { code: code.trim() || undefined, awayReason: away ? awayReason.trim() || undefined : undefined });
    },
    onSuccess: () => {
      refresh();
      Alert.alert("Delivered", "Nice work. The order is complete.");
      goBack();
    },
    onError: (e) => {
      const m = e instanceof Error ? e.message : "";
      if (m.startsWith("AWAY_REASON_REQUIRED")) setAway(true);
      if (m.startsWith("AWAY_REASON_REQUIRED") || m === "CODE_REQUIRED") setNeedCode(true);
      failed(e);
      void door.refetch();
    },
  });
  const decline = useMutation({
    mutationFn: (reason: string) => riderApi.decline(id, reason),
    onSuccess: () => {
      refresh();
      void qc.invalidateQueries({ queryKey: queryKeys.pool });
      goBack();
    },
    onError: failed,
  });
  // "Call customer" is logged before the phone dials (the record at the door); a slow network never stops the call.
  const dial = (tel: string | null | undefined, logCall: () => Promise<unknown>) => {
    if (!tel) return;
    const log = atDoor ? logCall().then(() => void door.refetch()).catch(() => undefined) : Promise.resolve();
    void Promise.race([log, new Promise((r) => setTimeout(r, 3000))]).then(() => openUrl(`tel:${tel}`));
  };
  const callCustomer = (tel: string | null | undefined) => dial(tel, () => doorApi.rider.logCall(id));
  // The person who ordered, for family or someone else: logged with a note saying who was called.
  const callOrderer = (tel: string | null | undefined) => dial(tel, () => forOthersApi.rider.logCallOrderer(id));
  const askDecline = () =>
    // Android shows at most three alert buttons.
    Alert.alert("Decline this delivery?", "It will go to the next available partner and won't come back to you.", [
      { text: "Keep it", style: "cancel" },
      { text: "Vehicle problem", onPress: () => decline.mutate("Vehicle problem") },
      { text: "Other reason", style: "destructive", onPress: () => decline.mutate("Other") },
    ]);

  // Ready to hand over: is the rider away from the customer's pin? (The server decides; this only shows the fields early.)
  const handover = order.data?.status === "out_for_delivery";
  const pinLat = order.data?.address_snapshot.lat;
  const pinLng = order.data?.address_snapshot.lng;
  const radiusM = door.data?.radius_m;
  useEffect(() => {
    if (!handover || pinLat == null || pinLng == null || !radiusM) return;
    let live = true;
    void currentPosition().then((p) => {
      if (live && p && distanceMetres(p, { lat: pinLat, lng: pinLng }) > radiusM) setAway(true);
    });
    return () => {
      live = false;
    };
  }, [handover, pinLat, pinLng, radiusM]);

  const backButton = (
    <Pressable onPress={() => goBack()} hitSlop={10} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
      <Ionicons name="arrow-back" size={24} color={colors.text} />
    </Pressable>
  );
  const o = order.data;
  // A failed background refresh keeps showing the order already loaded.
  if (!o) {
    return (
      <Screen padded={false} edges={["top", "bottom"]} keyboard>
        <View style={styles.header}>{backButton}</View>
        <View style={styles.state}>
          {order.isLoading ? (
            <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
          ) : order.isError ? (
            <>
              <Typography tone="danger" center>Could not load this order.</Typography>
              <Typography variant="caption" tone="muted" center>Check your internet connection and try again.</Typography>
              <Button title="Try again" onPress={pull.onRefresh} />
            </>
          ) : (
            <>
              <Typography tone="muted" center>This order is no longer assigned to you.</Typography>
              <Button title="Back to deliveries" onPress={() => router.replace("/(tabs)")} />
            </>
          )}
        </View>
      </Screen>
    );
  }
  const a = o.address_snapshot;
  const next = RIDER_NEXT[o.status];
  const who = forOther ? contacts.data : null;
  const phone = who ? who.receiver_phone : a.recipient_phone;
  // "Hand to Ravi Kumar", "Call Ravi", "Ordered by Lakshmi".
  const receiver = (who?.receiver_name || a.recipient_name || who?.for_name || a.for_name || "the receiver").trim();
  const receiverFirst = firstName(receiver) ?? "the receiver";
  const orderer = who?.orderer_first_name ?? null;
  const collect = amountToCollect(o);
  const codeNeeded = (!!door.data?.code_required && !door.data.code_override) || needCode || away;
  const open = o.status !== "delivered" && o.status !== "cancelled";
  const pickup = store.data;
  const place = pickup ? (STORE_KIND_LABEL[pickup.kind] ?? "Store").toLowerCase() : "store";
  // Before pickup the map leads to the store; after, to the customer.
  const toStore = !!pickup && (o.status === "accepted" || o.status === "packing" || o.status === "ready");
  const destination = toStore && pickup ? { lat: pickup.lat, lng: pickup.lng } : { lat: a.lat, lng: a.lng };
  const confirmDelivered = (v?: CollectedVia) =>
    Alert.alert(forOther ? `Delivered to ${receiverFirst}?` : "Delivered to the customer?", collect > 0 && v ? `You collected ${formatInr(collect)} by ${v === "cash" ? "cash" : "UPI"}.` : "Only confirm once the customer has the order.", [
      { text: "Not yet", style: "cancel" },
      { text: "Yes, delivered", onPress: () => complete.mutate(v) },
    ]);
  const slot = o.channel === "two_day" && o.slot_start && o.slot_end ? formatSlot({ slot_start: o.slot_start, slot_end: o.slot_end }) : null;

  return (
    <Screen padded={false} edges={["top", "bottom"]} keyboard>
      <View style={styles.header}>
        {backButton}
        <Typography variant="heading" accessibilityRole="header">Order #{o.order_number}</Typography>
        <View style={styles.back} />
      </View>
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={colors.primary} />}>
        <View style={styles.statusRow}>
          <View style={styles.badge}><Typography variant="label" weight="semibold" style={{ color: colors.primary }}>{STATUS_LABEL[o.status]}</Typography></View>
          {slot ? <Typography variant="caption" tone="muted">Slot {slot}</Typography> : o.promised_at ? <Typography variant="caption" tone="muted">Deliver by {new Date(o.promised_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</Typography> : null}
        </View>

        {forOther && open ? (
          <View style={styles.forOther} accessibilityRole="summary">
            <Ionicons name="people-outline" size={26} color={colors.textOnAccent} />
            <View style={{ flex: 1 }}>
              <Typography variant="label" weight="bold" style={{ color: colors.textOnAccent }}>{o.for_whom === "family" ? "For their family" : "For someone else"}</Typography>
              <Typography variant="caption" style={{ color: colors.textOnAccent }}>Hand it to {receiver}, not the person who ordered</Typography>
            </View>
          </View>
        ) : null}

        {open ? (
          <View style={[styles.collect, { backgroundColor: collect > 0 ? colors.accentTint : colors.successTint }]}>
            <Typography variant="title" style={{ color: collect > 0 ? colors.goldText : colors.success }}>{collect > 0 ? `Collect ${formatInr(collect)}` : "Prepaid"}</Typography>
            <Typography variant="caption" tone="muted">{collect > 0 ? "Cash, or UPI to RationMart's QR" : "Nothing to collect"}</Typography>
          </View>
        ) : null}

        {open && cold.data && cold.data.frozen + cold.data.chilled > 0 ? (
          <View style={[styles.note, { backgroundColor: colors.primaryTint }]}>
            <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Cold items: insulated bag, deliver first</Typography>
            <Typography variant="caption" tone="muted">{cold.data.frozen ? "Frozen" : "Chilled"} items in this order. Keep them in the insulated bag and make this stop first.</Typography>
          </View>
        ) : null}

        {o.status === "accepted" || o.status === "packing" ? (
          <View style={styles.note}>
            <Typography variant="label" weight="semibold">Head to the {place}</Typography>
            <Typography variant="caption" tone="muted">This order was assigned to you while it is being packed. Pick it up as soon as it is ready.</Typography>
          </View>
        ) : null}

        {open && assistantOn ? (
          <RiderAssistant
            order={o}
            collect={collect}
            phone={phone ?? null}
            actions={{
              pickedUp: () => advance.mutate("picked_up"),
              startDelivery: () => advance.mutate("out_for_delivery"),
              deliver: (v) => complete.mutate(v),
              call: () => callCustomer(phone),
              arrived: () =>
                void sendPositionNow()
                  .then(() => doorApi.rider.arrived(id))
                  .then(() => void door.refetch(), failed),
              navigate: () => (toStore && pickup ? openInMaps(pickup, pickup.name) : openInMaps(a, a.recipient_name || "Customer")),
            }}
          />
        ) : null}

        {o.status === "out_for_delivery" ? <DoorCard orderId={id} state={door.data} onCall={() => callCustomer(phone)} onChanged={() => void door.refetch()} /> : null}

        {open ? <MapOrFallback destination={destination} /> : null}

        {pickup ? (
          <View style={styles.card}>
            <Typography variant="caption" tone="muted">Pick up from · {STORE_KIND_LABEL[pickup.kind] ?? "Store"}</Typography>
            <Typography variant="heading">{pickup.name}</Typography>
            <Typography tone="muted">{pickup.address}</Typography>
            <View style={styles.actions}>
              <Button title="Open in maps" variant="secondary" left={<Ionicons name="map" size={16} color={colors.primary} />} onPress={() => openInMaps(pickup, pickup.name)} style={{ flex: 1 }} />
            </View>
          </View>
        ) : null}

        {forOther && open ? (
          <View style={styles.card}>
            <Typography variant="caption" tone="muted">Hand to</Typography>
            <View style={styles.person}>
              <View style={{ flex: 1 }}>
                <Typography variant="heading">{receiver}</Typography>
                {/* Masked, as for every customer; Call dials it. Hidden once the order is delivered. */}
                <Typography variant="caption" tone="muted">Receiver{phone ? ` · ${maskPhone(phone)}` : ""}</Typography>
              </View>
              <Button title={`Call ${receiverFirst}`} variant="primary" left={<Ionicons name="call" size={16} color={colors.textOnPrimary} />} disabled={!phone} onPress={() => callCustomer(phone)} accessibilityLabel={phone ? `Call ${receiver}` : `No phone number for ${receiver}`} />
            </View>
            {orderer ? (
              <View style={[styles.person, styles.ordered]}>
                <View style={{ flex: 1 }}>
                  <Typography variant="label" weight="semibold">Ordered by {orderer}</Typography>
                  <Typography variant="caption" tone="muted">Call only if {receiverFirst} doesn&apos;t pick up</Typography>
                </View>
                <Button title={`Call ${orderer}`} variant="secondary" size="sm" disabled={!who?.orderer_phone} onPress={() => callOrderer(who?.orderer_phone)} accessibilityLabel={`Call ${orderer}, who ordered, only if ${receiverFirst} doesn't pick up`} />
              </View>
            ) : contacts.isError ? <Typography variant="caption" tone="danger">Could not load who ordered. Pull down to try again.</Typography> : null}
          </View>
        ) : null}

        <View style={styles.card}>
          <Typography variant="caption" tone="muted">Deliver to</Typography>
          {forOther && open ? (
            <>
              <Typography variant="heading">{[a.line1, a.line2].filter(Boolean).join(", ")}</Typography>
              <Typography tone="muted">{[a.landmark, a.city, a.pincode].filter(Boolean).join(", ")}{who?.location_shared ? ` · location shared by ${receiverFirst}` : ""}</Typography>
            </>
          ) : (
            <>
              <Typography variant="heading">{a.recipient_name || "Customer"}</Typography>
              <Typography tone="muted">{[a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(", ")}</Typography>
              {/* The number is shown masked; Call dials it. After delivery the order (and its address) leaves the app. */}
              {phone ? <Typography variant="caption" tone="muted">Phone {maskPhone(phone)}</Typography> : null}
            </>
          )}
          {o.customer_note ? <View style={styles.note}><Typography variant="caption">Note: {o.customer_note}</Typography></View> : null}
          {staffNotes.data?.map((n, i) => <View key={i} style={styles.note}><Typography variant="caption">From the store: {n.body}</Typography></View>)}
          <View style={styles.actions}>
            <Button title="Navigate" variant="primary" left={<Ionicons name="navigate" size={16} color={colors.textOnPrimary} />} onPress={() => openInMaps(a, a.recipient_name || "Customer")} style={{ flex: 1 }} />
            {forOther && open ? null : (
              <Button title="Call" variant="secondary" left={<Ionicons name="call" size={16} color={colors.primary} />} disabled={!phone} onPress={() => callCustomer(phone)} style={{ flex: 1 }} accessibilityLabel={phone ? `Call ${a.recipient_name || "the customer"}` : "No phone number for this customer"} />
            )}
          </View>
        </View>

        <View style={styles.card}>
          <Typography variant="heading">{o.order_items.length} {o.order_items.length === 1 ? "item" : "items"}</Typography>
          {o.order_items.map((i) => (
            <View key={i.id} style={styles.item}><Typography variant="label" style={{ flex: 1 }}>{i.name} <Typography variant="caption" tone="muted">· {i.unit_label}</Typography></Typography><Typography variant="label" weight="bold">× {i.quantity}</Typography></View>
          ))}
          <View style={[styles.item, { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm }]}>
            <Typography variant="label" weight="bold" style={{ flex: 1 }}>{collect > 0 ? "Collect cash/UPI" : "Prepaid"}</Typography>
            <Typography variant="heading" style={{ color: collect > 0 ? colors.goldText : colors.success }}>{collect > 0 ? formatInr(collect) : "✓"}</Typography>
          </View>
          {o.tip > 0 ? <Typography variant="caption" tone="success">Customer added a tip of {formatInr(o.tip)}</Typography> : null}
        </View>

        {next === "delivered" && collect > 0 ? (
          <View style={styles.card}>
            <Typography variant="title" style={{ color: colors.goldText }}>Collect {formatInr(collect)}</Typography>
            <Typography variant="caption" tone="muted">How did the customer pay?</Typography>
            <View style={styles.actions}>
              {VIA_CHOICES.map((c) => (
                <Pressable key={c.via} accessibilityRole="radio" accessibilityState={{ checked: via === c.via }} accessibilityLabel={`${c.title}: ${c.hint}`} onPress={() => { setError(null); setVia(c.via); }} style={[styles.choice, via === c.via && styles.choiceOn]}>
                  <Ionicons name={c.icon} size={32} color={via === c.via ? colors.primary : colors.textMuted} />
                  <Typography variant="heading">{c.title}</Typography>
                  <Typography variant="caption" tone="muted" center>{c.hint}</Typography>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {next === "delivered" && (codeNeeded || away) ? (
          <View style={styles.card}>
            {away ? (
              <>
                <Typography variant="label" weight="semibold">You are away from the customer&apos;s pin</Typography>
                <Typography variant="caption" tone="muted">Deliver here only if the customer is with you. Write why; support sees it.</Typography>
                <TextField label="Why here?" value={awayReason} onChangeText={setAwayReason} placeholder="e.g. Customer met me at the main gate" maxLength={300} />
              </>
            ) : null}
            {codeNeeded ? (
              <TextField
                label="Delivery code"
                hint={forOther && orderer ? `Ask ${receiverFirst}. If they don't have it, ${orderer} can read it from their order page.` : "Ask the customer: it is on their order page."}
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 4))}
                keyboardType="number-pad"
                maxLength={4}
                placeholder="4 digits"
              />
            ) : null}
            {door.data?.code_locked ? <Typography variant="caption" tone="danger">Too many wrong codes. Call support: an admin can let this order go without the code.</Typography> : null}
          </View>
        ) : null}

        {error ? <Typography variant="label" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
        {done && !error ? <Typography variant="label" tone="success" accessibilityLiveRegion="polite">{done}</Typography> : null}
        {next === "delivered" ? (
          <Button
            title={collect > 0 ? (via ? `Delivered · ${formatInr(collect)} by ${via === "cash" ? "cash" : "UPI"}` : "Choose cash or UPI") : forOther ? `Delivered to ${receiverFirst}` : STEP_LABEL.delivered}
            variant="accent"
            size="lg"
            fullWidth
            disabled={(collect > 0 && !via) || (codeNeeded && code.length !== 4) || (away && !awayReason.trim())}
            loading={complete.isPending}
            onPress={() => {
              setError(null);
              confirmDelivered(collect > 0 && via ? via : undefined);
            }}
          />
        ) : null}
        {next === "delivered" && forOther ? <Typography variant="caption" tone="muted" center>{receiverFirst}&apos;s number is hidden once you mark it delivered.</Typography> : null}
        {next === "delivered" ? null : next ? (
          <Button
            title={STEP_LABEL[next]}
            variant="accent"
            size="lg"
            fullWidth
            loading={advance.isPending}
            onPress={() => advance.mutate(next)}
          />
        ) : null}
        {RIDER_CAN_DECLINE.includes(o.status) ? <Button title="Decline delivery" variant="ghost" fullWidth loading={decline.isPending} onPress={askDecline} /> : null}
        {/* No AI needed: a plain button to tell support about a problem once the order is picked up. */}
        {o.status === "picked_up" || o.status === "out_for_delivery" ? <ProblemCard orderId={id} onSent={refresh} /> : null}
        {open ? <RiderHelp orderId={id} /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  state: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  badge: { backgroundColor: colors.primaryTint, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.xs },
  note: { backgroundColor: colors.accentTint, borderRadius: radius.sm, padding: spacing.sm, marginTop: spacing.xs },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs },
  collect: { borderRadius: radius.lg, padding: spacing.lg, gap: 2 },
  forOther: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.accent, borderRadius: radius.lg, padding: spacing.lg },
  person: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.xs },
  ordered: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md, marginTop: spacing.md },
  choice: { flex: 1, alignItems: "center", gap: spacing.xs, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
});
