import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { Button, Card, Sheet, Tag, Typography } from "@/components/ui";
import {
  addDays,
  b2bOrdersApi,
  clockWords,
  DAY_LONG,
  dateWords,
  describeStandingError,
  isoDow,
  istDate,
  STANDING_OFF_NOTE,
  STANDING_PRICES_NOTE,
  standingAmountWords,
  standingDateNote,
  standingDateOpen,
  standingPatternWords,
  windowWords,
  type StandingDate,
  type StandingLine,
  type StandingOrder,
} from "@/lib/api/b2b";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

const STATE_TAG: Record<StandingDate["state"], { label: string; tone: "mint" | "cream" | "muted" | "primary" | "danger" }> = {
  comes: { label: word("account.comes"), tone: "mint" },
  changed: { label: word("account.changed"), tone: "cream" },
  skipped: { label: word("common.skipped"), tone: "muted" },
  sent: { label: word("account.withTheShop"), tone: "primary" },
  problem: { label: word("account.notSent"), tone: "danger" },
};

/**
 * Account › Standing orders (b2border build, 0151; the B2B-StandingWeek mockup): each standing order
 * with the weeks ahead. Each coming day: its estimate at today's prices (the bill once made, as it leaves the shop:
 * standing build, 0173), Change (this day only, or every
 * such day) and Skip until the cut-off the evening before; after it, the day is with the shop. Pause
 * until a date (it starts again by itself), Stop, Change for good, and the delivered orders.
 */
export default function StandingOrdersScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const mine = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: !!userId });
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <Stack.Screen options={{ title: word("account.standingOrders") }} />
      {mine.isLoading ? <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel={word("common.loading")} /> : null}
      {mine.isError ? (
        <View style={s.center}>
          <Typography tone="muted" center>{word("account.couldNotLoadYourStanding")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void mine.refetch()} />
        </View>
      ) : null}
      {mine.data ? (
        <ScrollView contentContainerStyle={s.list}>
          {/* standing build (0173): RationMart turned standing orders off for now. */}
          {mine.data.standing_on === false ? (
            <Card tone="cream">
              <Typography variant="label" weight="heavy">{STANDING_OFF_NOTE}</Typography>
            </Card>
          ) : null}
          {mine.data.standing.length === 0 ? (
            <Card tone="cream">
              <Typography variant="heading" accessibilityRole="header">{word("account.theWeekSStock")}</Typography>
              <Typography variant="caption" tone="muted">
                {word("account.aStandingOrderComes")}{clockWords(mine.data.message_at)}{word("account.weSendTheDay")}{clockWords(mine.data.cutoff)}.
              </Typography>
            </Card>
          ) : null}
          {mine.data.standing.map((so) => <StandingCard key={so.id} so={so} cutoff={mine.data.cutoff} />)}
          {mine.data.standing_on === false ? null : (
            <Button title={word("account.setUpAStanding")} variant={mine.data.standing.length ? "secondary" : "accent"} fullWidth onPress={() => router.push("/account/standing-setup")} />
          )}
        </ScrollView>
      ) : null}
    </View>
  );
}

function StandingCard({ so, cutoff }: { so: StandingOrder; cutoff: string }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const [changing, setChanging] = useState<StandingDate | null>(null);
  const [pausing, setPausing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = async () => {
    setError(null);
    await qc.invalidateQueries({ queryKey: ["standing", userId] });
  };
  const act = useMutation({
    mutationFn: async (f: () => Promise<unknown>) => {
      try {
        await f();
      } catch (e) {
        throw new Error(describeStandingError(e));
      }
    },
    onSuccess: done,
    onError: (e) => setError(e instanceof Error ? e.message : word("common.couldNotSave")),
  });
  const coming = so.dates.slice(0, 8);
  const stop = () =>
    Alert.alert(word("account.stopThisStandingOrder"), word("account.noMoreOrdersCome"), [
      { text: word("common.keepIt"), style: "cancel" },
      { text: word("account.yesStopIt"), style: "destructive", onPress: () => act.mutate(() => b2bOrdersApi.standingStop(so.id)) },
    ]);

  return (
    <View style={s.card}>
      <Typography variant="micro" tone="muted">{so.store_name.toUpperCase()}</Typography>
      <Typography variant="heading" accessibilityRole="header">{standingPatternWords(so)}</Typography>
      <Typography variant="caption" tone="muted">
        {windowWords(so.window_from, so.window_to)} · {so.payment === "prepaid" ? word("account.prepaidOnlineOrAt") : word("account.payAtDelivery")} · {so.address_line}
      </Typography>
      {so.paused_until ? (
        <View style={s.notice}>
          <Typography variant="label">{word("account.pausedUntil")}{dateWords(so.paused_until)}{word("account.itStartsAgainBy")}</Typography>
          <Button title={word("account.startAgainNow")} variant="ghost" size="sm" onPress={() => act.mutate(() => b2bOrdersApi.standingPause(so.id, null))} />
        </View>
      ) : null}

      {coming.map((d) => {
        const open = standingDateOpen(d);
        const tag = STATE_TAG[d.state];
        return (
          <View key={d.date} style={s.day}>
            <View style={s.dayHead}>
              <Typography variant="label" weight="heavy" style={{ flex: 1 }}>{dateWords(d.date)}</Typography>
              <Tag label={tag.label} tone={tag.tone} />
            </View>
            {d.state !== "skipped" ? <Typography variant="caption">{d.items} {d.items === 1 ? word("common.item3") : word("common.items2")} · {standingAmountWords(d.amount, d.billed)}</Typography> : null}
            <Typography variant="caption" tone={d.state === "problem" ? "danger" : "muted"}>{standingDateNote(d, cutoff)}</Typography>
            {open ? (
              <View style={s.actions}>
                {d.state === "skipped" ? (
                  <Button title={word("account.undoSkip")} variant="secondary" size="sm" onPress={() => act.mutate(() => b2bOrdersApi.standingSkip(so.id, d.date, false))} />
                ) : (
                  <>
                    <Button title={word("common.change")} variant="secondary" size="sm" onPress={() => setChanging(d)} />
                    <Button title={word("common.skip")} variant="ghost" size="sm" onPress={() => act.mutate(() => b2bOrdersApi.standingSkip(so.id, d.date, true))} />
                  </>
                )}
              </View>
            ) : d.order_id ? (
              <Pressable onPress={() => router.push({ pathname: "/order/[id]", params: { id: d.order_id! } })} accessibilityRole="link" hitSlop={6}>
                <Typography variant="label" weight="heavy" tone="primary">{word("account.seeTheOrder")}</Typography>
              </Pressable>
            ) : null}
          </View>
        );
      })}
      <Typography variant="caption" tone="muted">{STANDING_PRICES_NOTE}{word("account.theEveningMessageHas")}</Typography>
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <View style={s.actions}>
        <Button title={word("account.changeForGood")} variant="secondary" size="sm" onPress={() => router.push({ pathname: "/account/standing-setup", params: { id: so.id } })} />
        {so.paused_until ? null : <Button title={word("account.pause")} variant="ghost" size="sm" onPress={() => setPausing(true)} />}
        <Button title={word("account.stop")} variant="ghost" size="sm" onPress={stop} />
      </View>
      {so.delivered.length ? (
        <>
          <Typography variant="label" weight="heavy">{word("account.delivered")}</Typography>
          {so.delivered.map((o) => (
            <Pressable key={o.order_id} onPress={() => router.push({ pathname: "/order/[id]", params: { id: o.order_id } })} style={s.delivered} accessibilityRole="link">
              <Typography variant="caption" style={{ flex: 1 }}>#{o.order_number} · {dateWords(istDate(o.delivered_at))}</Typography>
              <Typography variant="caption" weight="heavy">{formatInr(o.total)}</Typography>
              <Ionicons name="chevron-forward" size={16} color={c.muted} />
            </Pressable>
          ))}
        </>
      ) : null}

      <ChangeDaySheet so={so} date={changing} onClose={() => setChanging(null)} onSaved={done} />
      <Sheet visible={pausing} onClose={() => setPausing(false)} title={word("account.pauseUntil")} subtitle={word("account.nothingComesUntilThen")}>
        {[1, 2, 4].map((w) => {
          const until = addDays(so.open_from, 7 * w);
          return (
            <Button key={w} title={`${dateWords(until)} (${w} ${w === 1 ? word("account.week") : word("account.weeks")})`} variant="secondary" fullWidth
              onPress={() => { setPausing(false); act.mutate(() => b2bOrdersApi.standingPause(so.id, until)); }} />
          );
        })}
      </Sheet>
    </View>
  );
}

/** Change one day's list: only this day, or every such day from now on ("Change only Monday, 7 Dec, or every Monday?"). */
function ChangeDaySheet({ so, date, onClose, onSaved }: { so: StandingOrder; date: StandingDate | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [lines, setLines] = useState<StandingLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dow = date ? isoDow(date.date) : 0;
  const listDay = so.same_list || so.frequency === "monthly" ? 0 : dow;
  const base = so.lists.filter((l) => l.day === listDay);
  const info = new Map(so.lists.map((l) => [l.product_id, l]));
  const current = lines ?? date?.own_list ?? base.map((l) => ({ product_id: l.product_id, quantity: l.quantity }));
  const save = useMutation({
    mutationFn: async (forGood: boolean) => {
      try {
        await b2bOrdersApi.standingChangeDay(so.id, date!.date, current, forGood);
      } catch (e) {
        throw new Error(describeStandingError(e));
      }
    },
    onSuccess: async () => {
      setLines(null);
      onClose();
      await onSaved();
    },
    onError: (e) => setError(e instanceof Error ? e.message : word("common.couldNotSave")),
  });
  const close = () => {
    setLines(null);
    setError(null);
    onClose();
  };
  const dayName = DAY_LONG[dow - 1] ?? "";
  const amount = current.reduce((n, l) => n + (info.get(l.product_id)?.price ?? 0) * l.quantity, 0);
  return (
    <Sheet visible={!!date} onClose={close} title={date ? word("account.change", { date: dateWords(date.date) }) : ""} subtitle={word("account.estimateAtTodayS", { amount: formatInr(amount) })}
      footer={
        <View style={{ gap: 8 }}>
          {error ? <Typography variant="caption" tone="danger">{error}</Typography> : null}
          <Button title={date ? word("account.onlyThis", { dayName }) : word("account.onlyThisDay")} fullWidth loading={save.isPending && save.variables === false} onPress={() => save.mutate(false)} />
          {so.frequency === "monthly" ? null : <Button title={word("account.every2", { dayName })} variant="secondary" fullWidth loading={save.isPending && save.variables === true} onPress={() => save.mutate(true)} />}
        </View>
      }>
      <ScrollView style={{ maxHeight: 380 }}>
        {current.map((l) => {
          const p = info.get(l.product_id);
          return (
            <View key={l.product_id} style={s.line}>
              <View style={{ flex: 1 }}>
                <Typography variant="label" numberOfLines={2}>{p?.name ?? word("account.item")}</Typography>
                <Typography variant="caption" tone="muted">{p ? word("account.today2", { unit_label: p.unit_label, price: formatInr(p.price) }) : ""}</Typography>
              </View>
              <Pressable onPress={() => setLines(current.map((x) => (x.product_id === l.product_id ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("common.oneLess")}>
                <Ionicons name="remove-circle-outline" size={24} color={c.primaryInk} />
              </Pressable>
              <Typography variant="label" weight="heavy">{l.quantity}</Typography>
              <Pressable onPress={() => setLines(current.map((x) => (x.product_id === l.product_id ? { ...x, quantity: Math.min(500, x.quantity + 1) } : x)))} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("common.oneMore")}>
                <Ionicons name="add-circle-outline" size={24} color={c.primaryInk} />
              </Pressable>
              {current.length > 1 ? (
                <Pressable onPress={() => setLines(current.filter((x) => x.product_id !== l.product_id))} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("common.remove")}>
                  <Ionicons name="close" size={20} color={c.muted} />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    list: { padding: 12, paddingBottom: 48, gap: 12 },
    center: { alignItems: "center", gap: 12, padding: 24 },
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    notice: { backgroundColor: c.cream, borderRadius: 12, padding: 10, gap: 4 },
    day: { borderTopWidth: 1, borderTopColor: c.lineSoft, paddingTop: 8, gap: 4 },
    dayHead: { flexDirection: "row", alignItems: "center", gap: 8 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    delivered: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.touch - 8 },
    line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
  }),
);
