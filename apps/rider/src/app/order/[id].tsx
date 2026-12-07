import Ionicons from "@expo/vector-icons/Ionicons";
import { distanceMetres, estimateMinutes, fetchOrderLoad, firstName, formatDistance, formatSlot, maskPhone, riderLoadLine, STATUS_LABEL, type Order } from "@ration/api";
// b2border build (0151): a business drop's name, the B2B label, the receiving hours and the chosen time.
import { businessTypeLabel, deliveryTimeWords, receivingWords } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { DoorCard } from "@/components/DoorCard";
import { MapOrFallback } from "@/components/MapOrFallback";
import { ProblemCard } from "@/components/ProblemCard";
import { RiderAssistant } from "@/components/RiderAssistant";
import { RiderHelp } from "@/components/RiderHelp";
import { BottomBar, Button, Card, Divider, Note, Screen, TextField, TopBar, TopBarFigure, Typography } from "@/components/ui";
import { RIDER_CAN_DECLINE, RIDER_NEXT, doorApi, forOthersApi, riderApi } from "@/lib/api";
import { openInMaps, openUrl } from "@/lib/maps";
import { useRiderAssistantOn } from "@/lib/assistant";
import { currentPosition, sendPositionNow } from "@/lib/location";
import { goBack } from "@/lib/nav";
import { telUrl } from "@/lib/phone";
import { STORE_KIND_LABEL, amountToCollect, fetchStores } from "@/lib/orders";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { tapError } from "@/lib/taps";
import { makeStyles, useTheme } from "@/lib/theme";
import { useRider } from "@/stores/rider";
import { formatInr } from "@ration/shared";

const ORDER_COLUMNS = "id, order_number, user_id, store_id, status, payment_method, subtotal, discount, delivery_fee, handling_fee, carry_bags, tip, total, coupon_code, promised_at, delivered_at, cancelled_at, cancel_reason, rider_id, customer_note, channel, slot_start, slot_end, business_snapshot, deliver_from, deliver_to, standing_order_id, wallet_paid, redelivery_fee, for_whom, address_snapshot, created_at, order_items(id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)";

const STEP_LABEL: Record<string, string> = { picked_up: "Picked up from store", out_for_delivery: "Start delivery", delivered: "Delivered to customer" };

type CollectedVia = "cash" | "upi";
const VIA_CHOICES: { via: CollectedVia; title: string; hint: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { via: "cash", title: "Cash", hint: "Customer paid you in cash", icon: "cash-outline" },
  { via: "upi", title: "UPI", hint: "Customer paid to RationMart's QR", icon: "qr-code-outline" },
];

const timeIst = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * One delivery (the RiderOther mockup; every order uses the same cards): the dark top bar with the
 * order and the distance, then who to hand it to (Call), where (Navigate), what to collect and how
 * many items, the door, and the one next step in the white bar at the bottom.
 */
export default function RiderOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const me = useRider((st) => st.position);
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
  // heavy build (0150): the order's weight for "3rd floor, no lift, 32 kg" (gold above the heavy
  // weight in Delivery rules). Fetched with the order, never kept on the phone.
  const load = useQuery({ queryKey: ["rider-order-load", id], queryFn: () => fetchOrderLoad(supabase, id), enabled: !!id, staleTime: 60_000 });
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
    mutationFn: (st: keyof typeof STEP_LABEL) => riderApi.advance(id, st as Order["status"]),
    onMutate: () => { setError(null); setDone(null); },
    onSuccess: (_d, st) => { setDone(`Done: ${STEP_LABEL[st].toLowerCase()}.`); refresh(); },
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
    void Promise.race([log, new Promise((r) => setTimeout(r, 3000))]).then(() => openUrl(telUrl(tel)));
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

  const o = order.data;
  // A failed background refresh keeps showing the order already loaded.
  if (!o) {
    return (
      <Screen padded={false} edges={["bottom"]}>
        <TopBar title="Order" onBack={() => goBack()} />
        <View style={s.state}>
          {order.isLoading ? (
            <ActivityIndicator color={c.primaryInk} size="large" accessibilityLabel="Loading" />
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
  const loadLine = riderLoadLine(a, load.data);
  const heavy = !!load.data?.heavy;
  const next = RIDER_NEXT[o.status];
  const who = forOther ? contacts.data : null;
  const phone = who ? who.receiver_phone : a.recipient_phone;
  // "Hand to Ravi Kumar", "Call Ravi", "Ordered by Lakshmi".
  const receiver = forOther ? (who?.receiver_name || a.recipient_name || who?.for_name || a.for_name || "the receiver").trim() : (a.recipient_name || "Customer").trim();
  const receiverFirst = firstName(receiver) ?? (forOther ? "the receiver" : "the customer");
  const orderer = who?.orderer_first_name ?? null;
  const collect = amountToCollect(o);
  const codeNeeded = (!!door.data?.code_required && !door.data.code_override) || needCode || away;
  const open = o.status !== "delivered" && o.status !== "cancelled";
  const pickup = store.data;
  const place = pickup ? (STORE_KIND_LABEL[pickup.kind] ?? "Store").toLowerCase() : "store";
  // Before pickup the map leads to the store; after, to the customer.
  const toStore = !!pickup && (o.status === "accepted" || o.status === "packing" || o.status === "ready");
  const destination = toStore && pickup ? { lat: pickup.lat, lng: pickup.lng } : { lat: a.lat, lng: a.lng };
  const metres = open && me ? distanceMetres(me, destination) : null;
  const confirmDelivered = (v?: CollectedVia) =>
    Alert.alert(forOther ? `Delivered to ${receiverFirst}?` : "Delivered to the customer?", collect > 0 && v ? `You collected ${formatInr(collect)} by ${v === "cash" ? "cash" : "UPI"}.` : "Only confirm once the customer has the order.", [
      { text: "Not yet", style: "cancel" },
      { text: "Yes, delivered", onPress: () => complete.mutate(v) },
    ]);
  const slot = o.channel === "two_day" && o.slot_start && o.slot_end ? formatSlot({ slot_start: o.slot_start, slot_end: o.slot_end }) : null;
  // b2border (0151): a business drop comes inside the business's receiving hours, at the time it chose.
  const b2bDue = o.channel === "b2b" && o.deliver_from && o.deliver_to ? deliveryTimeWords({ start: o.deliver_from, end: o.deliver_to }) : null;
  const business = o.channel === "b2b" ? o.business_snapshot ?? null : null;
  const receiving = business ? receivingWords(business.receiving_days, business.receiving_times) : "";
  const when = slot ? `slot ${slot}` : b2bDue && open ? b2bDue : o.promised_at && open ? `by ${timeIst(o.promised_at)}` : null;
  const items = o.order_items.reduce((n, i) => n + i.quantity, 0);
  // Picking up starts the customer's "on the way" and can't be undone from here: asked first, like Delivered.
  const confirmPickedUp = () =>
    Alert.alert("Picked up the order?", `Only confirm once you have all ${items} item${items === 1 ? "" : "s"} from the ${place}.`, [
      { text: "Not yet", style: "cancel" },
      { text: "Yes, picked up", onPress: () => advance.mutate("picked_up") },
    ]);
  const navigateCustomer = () => openInMaps(a, a.recipient_name || "Customer");

  const pickupCard = pickup ? (
    <Card eyebrow={`Pick up from · ${STORE_KIND_LABEL[pickup.kind] ?? "Store"}`}>
      <Typography variant="heading">{pickup.name}</Typography>
      <Typography variant="caption" tone="muted">{pickup.address}</Typography>
      {o.status === "accepted" || o.status === "packing" ? (
        <Note label={`Head to the ${place}.`}>It is being packed for you. Pick it up as soon as it is ready.</Note>
      ) : o.status === "ready" ? (
        <Note label="Ready.">Packed and waiting for you at the {place}.</Note>
      ) : null}
      <Button
        title={toStore ? `Navigate to the ${place}` : "Open in maps"}
        variant={toStore ? "primary" : "outline"}
        size={toStore ? "lg" : "md"}
        fullWidth={toStore}
        left={<Ionicons name={toStore ? "navigate" : "map-outline"} size={18} color={toStore ? c.onPrimary : c.ink} />}
        onPress={() => openInMaps(pickup, pickup.name)}
        style={toStore ? s.cardButton : s.cardButtonSmall}
      />
    </Card>
  ) : null;

  return (
    <Screen padded={false} edges={[]} keyboard>
      <TopBar
        eyebrow={[STATUS_LABEL[o.status], when].filter(Boolean).join(" · ")}
        title={`Order #${o.order_number}`}
        onBack={() => goBack()}
        right={metres !== null ? (
          <TopBarFigure value={formatDistance(metres)} caption={`about ${estimateMinutes(metres)} min`} label={`${formatDistance(metres)} to the ${toStore ? place : "customer"}, about ${estimateMinutes(metres)} minutes`} />
        ) : null}
      />
      <ScrollView
        contentContainerStyle={[s.body, { paddingBottom: next ? 24 : insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={c.primaryInk} />}
      >
        {forOther && open ? (
          <Card tone="gold" style={s.banner} accessibilityRole="summary">
            <Ionicons name="people-outline" size={26} color={c.onGold} />
            <View style={s.flex}>
              <Typography variant="heading" tone="onGold" weight="black">{o.for_whom === "family" ? "For their family" : "For someone else"}</Typography>
              <Typography variant="caption" tone="onGold" weight="semibold">Hand it to {receiver}, not the person who ordered</Typography>
            </View>
          </Card>
        ) : null}

        {/* b2border (0151): a business drop: its name, the B2B label, the receiving hours and the chosen time. */}
        {business && open ? (
          <Card tone="outline" eyebrow="Business drop · B2B" accessibilityRole="summary">
            <Typography variant="heading" numberOfLines={2}>{business.business_name}</Typography>
            {business.business_type ? <Typography variant="caption" tone="muted">{businessTypeLabel(business.business_type)}</Typography> : null}
            {b2bDue ? <Typography variant="label" weight="heavy">Deliver {b2bDue}</Typography> : null}
            {receiving ? <Typography variant="caption">Receiving {receiving}. Outside these hours nobody may be there to take it.</Typography> : null}
            {o.standing_order_id ? <Typography variant="caption" tone="muted">A standing order: the same drop on its days.</Typography> : null}
          </Card>
        ) : null}

        {open && cold.data && cold.data.frozen + cold.data.chilled > 0 ? (
          <Card tone="mint" style={s.banner}>
            <Ionicons name="snow-outline" size={24} color={c.mintInk} />
            <View style={s.flex}>
              <Typography variant="label" weight="heavy" tone="mint">Cold items: insulated bag, deliver first</Typography>
              <Typography variant="caption" tone="muted">{cold.data.frozen ? "Frozen" : "Chilled"} items in this order. Keep them in the insulated bag and make this stop first.</Typography>
            </View>
          </Card>
        ) : null}

        {/* Before pickup the store comes first: it is where the rider goes now. */}
        {toStore ? pickupCard : null}

        <Card eyebrow="Hand to">
          <View style={s.person}>
            <View style={s.flex}>
              <Typography variant="title" numberOfLines={2}>{receiver}</Typography>
              {/* Masked, as for every customer; Call dials it. After delivery the order (and the number) leaves the app. */}
              <Typography variant="caption" tone="muted">{forOther ? "Receiver" : "Customer"}{phone ? ` · ${maskPhone(phone)}` : ""}</Typography>
            </View>
            <Button
              title={`Call ${receiverFirst}`}
              left={<Ionicons name="call" size={18} color={c.onPrimary} />}
              disabled={!phone}
              onPress={() => callCustomer(phone)}
              accessibilityLabel={phone ? `Call ${receiver}` : `No phone number for ${receiver}`}
            />
          </View>
          {forOther && open && orderer ? (
            <>
              <Divider />
              <View style={s.person}>
                <View style={s.flex}>
                  <Typography variant="label" weight="bold">Ordered by {orderer}</Typography>
                  <Typography variant="caption" tone="muted">Call only if {receiverFirst} doesn&apos;t pick up</Typography>
                </View>
                <Button title={`Call ${orderer}`} variant="secondary" disabled={!who?.orderer_phone} onPress={() => callOrderer(who?.orderer_phone)} accessibilityLabel={`Call ${orderer}, who ordered, only if ${receiverFirst} doesn't pick up`} />
              </View>
            </>
          ) : forOther && open && contacts.isError ? (
            <Typography variant="caption" tone="danger">Could not load who ordered. Pull down to try again.</Typography>
          ) : null}
        </Card>

        <Card eyebrow="Deliver to">
          <Typography variant="heading">{[a.line1, a.line2].filter(Boolean).join(", ")}</Typography>
          <Typography variant="caption" tone="muted">
            {[a.landmark, a.city, a.pincode].filter(Boolean).join(", ")}{forOther && who?.location_shared ? ` · location shared by ${receiverFirst}` : ""}
          </Typography>
          {/* heavy build (0150): the floor, the lift and the weight before leaving (an address saved before has no floor). */}
          {loadLine ? (
            <View style={[s.load, heavy ? s.loadHeavy : null]} accessibilityLabel={heavy ? `Heavy order: ${loadLine}` : loadLine}>
              <Ionicons name="business-outline" size={18} color={heavy ? c.onGold : c.ink} />
              <Typography variant="label" weight="heavy" tone={heavy ? "onGold" : "default"} style={s.flex}>{loadLine}</Typography>
            </View>
          ) : null}
          {o.customer_note ? <Note label="Note:">{o.customer_note}</Note> : null}
          {/* pricing build (0141): the customer unticked carry bags at checkout. */}
          {(o as { carry_bags?: boolean | null }).carry_bags === false ? <Note label="No bags:">hand over from the box.</Note> : null}
          {staffNotes.data?.map((n, i) => <Note key={i} label="From the store:">{n.body}</Note>)}
          <Button
            title="Navigate"
            variant={toStore ? "outline" : "primary"}
            size="lg"
            fullWidth
            left={<Ionicons name="navigate" size={18} color={toStore ? c.ink : c.onPrimary} />}
            onPress={navigateCustomer}
            accessibilityLabel={`Navigate to ${[a.line1, a.line2].filter(Boolean).join(", ")}`}
            style={s.cardButton}
          />
        </Card>

        <Card>
          <View style={s.payRow}>
            <View style={s.flex}>
              <Typography variant="eyebrow">PAYMENT</Typography>
              {collect > 0 ? (
                <>
                  <Typography variant="heading" tone="gold">{o.status === "delivered" ? `Collected ${formatInr(collect)}` : `Collect ${formatInr(collect)}`}</Typography>
                  <Typography variant="caption" tone="muted">Cash, or UPI to RationMart&apos;s QR</Typography>
                </>
              ) : (
                <Typography variant="label" weight="heavy" style={s.payValue}>Prepaid · nothing to collect</Typography>
              )}
            </View>
            <View style={s.right}>
              <Typography variant="eyebrow">ITEMS</Typography>
              <Typography variant="label" weight="heavy" style={s.payValue}>{items} {items === 1 ? "item" : "items"}</Typography>
            </View>
          </View>
          <Divider />
          {/* Lines taken off the order (short pick, a substitute's original) stay with quantity 0: not in the bag. */}
          {o.order_items.filter((i) => i.quantity > 0).map((i) => (
            <View key={i.id} style={s.item}>
              <Typography variant="label" style={s.flex}>{i.name} <Typography variant="caption" tone="muted">· {i.unit_label}</Typography></Typography>
              <Typography variant="label" weight="heavy">× {i.quantity}</Typography>
            </View>
          ))}
          {o.tip > 0 ? <Typography variant="caption" tone="mint" weight="semibold">Customer added a tip of {formatInr(o.tip)}</Typography> : null}
        </Card>

        {o.status === "out_for_delivery" ? <DoorCard orderId={id} state={door.data} onCall={() => callCustomer(phone)} onChanged={() => void door.refetch()} /> : null}

        {next === "delivered" && collect > 0 ? (
          <Card eyebrow="How did they pay?">
            <Typography variant="title" tone="gold">Collect {formatInr(collect)}</Typography>
            <View style={s.choices} accessibilityRole="radiogroup">
              {VIA_CHOICES.map((v) => (
                <Pressable key={v.via} accessibilityRole="radio" accessibilityState={{ checked: via === v.via }} accessibilityLabel={`${v.title}: ${v.hint}`} onPress={() => { setError(null); setVia(v.via); }} style={[s.choice, via === v.via && s.choiceOn]}>
                  <Ionicons name={v.icon} size={32} color={via === v.via ? c.primaryInk : c.muted} />
                  <Typography variant="heading">{v.title}</Typography>
                  <Typography variant="caption" tone="muted" center>{v.hint}</Typography>
                </Pressable>
              ))}
            </View>
          </Card>
        ) : null}

        {next === "delivered" && (codeNeeded || away) ? (
          <Card eyebrow={away ? "Away from the pin" : "Delivery code"}>
            {away ? (
              <>
                <Typography variant="label" weight="bold">You are away from the customer&apos;s pin</Typography>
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
          </Card>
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
              navigate: () => (toStore && pickup ? openInMaps(pickup, pickup.name) : navigateCustomer()),
            }}
          />
        ) : null}

        {open ? <MapOrFallback destination={destination} /> : null}

        {toStore ? null : pickupCard}

        {/* No AI needed: a plain button to tell support about a problem once the order is picked up. */}
        {o.status === "picked_up" || o.status === "out_for_delivery" ? <ProblemCard orderId={id} onSent={refresh} /> : null}
        {open ? <RiderHelp orderId={id} /> : null}
        {RIDER_CAN_DECLINE.includes(o.status) ? <Button title="Decline delivery" variant="ghost" fullWidth loading={decline.isPending} onPress={askDecline} /> : null}
        {/* Without a step at the bottom, what happened shows here. */}
        {!next && error ? <Typography variant="label" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      </ScrollView>

      {next ? (
        <BottomBar>
          {error ? <Typography variant="label" tone="danger" center accessibilityLiveRegion="polite">{error}</Typography> : null}
          {done && !error ? <Typography variant="label" tone="success" center accessibilityLiveRegion="polite">{done}</Typography> : null}
          {next === "delivered" ? (
            <Button
              title={collect > 0 ? (via ? `Delivered · ${formatInr(collect)} by ${via === "cash" ? "cash" : "UPI"}` : "Choose cash or UPI") : forOther ? `Delivered to ${receiverFirst}` : STEP_LABEL.delivered}
              size="xl"
              fullWidth
              disabled={(collect > 0 && !via) || (codeNeeded && code.length !== 4) || (away && !awayReason.trim())}
              loading={complete.isPending}
              left={<Ionicons name="checkmark-circle" size={22} color={c.onPrimary} />}
              onPress={() => {
                setError(null);
                confirmDelivered(collect > 0 && via ? via : undefined);
              }}
            />
          ) : (
            <Button title={STEP_LABEL[next]} size="xl" fullWidth loading={advance.isPending} onPress={() => (next === "picked_up" ? confirmPickedUp() : advance.mutate(next))} />
          )}
          {next === "delivered" && forOther ? <Typography variant="caption" tone="muted" center>{receiverFirst}&apos;s number is hidden once you mark it delivered.</Typography> : null}
        </BottomBar>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    state: { flex: 1, alignItems: "center", justifyContent: "center", gap: t.space.md, padding: t.space.xl },
    body: { padding: t.space.md, gap: t.space.md },
    flex: { flex: 1, gap: 2 },
    banner: { flexDirection: "row", alignItems: "center", gap: t.space.md },
    person: { flexDirection: "row", alignItems: "center", gap: t.space.md, marginTop: t.space.xs },
    cardButton: { marginTop: t.space.sm, alignSelf: "stretch" },
    cardButtonSmall: { marginTop: t.space.sm, alignSelf: "flex-start" },
    payRow: { flexDirection: "row", alignItems: "flex-start", gap: t.space.md },
    payValue: { marginTop: t.space.xs },
    right: { alignItems: "flex-end", gap: 2 },
    item: { flexDirection: "row", alignItems: "center", gap: t.space.sm, paddingVertical: 3 },
    choices: { flexDirection: "row", gap: t.space.sm, marginTop: t.space.sm },
    choice: { flex: 1, alignItems: "center", gap: t.space.xs, padding: t.space.lg, borderRadius: t.radius.card, borderWidth: 1.5, borderColor: c.line, backgroundColor: c.card },
    choiceOn: { borderColor: c.primaryInk, backgroundColor: c.mint },
    load: { flexDirection: "row", alignItems: "center", gap: t.space.sm, marginTop: t.space.sm, paddingVertical: t.space.xs },
    loadHeavy: { backgroundColor: c.gold, borderRadius: t.radius.card, paddingHorizontal: t.space.sm },
  }),
);
