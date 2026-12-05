import Ionicons from "@expo/vector-icons/Ionicons";
import {
  ALL_WEEKDAYS,
  morningClockText,
  describeMorningError,
  itemsLine,
  MORNING_DAY_LABEL,
  MORNING_PATTERNS,
  morningDate,
  morningMonths,
  patternDates,
  patternLabel,
  WEEKDAY_SHORT,
  type MorningBooking,
  type MorningDay,
  type MorningToPay,
  type Weekday,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Card, Chip, Screen, Sheet, Typography } from "@/components/ui";
import { morningApi, morningPaidText, myMorningsKey, payMorning, useMyMornings } from "@/lib/api/morning";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

type Panel = null | "items" | "more" | "pattern";

/**
 * Morning deliveries · The calendar (0144, morning build). Every change by the cut-off (9 pm) the
 * night before: skip a day (the delivery moves to the end), add items to a day, more of an item on
 * every open morning (paid now; never less: skip instead), switch the week pattern (the count stays,
 * the dates change) and an extra day outside the pattern (paid when added).
 */
export default function MorningCalendarScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const params = useLocalSearchParams<{ id?: string; panel?: string }>();
  const mine = useMyMornings();
  const booking = (mine.data?.bookings ?? []).find((b) => (params.id ? b.id === params.id : b.status === "active")) ?? null;
  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.yourMorningDeliveries") }} />
      {mine.isLoading ? <ActivityIndicator color={c.primaryInk} style={s.loading} accessibilityLabel={word("common.loading")} /> : null}
      {mine.isError ? (
        <View style={s.center}>
          <Typography tone="muted" center>{word("account.couldNotLoadYourMorning")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void mine.refetch()} />
        </View>
      ) : null}
      {mine.data && !booking ? (
        <View style={s.center}>
          <Typography tone="muted" center>{word("account.noMorningDeliveriesBooked2")}</Typography>
          <Button title={word("account.bookMorningDeliveries")} onPress={() => router.replace("/account/morning-book")} />
        </View>
      ) : null}
      {booking && mine.data ? <Calendar b={booking} cutoff={mine.data.cutoff} initialPanel={params.panel === "more" ? "more" : null} /> : null}
    </Screen>
  );
}

function Calendar({ b, cutoff, initialPanel }: { b: MorningBooking; cutoff: string; initialPanel: Panel }) {
  const s = useStyles();
  const qc = useQueryClient();
  const userId = useAuth((x) => x.session?.user.id ?? "");
  const live = b.days.filter((d) => d.status !== "skipped");
  const firstOpen = live.find((d) => d.changeable) ?? null;
  const [picked, setPicked] = useState<string | null>(firstOpen?.on_date ?? live[0]?.on_date ?? null);
  const [panel, setPanel] = useState<Panel>(initialPanel);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const byDate = useMemo(() => {
    const m = new Map<string, MorningDay[]>();
    for (const d of b.days) m.set(d.on_date, [...(m.get(d.on_date) ?? []), d]);
    return m;
  }, [b.days]);
  const day = picked ? (byDate.get(picked) ?? []).find((d) => d.status !== "skipped") ?? (byDate.get(picked) ?? [])[0] ?? null : null;
  const refresh = () => void qc.invalidateQueries({ queryKey: myMorningsKey(userId) });
  const fail = (e: unknown) => setNote({ text: describeMorningError(e) ?? word("account.couldNotChangeIt"), ok: false });

  const skip = useMutation({
    mutationFn: (id: string) => morningApi.customer.skip(id),
    onSuccess: (r) => { setNote({ text: word("account.skippedThisDeliveryMoves", { moved_to: morningDate(r.moved_to) }), ok: true }); refresh(); },
    onError: fail,
  });
  const paid = useMutation({
    mutationFn: async (start: () => Promise<MorningToPay>) => payMorning((await start()).payment_id),
    onSuccess: (r) => { setPanel(null); setNote(r.status === "captured" ? { text: word("account.paidAndAdded"), ok: true } : { text: morningPaidText(r.payment, r.status) ?? "", ok: false }); refresh(); },
    onError: fail,
  });
  const extras = b.days.filter((d) => d.kind === "extra" && d.status !== "skipped").length;
  const canExtra = !!picked && !day && picked >= b.open_from && b.status === "active";

  return (
    <ScrollView contentContainerStyle={s.list}>
      <Typography variant="caption" tone="muted">{b.deliveries}{word("account.deliveries")}{patternLabel(b.pattern).toLowerCase()}{extras ? word("account.extra", { extras, value: extras === 1 ? word("account.day") : word("account.days") }) : ""}</Typography>
      {morningMonths(b.days, b.open_from).map((m) => <Month key={m} month={m} byDate={byDate} picked={picked} onPick={(d) => { setPicked(d); setNote(null); }} />)}
      <Legend />
      {note ? <Typography tone={note.ok ? "mint" : "danger"} accessibilityLiveRegion="polite">{note.text}</Typography> : null}
      {picked ? (
        <Card>
          <Typography variant="micro" tone="muted">{morningDate(picked).toUpperCase()}</Typography>
          {day ? (
            <>
              <Typography variant="label" weight="heavy">{itemsLine(day.items)} · {formatInr(day.value)}</Typography>
              <Typography variant="caption" tone="muted">
                {day.status === "skipped" ? word("account.skippedThisDeliveryMoved") : day.changeable ? word("account.changesForThisMorning", { cutoff: morningClockText(cutoff) }) : MORNING_DAY_LABEL[day.status]}
                {day.moved_from ? word("account.movedHereFrom", { moved_from: morningDate(day.moved_from) }) : ""}{day.kind === "extra" ? word("account.anExtraDay") : ""}
              </Typography>
              {day.changeable ? (
                <View style={s.actions}>
                  <Button title={word("account.skipThisDay")} variant="secondary" loading={skip.isPending} onPress={() => skip.mutate(day.id)} />
                  <Button title={word("account.addItems2")} variant="secondary" onPress={() => setPanel("items")} />
                  <Button title={word("account.moreOfAnItem")} variant="secondary" onPress={() => setPanel("more")} />
                  <Button title={word("account.switchPattern")} variant="secondary" onPress={() => setPanel("pattern")} />
                </View>
              ) : null}
              {day.order_id && day.status !== "planned" ? <Button title={word("common.openTheOrder")} variant="ghost" onPress={() => router.push({ pathname: "/order/[id]", params: { id: day.order_id! } })} /> : null}
            </>
          ) : canExtra ? (
            <>
              <Typography variant="label" weight="heavy">{word("account.anExtraDay2")}</Typography>
              <Typography variant="caption" tone="muted">{word("account.aMorningOutsideYour")}{formatInr(b.items.reduce((n, i) => n + i.unit_price * i.quantity, 0))}{word("account.paidWhenYouAdd")}{b.fee_per_morning === 0 ? word("account.noDeliveryFeeYour") : word("account.thatDaySOwn")}</Typography>
              <Button title={word("account.add2", { picked: morningDate(picked) })} variant="accent" loading={paid.isPending} onPress={() => paid.mutate(() => morningApi.customer.extraDay(b.id, picked))} style={s.top} />
            </>
          ) : (
            <Typography variant="caption" tone="muted">{word("account.noDeliveryOnThis")}</Typography>
          )}
        </Card>
      ) : null}
      {firstOpen ? <Button title={word("account.switchPattern")} variant="ghost" onPress={() => setPanel("pattern")} /> : null}

      <AddItemsSheet visible={panel === "items"} b={b} day={day} busy={paid.isPending} onClose={() => setPanel(null)} onPay={(items) => day && paid.mutate(() => morningApi.customer.extraItems(b.id, day.id, items))} />
      <MoreSheet visible={panel === "more"} b={b} busy={paid.isPending} onClose={() => setPanel(null)} onPay={(id, n) => paid.mutate(() => morningApi.customer.increase(b.id, id, n))} />
      <PatternSheet visible={panel === "pattern"} b={b} cutoff={cutoff} onClose={() => setPanel(null)} onDone={(text) => { setPanel(null); setNote({ text, ok: true }); refresh(); }} onError={fail} />
    </ScrollView>
  );
}

function Month({ month, byDate, picked, onPick }: { month: string; byDate: Map<string, MorningDay[]>; picked: string | null; onPick: (d: string) => void }) {
  const s = useStyles();
  const start = new Date(`${month}-01T00:00:00Z`);
  const lead = (start.getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  return (
    <View style={s.month}>
      <Typography variant="label" weight="heavy">{start.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}</Typography>
      <View style={s.grid}>
        {ALL_WEEKDAYS.map((d) => <Typography key={d} variant="micro" tone="muted" center style={s.cell}>{WEEKDAY_SHORT[d].slice(0, 1)}</Typography>)}
        {cells.map((d, i) => {
          if (!d) return <View key={`e${i}`} style={s.cell} />;
          const list = byDate.get(d) ?? [];
          const live = list.find((x) => x.status !== "skipped");
          const tone = live ? (live.status === "delivered" ? s.delivered : live.kind === "extra" ? s.extra : live.moved_from ? s.moved : s.coming) : list.length ? s.skipped : null;
          return (
            <Pressable key={d} onPress={() => onPick(d)} style={[s.cell, s.day, tone, d === picked && s.picked]} accessibilityRole="button"
              accessibilityLabel={`${morningDate(d)}${live ? `, ${MORNING_DAY_LABEL[live.status]}` : list.length ? word("account.skipped") : ""}`} accessibilityState={{ selected: d === picked }}>
              <Typography variant="label" weight={live ? "heavy" : "regular"} style={list.length && !live ? s.strike : undefined}>{Number(d.slice(8))}</Typography>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Legend() {
  const s = useStyles();
  const items: [string, object][] = [["delivered", s.delivered], ["coming", s.coming], ["skipped", s.skipped], ["moved to the end", s.moved], ["extra day (add-on)", s.extra]];
  return (
    <View style={s.legend}>
      {items.map(([label, style]) => (
        <View key={label} style={s.legendItem}><View style={[s.swatch, style]} /><Typography variant="caption" tone="muted">{label}</Typography></View>
      ))}
    </View>
  );
}

function AddItemsSheet({ visible, b, day, busy, onClose, onPay }: { visible: boolean; b: MorningBooking; day: MorningDay | null; busy: boolean; onClose: () => void; onPay: (items: { product_id: string; quantity: number }[]) => void }) {
  const s = useStyles();
  const offer = useQuery({ queryKey: ["morning-offer", null], queryFn: () => morningApi.customer.offer(null), enabled: visible });
  const [qty, setQty] = useState<Record<string, number>>({});
  const items = offer.data?.items ?? [];
  const price = (id: string, now: number) => b.items.find((i) => i.product_id === id)?.unit_price ?? now;
  const total = items.reduce((n, i) => n + (qty[i.product_id] ?? 0) * price(i.product_id, i.price), 0);
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([product_id, quantity]) => ({ product_id, quantity }));
  return (
    <Sheet visible={visible} onClose={onClose} title={word("account.addItems2")} subtitle={day ? word("account.forOnlyPaidNow", { on_date: morningDate(day.on_date) }) : undefined}
      footer={<Button title={total ? word("account.pay3", { total: formatInr(total) }) : word("account.pay")} variant="accent" fullWidth disabled={!lines.length} loading={busy} onPress={() => onPay(lines)} />}>
      {items.map((i) => (
        <View key={i.product_id} style={s.sheetRow}>
          <View style={s.flex}><Typography variant="label" weight="heavy">{i.name}</Typography><Typography variant="caption" tone="muted">{i.unit_label} · {formatInr(price(i.product_id, i.price))}</Typography></View>
          <Stepper n={qty[i.product_id] ?? 0} label={i.name} onChange={(n) => setQty({ ...qty, [i.product_id]: n })} />
        </View>
      ))}
    </Sheet>
  );
}

function MoreSheet({ visible, b, busy, onClose, onPay }: { visible: boolean; b: MorningBooking; busy: boolean; onClose: () => void; onPay: (productId: string, n: number) => void }) {
  const s = useStyles();
  const [pid, setPid] = useState<string | null>(null);
  const [n, setN] = useState(1);
  const open = b.days.filter((d) => d.changeable).length;
  const item = b.items.find((i) => i.product_id === (pid ?? b.items[0]?.product_id)) ?? null;
  const amount = item ? item.unit_price * n * open : 0;
  return (
    <Sheet visible={visible} onClose={onClose} title={word("account.moreOfAnItem")} subtitle={word("account.fromThereIsNo", { value: b.days.find((d) => d.changeable) ? morningDate(b.days.find((d) => d.changeable)!.on_date) : word("account.theNextMorning") })}
      footer={<Button title={amount ? word("account.pay2", { amount: formatInr(amount) }) : word("account.pay")} variant="accent" fullWidth disabled={!item || !open} loading={busy} onPress={() => item && onPay(item.product_id, n)} />}>
      <View style={s.chips}>{b.items.map((i) => <Chip key={i.product_id} label={i.name} selected={i.product_id === item?.product_id} onPress={() => setPid(i.product_id)} />)}</View>
      {item ? (
        <View style={s.sheetRow}>
          <View style={s.flex}><Typography variant="label" weight="heavy">{item.name}: {item.quantity + n}{word("account.eachMorning")}</Typography><Typography variant="caption" tone="muted">{open} {open === 1 ? word("account.morning") : word("account.mornings")} × {n}{word("account.more")}{formatInr(item.unit_price)}{word("common.each")}</Typography></View>
          <Stepper n={n} min={1} label={item.name} onChange={setN} />
        </View>
      ) : null}
    </Sheet>
  );
}

function PatternSheet({ visible, b, cutoff, onClose, onDone, onError }: { visible: boolean; b: MorningBooking; cutoff: string; onClose: () => void; onDone: (text: string) => void; onError: (e: unknown) => void }) {
  const s = useStyles();
  const [days, setDays] = useState<Weekday[]>(b.pattern);
  const moving = b.days.filter((d) => d.changeable && d.kind === "pattern");
  const fixed = b.days.filter((d) => d.status !== "skipped" && !(d.changeable && d.kind === "pattern")).map((d) => d.on_date);
  const preview = days.length ? patternDates(days, b.open_from, moving.length, fixed) : [];
  const label = patternLabel(days);
  const sw = useMutation({ mutationFn: () => morningApi.customer.switchPattern(b.id, days), onSuccess: (r) => onDone(`Switched to ${label.toLowerCase()}. New dates: ${r.dates.map(morningDate).join(", ")}.`), onError });
  return (
    <Sheet visible={visible} onClose={onClose} title={word("account.switchPattern")} subtitle={word("account.byTheCountStays", { cutoff: morningClockText(cutoff), length: moving.length })}
      footer={<Button title={word("account.switchTo3", { value: label.toLowerCase() || "…" })} fullWidth disabled={!days.length || !moving.length} loading={sw.isPending} onPress={() => sw.mutate()} />}>
      <View style={s.chips}>{MORNING_PATTERNS.map((p) => <Chip key={p.key} label={p.label} selected={patternLabel(p.days) === label} onPress={() => setDays(p.days)} />)}</View>
      <View style={s.chips}>{ALL_WEEKDAYS.map((d) => <Chip key={d} label={WEEKDAY_SHORT[d]} selected={days.includes(d)} onPress={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())} />)}</View>
      {preview.length ? <Typography variant="caption" tone="muted">{word("account.newDates")}{preview.map(morningDate).join(", ")}.</Typography> : null}
    </Sheet>
  );
}

function Stepper({ n, min = 0, label, onChange }: { n: number; min?: number; label: string; onChange: (n: number) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.stepper}>
      <Pressable onPress={() => onChange(Math.max(min, n - 1))} style={s.step} accessibilityRole="button" accessibilityLabel={word("account.oneLess", { label })}><Ionicons name="remove" size={18} color={c.onPrimary} /></Pressable>
      <Typography variant="label" weight="heavy" tone="onPrimary" style={s.count}>{n}</Typography>
      <Pressable onPress={() => onChange(Math.min(10, n + 1))} style={s.step} accessibilityRole="button" accessibilityLabel={word("account.oneMore", { label })}><Ionicons name="add" size={18} color={c.onPrimary} /></Pressable>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    list: { padding: t.space.lg, gap: t.space.md, paddingBottom: 48 },
    loading: { marginTop: t.space.xl },
    center: { marginTop: t.space.xl, gap: t.space.md, alignItems: "center", paddingHorizontal: t.space.lg },
    month: { gap: t.space.sm },
    grid: { flexDirection: "row", flexWrap: "wrap" },
    cell: { width: `${100 / 7}%`, alignItems: "center", justifyContent: "center", minHeight: t.touch },
    day: { borderRadius: t.radius.button, borderWidth: 2, borderColor: "transparent" },
    delivered: { backgroundColor: c.mint },
    coming: { borderColor: c.primaryInk },
    skipped: { backgroundColor: c.sunken },
    moved: { backgroundColor: c.cream, borderColor: c.gold },
    extra: { backgroundColor: c.cream },
    picked: { borderColor: c.gold, borderWidth: 3 },
    strike: { textDecorationLine: "line-through", color: c.muted },
    legend: { flexDirection: "row", flexWrap: "wrap", gap: t.space.md },
    legendItem: { flexDirection: "row", alignItems: "center", gap: t.space.xs },
    swatch: { width: 14, height: 14, borderRadius: 4, borderWidth: 2, borderColor: "transparent" },
    actions: { gap: t.space.sm, marginTop: t.space.sm },
    top: { marginTop: t.space.sm },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm },
    sheetRow: { flexDirection: "row", alignItems: "center", gap: t.space.md, paddingVertical: t.space.sm },
    flex: { flex: 1 },
    stepper: { flexDirection: "row", alignItems: "center", backgroundColor: c.primary, borderRadius: t.radius.button, minHeight: t.touch },
    step: { minWidth: t.touch, minHeight: t.touch, alignItems: "center", justifyContent: "center" },
    count: { minWidth: 24, textAlign: "center" },
  }),
);
