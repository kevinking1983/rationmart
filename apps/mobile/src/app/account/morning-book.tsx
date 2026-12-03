import Ionicons from "@expo/vector-icons/Ionicons";
import {
  ALL_WEEKDAYS,
  morningClockText,
  deliveriesAllowed,
  describeMorningError,
  feeNudge,
  freeDeliveryLine,
  MORNING_PATTERNS,
  morningDate,
  patternDates,
  WEEKDAY_SHORT,
  type MorningItem,
  type Weekday,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, Stack } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Button, Card, Chip, Screen, Typography } from "@/components/ui";
import { morningApi, morningPaidText, myMorningsKey, payMorning } from "@/lib/api/morning";
import { usePaymentOptions } from "@/lib/payments";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

type Count = "1" | "3" | "7" | "custom";
type Way = "upi" | "card" | "netbanking";
const WAYS: { value: Way; label: string }[] = [
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "netbanking", label: "Netbanking" },
];

/**
 * Morning deliveries · Booking (0144, morning build). How many deliveries (the first time 1, 3, 7 or
 * 10+; then 10+), which days of the week, the first morning, the items each morning, the fee line
 * ("Free delivery if each morning is ₹120 or more, or if you book 30 or more deliveries", updating as
 * they add) and the bill. Paid now for the whole booking through Cashfree; prices locked; no cancel.
 */
export default function MorningBookScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((x) => x.session?.user.id ?? "");
  const addressId = useLocation((x) => x.location?.addressId ?? null);
  const options = usePaymentOptions();
  const offer = useQuery({ queryKey: ["morning-offer", addressId], queryFn: () => morningApi.customer.offer(addressId) });
  const o = offer.data;
  const [count, setCount] = useState<Count | null>(null);
  const [custom, setCustom] = useState("10");
  const [days, setDays] = useState<Weekday[]>([1, 2, 3, 4, 5, 6, 7]);
  const [starts, setStarts] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [done, setDone] = useState<{ dates: string[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [way, setWay] = useState<Way>("upi");

  const first = o?.first_booking ?? true;
  const theCount: Count = count ?? (first ? "7" : "custom");
  const deliveries = theCount === "custom" ? Number(custom) : Number(theCount);
  const okCount = deliveriesAllowed(deliveries, first);
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([product_id, quantity]) => ({ product_id, quantity }));
  const each = (o?.items ?? []).reduce((n, i) => n + (qty[i.product_id] ?? 0) * i.price, 0);
  const startDates = useMemo(() => (o ? patternDates(ALL_WEEKDAYS, o.open_from, 14) : []), [o]);
  const first7 = startDates.filter((d) => days.includes(isoDow(d))).slice(0, 7);
  const theStart = starts && first7.includes(starts) ? starts : (first7[0] ?? null);
  const ready = !!o?.store && !!o.address && okCount && lines.length > 0 && days.length > 0;
  const quote = useQuery({
    queryKey: ["morning-quote", o?.address?.id, lines, deliveries, days, theStart],
    queryFn: () => morningApi.customer.quote(o!.address!.id, lines, deliveries, days, theStart),
    enabled: ready,
  });
  const q = ready ? quote.data : undefined;
  const nudge = o ? feeNudge(each, o.break_even, deliveries, o.free_from_deliveries) : null;

  const book = useMutation({
    mutationFn: async () => {
      const b = await morningApi.customer.book(o!.address!.id, lines, deliveries, days, theStart, q!.total);
      const r = await payMorning(b.payment_id, way);
      return { r, dates: b.dates ?? [] };
    },
    onSuccess: ({ r, dates }) => {
      void qc.invalidateQueries({ queryKey: myMorningsKey(userId) });
      if (r.status === "captured") setDone({ dates });
      else setMessage(morningPaidText(r.payment, r.status));
    },
    onError: (e) => setMessage(describeMorningError(e) ?? "Could not book. Please try again."),
  });

  if (done) {
    return (
      <Screen padded={false} edges={["bottom"]}>
        <Stack.Screen options={{ title: "Morning deliveries" }} />
        <ScrollView contentContainerStyle={s.list}>
          <Card tone="mint">
            <Typography variant="heading" accessibilityRole="header">Booked</Typography>
            <Typography>
              Your first delivery is {done.dates[0] ? morningDate(done.dates[0]) : "soon"}, {morningClockText(o?.window_from ?? "05:30")} to {morningClockText(o?.window_to ?? "07:00")}. You can skip or change a day until {morningClockText(o?.cutoff ?? "21:00")} the night before.
            </Typography>
          </Card>
          <Button title="See the calendar" size="lg" fullWidth onPress={() => router.replace("/account/morning-calendar")} />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: "Morning deliveries" }} />
      {offer.isLoading ? <ActivityIndicator color={c.primaryInk} style={s.loading} accessibilityLabel="Loading" /> : null}
      {offer.isError ? (
        <View style={s.center}>
          <Typography tone="muted" center>Could not load morning deliveries.</Typography>
          <Button title="Try again" onPress={() => void offer.refetch()} />
        </View>
      ) : null}
      {o ? (
        <ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
          <Card tone="cream">
            <Typography variant="micro" tone="gold">MORNING DELIVERIES · {morningClockText(o.window_from).toUpperCase()} TO {morningClockText(o.window_to).toUpperCase()}</Typography>
            <Typography variant="heading" accessibilityRole="header">Milk, curd, bread, eggs and paneer at your door</Typography>
            <Typography variant="caption" tone="muted">From your nearby store. Left at the door in a bag, with the rider&apos;s photo so you know it arrived. No doorbell, no code.</Typography>
          </Card>
          {!o.address ? (
            <Card>
              <Typography>Add your address first, so we know which store brings your mornings.</Typography>
              <Button title="Add an address" variant="secondary" onPress={() => router.push("/account/addresses")} style={s.top} />
            </Card>
          ) : !o.store ? (
            <Card>
              <Typography>Morning deliveries do not come to {o.address.line1} yet.</Typography>
              <Typography variant="caption" tone="muted">They start store by store. Choose another saved address on Home to check it.</Typography>
            </Card>
          ) : (
            <>
              <View style={s.block}>
                <Typography variant="label" weight="heavy">How many deliveries?</Typography>
                <Typography variant="caption" tone="muted">{first ? "Your first booking. “Days” means deliveries." : `10 or more, your number (up to ${o.max}).`}</Typography>
                <View style={s.chips}>
                  {first ? (
                    <>
                      <Chip label="1 day · try once" selected={theCount === "1"} onPress={() => setCount("1")} />
                      <Chip label="3 days · a trial" selected={theCount === "3"} onPress={() => setCount("3")} />
                      <Chip label="7 days · a week" selected={theCount === "7"} onPress={() => setCount("7")} />
                    </>
                  ) : null}
                  <Chip label="10+ · your number" selected={theCount === "custom"} onPress={() => setCount("custom")} />
                </View>
                {theCount === "custom" ? (
                  <View style={s.row}>
                    <TextInput value={custom} onChangeText={(t) => setCustom(t.replace(/\D/g, "").slice(0, 2))} keyboardType="number-pad" style={s.input}
                      accessibilityLabel="Number of deliveries" placeholderTextColor={c.muted} />
                    <Typography variant="caption" tone={okCount ? "muted" : "danger"}>{okCount ? "deliveries" : `10 to ${o.max} deliveries`}</Typography>
                  </View>
                ) : null}
                {first ? <Typography variant="caption" tone="muted">From your second booking: 10 or more, your number (up to {o.max}).</Typography> : null}
              </View>

              <View style={s.block}>
                <Typography variant="label" weight="heavy">Which days?</Typography>
                <Typography variant="caption" tone="muted">Switch any time, by {morningClockText(o.cutoff)} the night before. The number of deliveries stays the same.</Typography>
                <View style={s.chips}>
                  {MORNING_PATTERNS.map((p) => (
                    <Chip key={p.key} label={p.label} selected={sameDays(days, p.days)} onPress={() => setDays(p.days)} />
                  ))}
                </View>
                <View style={s.chips}>
                  {ALL_WEEKDAYS.map((d) => (
                    <Chip key={d} label={WEEKDAY_SHORT[d]} selected={days.includes(d)}
                      onPress={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())} accessibilityLabel={`${WEEKDAY_SHORT[d]}${days.includes(d) ? ", on" : ", off"}`} />
                  ))}
                </View>
              </View>

              {easyMode ? null : (
                <View style={s.block}>
                  <Typography variant="label" weight="heavy">Starts</Typography>
                  <View style={s.chips}>
                    {first7.map((d, i) => <Chip key={d} label={i === 0 && d === o.open_from ? `Tomorrow, ${morningDate(d)}` : morningDate(d)} selected={d === theStart} onPress={() => setStarts(d)} />)}
                  </View>
                </View>
              )}
              {q ? (
                <Typography variant="caption" tone="muted">
                  Your {q.dates.length === 1 ? "morning" : `${q.dates.length} mornings`}: {q.dates.slice(0, 12).map(morningDate).join(", ")}{q.dates.length > 12 ? ` … ${morningDate(q.dates[q.dates.length - 1])}` : ""}. Days need not be in a row.
                </Typography>
              ) : null}

              <View style={s.block}>
                <Typography variant="label" weight="heavy">Each morning</Typography>
                {o.items.map((i) => <ItemRow key={i.product_id} item={i} n={qty[i.product_id] ?? 0} onChange={(n) => setQty({ ...qty, [i.product_id]: n })} />)}
              </View>

              <Card tone={nudge?.free ? "mint" : "card"}>
                <View style={s.line}><Typography variant="label" weight="heavy">Each morning</Typography><Typography variant="label" weight="heavy">{formatInr(each)}</Typography></View>
                {nudge && each > 0 ? <Typography variant="label" tone={nudge.free ? "mint" : "gold"}>{nudge.free ? "✓ " : ""}{nudge.text}</Typography> : null}
                <Typography variant="caption" tone="muted">{freeDeliveryLine(o.break_even, o.free_from_deliveries)}</Typography>
              </Card>

              {q ? (
                <Card>
                  <Typography variant="label" weight="heavy">Bill</Typography>
                  <View style={s.line}><Typography variant="label">{q.deliveries} {q.deliveries === 1 ? "morning" : "mornings"} × {formatInr(q.each_morning)}</Typography><Typography variant="label">{formatInr(q.items_total)}</Typography></View>
                  <View style={s.line}><Typography variant="label">Delivery</Typography><Typography variant="label" tone={q.fee_per_morning ? "default" : "mint"}>{q.fee_per_morning ? `${formatInr(q.fee_per_morning)} a morning` : "FREE"}</Typography></View>
                  <View style={[s.line, s.total]}><Typography variant="label" weight="heavy">To pay now</Typography><Typography variant="label" weight="heavy">{formatInr(q.total)}</Typography></View>
                  <Typography variant="caption" tone="muted">Paid now for the whole booking; prices are locked. Once paid it cannot be cancelled. A quality problem or a missing item is refunded through Help, to how you paid.</Typography>
                </Card>
              ) : quote.isError ? <Typography tone="danger">{describeMorningError(quote.error) ?? "Could not work out the price."}</Typography> : null}

              {message ? <Typography tone="danger" accessibilityLiveRegion="polite">{message}</Typography> : null}
              {options.online ? (
                <View style={s.block}>
                  <Typography variant="label" weight="heavy">Pay with</Typography>
                  <View style={s.chips}>
                    {WAYS.filter((w) => !options.methods.length || options.methods.includes(w.value)).map((w) => <Chip key={w.value} label={w.label} selected={way === w.value} onPress={() => setWay(w.value)} />)}
                  </View>
                  <Typography variant="caption" tone="muted">Through Cashfree, like every online payment.</Typography>
                </View>
              ) : null}
              {options.loading ? null : options.online ? (
                <Button title={q ? `Continue to pay · ${formatInr(q.total)}` : "Continue to pay"} variant="accent" size="lg" fullWidth disabled={!q || book.isPending} loading={book.isPending} onPress={() => { setMessage(null); book.mutate(); }} />
              ) : (
                <Typography tone="muted">Online payment is not available right now, so morning deliveries cannot be booked. Please try again later.</Typography>
              )}
            </>
          )}
        </ScrollView>
      ) : null}
    </Screen>
  );
}

const isoDow = (iso: string): Weekday => {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return (d === 0 ? 7 : d) as Weekday;
};
const sameDays = (a: readonly number[], b: readonly number[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

function ItemRow({ item, n, onChange }: { item: MorningItem; n: number; onChange: (n: number) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.item}>
      {item.image_url ? <Image source={{ uri: item.image_url }} style={s.photo} contentFit="contain" accessibilityIgnoresInvertColors /> : <View style={s.photo} />}
      <View style={s.flex}>
        <Typography variant="label" weight="heavy" numberOfLines={2}>{item.name}</Typography>
        <Typography variant="caption" tone="muted">{item.unit_label} · {formatInr(item.price)}</Typography>
      </View>
      {n > 0 ? (
        <View style={s.stepper}>
          <Pressable onPress={() => onChange(n - 1)} style={s.step} accessibilityRole="button" accessibilityLabel={`One less ${item.name}`}><Ionicons name="remove" size={18} color={c.onPrimary} /></Pressable>
          <Typography variant="label" weight="heavy" tone="onPrimary" style={s.count}>{n}</Typography>
          <Pressable onPress={() => onChange(Math.min(20, n + 1))} style={s.step} accessibilityRole="button" accessibilityLabel={`One more ${item.name}`}><Ionicons name="add" size={18} color={c.onPrimary} /></Pressable>
        </View>
      ) : (
        <Button title="ADD" size="sm" variant="secondary" onPress={() => onChange(1)} accessibilityLabel={`Add ${item.name}`} />
      )}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    list: { padding: t.space.lg, gap: t.space.md, paddingBottom: 48 },
    loading: { marginTop: t.space.xl },
    center: { marginTop: t.space.xl, gap: t.space.md, alignItems: "center", paddingHorizontal: t.space.lg },
    block: { gap: t.space.sm },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    input: { minWidth: 80, minHeight: t.touch, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.button, paddingHorizontal: t.space.md, color: c.ink, backgroundColor: c.card, fontSize: t.fs(16), fontWeight: "800" },
    line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: t.space.sm },
    total: { borderTopWidth: 1, borderTopColor: c.lineSoft, paddingTop: t.space.sm, marginTop: t.space.xs },
    top: { marginTop: t.space.sm, alignSelf: "flex-start" },
    item: { flexDirection: "row", alignItems: "center", gap: t.space.md, paddingVertical: t.space.sm, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    photo: { width: t.fs(48), height: t.fs(48), borderRadius: t.radius.card, backgroundColor: c.sunken },
    flex: { flex: 1 },
    stepper: { flexDirection: "row", alignItems: "center", backgroundColor: c.primary, borderRadius: t.radius.button, minHeight: t.touch },
    step: { minWidth: t.touch, minHeight: t.touch, alignItems: "center", justifyContent: "center" },
    count: { minWidth: 24, textAlign: "center" },
  }),
);
