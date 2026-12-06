import Ionicons from "@expo/vector-icons/Ionicons";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { OptionCard } from "@/components/checkout/OptionCard";
import { ProductImage } from "@/components/catalog/ProductImage";
import { Button, Screen, Segmented, TextField, Typography } from "@/components/ui";
import {
  b2bOrdersApi,
  dateWords,
  DAY_LONG,
  DAY_SHORT,
  describeStandingError,
  receivingWords,
  STANDING_PRICES_NOTE,
  standingListDays,
  standingNextDates,
  standingPromise,
  useBusinessProfile,
  windowChoices,
  windowWords,
  type StandingInput,
  type StandingOrder,
} from "@/lib/api/b2b";
import { catalogApi } from "@/lib/api/catalog";
import { ordersApi, type Order } from "@/lib/api/orders";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** A line on the setup form, with what the page shows (today's price at the shop). */
interface Line {
  product_id: string;
  quantity: number;
  name: string;
  unit_label: string;
  image: string | null;
  price: number;
}

const FREQUENCIES = [
  { value: "weekly", label: word("account.everyWeek") },
  { value: "fortnightly", label: word("account.every2Weeks") },
  { value: "monthly", label: word("account.monthlyOnADate") },
] as const;

/**
 * Set up a standing order, or change it for good (b2border build, 0151; the B2B-StandingSetup
 * mockup): which days, how often (every week, every 2 weeks, monthly on a date), the list (the same
 * each day or one per day) with today's prices, the delivery time inside the receiving hours, the first
 * order and how to pay (at delivery, or prepaid online; never on credit). From the shop chosen on
 * Business. Nothing of it is kept on the phone.
 */
export default function StandingSetupScreen() {
  const { colors: c } = useTheme();
  const { id, from } = useLocalSearchParams<{ id?: string; from?: string }>();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const business = useBusinessProfile();
  const shop = useLocation((st) => st.stores.b2b ?? null);
  const mine = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: !!userId });
  const existing = id ? mine.data?.standing.find((x) => x.id === id) ?? null : null;
  // leftovers build: a past order's "Repeat it" starts a new standing order with that order's items.
  const repeat = useQuery({ queryKey: ["order", from, "repeat"], queryFn: () => ordersApi.get(from!), enabled: !!from && !id });
  if (mine.isLoading || business.isLoading || repeat.isLoading) return <ActivityIndicator color={c.primaryInk} style={{ marginTop: 48 }} accessibilityLabel={word("common.loading")} />;
  if (!(existing?.store_id ?? shop?.id)) {
    return (
      <Screen padded edges={["bottom"]}>
        <Stack.Screen options={{ title: word("common.standingOrder") }} />
        <Typography tone="muted">{word("account.chooseAWholesaleShop")}</Typography>
        <Button title={word("common.chooseAShop")} style={{ marginTop: 12 }} onPress={() => { useLocation.getState().setSection("b2b"); router.navigate("/(tabs)"); }} />
      </Screen>
    );
  }
  return <Setup key={existing?.id ?? from ?? "new"} id={id ?? null} existing={existing} repeat={id ? null : repeat.data ?? null} />;
}

/** leftovers build: the lines of a past order to repeat (removed lines and lines without a product left out). */
const linesOfOrder = (o: Order): Line[] => {
  const out: Line[] = [];
  for (const i of o.order_items) {
    if (!i.product_id || i.quantity <= 0 || i.change === "removed") continue;
    const had = out.find((x) => x.product_id === i.product_id);
    if (had) had.quantity = Math.min(500, had.quantity + i.quantity);
    else out.push({ product_id: i.product_id, quantity: Math.min(500, i.quantity), name: i.name, unit_label: i.unit_label, image: i.image_url, price: i.unit_price });
  }
  return out;
};

/** The lists of a standing order as the form starts. */
const listsOf = (existing: StandingOrder | null): Record<string, Line[]> => {
  const by: Record<string, Line[]> = {};
  for (const l of existing?.lists ?? []) (by[String(l.day)] ??= []).push({ product_id: l.product_id, quantity: l.quantity, name: l.name, unit_label: l.unit_label, image: l.image_url, price: l.price });
  return Object.keys(by).length ? by : { "0": [] };
};

function Setup({ id, existing, repeat }: { id: string | null; existing: StandingOrder | null; repeat?: Order | null }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const business = useBusinessProfile();
  const location = useLocation((st) => st.location);
  const shop = useLocation((st) => st.stores.b2b ?? null);
  const section = useLocation((st) => st.section);
  const cartStore = useCart((st) => st.storeId);
  const cartLines = useCart((st) => st.lines);
  const mine = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: !!userId });
  const storeId = existing?.store_id ?? shop?.id ?? null;
  const storeName = existing?.store_name ?? shop?.name ?? "";
  const addressId = existing?.address_id ?? location?.addressId ?? null;

  // Changing for good: the standing order as it is.
  const [frequency, setFrequency] = useState<StandingInput["frequency"]>(existing?.frequency ?? "weekly");
  const [days, setDays] = useState<number[]>(existing?.days.length ? existing.days : [1]);
  const [monthDay, setMonthDay] = useState(existing?.month_day ?? 1);
  const [sameList, setSameList] = useState(existing?.same_list ?? true);
  // leftovers build: "Repeat it" fills the list with the past order's items when it was from this shop.
  const repeatHere = !existing && repeat && repeat.channel === "b2b" && repeat.store_id === storeId ? repeat : null;
  const [lists, setLists] = useState<Record<string, Line[]>>(() => (repeatHere ? { "0": linesOfOrder(repeatHere) } : listsOf(existing)));
  const [tab, setTab] = useState(0);
  const [win, setWindow] = useState<{ from: string; to: string } | null>(existing ? { from: existing.window_from, to: existing.window_to } : null);
  const [payment, setPayment] = useState<StandingInput["payment"]>(existing?.payment ?? "cod");
  const [startsOn, setStartsOn] = useState<string | null>(existing?.starts_on ?? null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  const listDays = standingListDays({ frequency, days, same_list: sameList });
  const key = String(listDays.includes(tab) ? tab : listDays[0]);
  const current = lists[key] ?? [];
  const setCurrent = (next: Line[]) => setLists((v) => ({ ...v, [key]: next }));
  const addLine = (l: Omit<Line, "quantity">, quantity = 1) => {
    const found = current.find((x) => x.product_id === l.product_id);
    setCurrent(found ? current.map((x) => (x.product_id === l.product_id ? { ...x, quantity: Math.min(500, x.quantity + quantity) } : x)) : [...current, { ...l, quantity }]);
  };
  const amount = current.reduce((n, l) => n + l.price * l.quantity, 0);

  const times = useMemo(() => business.data?.receiving_times ?? [], [business.data]);
  const choices = useMemo(() => windowChoices(times), [times]);
  const chosenWindow = win ?? choices[0] ?? null;
  const openFrom = mine.data?.open_from ?? null;
  const dates = openFrom ? standingNextDates({ frequency, days, month_day: monthDay }, openFrom, 6) : [];
  const firstDate = startsOn && (dates.includes(startsOn) || startsOn === existing?.starts_on) ? startsOn : dates[0] ?? null;

  const search = useQuery({ queryKey: ["standing-search", storeId, query], queryFn: () => catalogApi.search(storeId!, query, 20), enabled: !!storeId && query.trim().length >= 2 });
  const past = useQuery({ queryKey: ["orders", userId, "standing-copy"], queryFn: () => ordersApi.list(), enabled: !!userId && adding });
  const pastHere = (past.data ?? []).filter((o) => o.channel === "b2b" && o.store_id === storeId && o.status === "delivered").slice(0, 5);
  const cartHere = section === "b2b" && cartStore === storeId ? Object.values(cartLines).filter((l) => l.quantity > 0) : [];

  const save = useMutation({
    mutationFn: async () => {
      if (!storeId || !addressId) throw new Error("Choose a wholesale shop and a saved delivery address first.");
      if (!chosenWindow) throw new Error("Add your receiving hours under Account › Business details first.");
      if (!firstDate) throw new Error("Choose the days (or a date in the month) the order comes.");
      const out: StandingInput["lists"] = {};
      for (const d of listDays) out[String(d)] = (lists[String(d)] ?? []).map((l) => ({ product_id: l.product_id, quantity: l.quantity }));
      try {
        return await b2bOrdersApi.standingSave(id ?? null, {
          store_id: storeId, address_id: addressId, frequency, days: frequency === "monthly" ? [] : days, month_day: frequency === "monthly" ? monthDay : null,
          same_list: listDays.length === 1, lists: out, window_from: chosenWindow.from, window_to: chosenWindow.to, payment, starts_on: firstDate,
        });
      } catch (e) {
        throw new Error(describeStandingError(e));
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["standing", userId] });
      router.replace("/account/standing");
    },
  });

  const toggleDay = (d: number) => setDays((v) => (v.includes(d) ? (v.length > 1 ? v.filter((x) => x !== d) : v) : [...v, d].sort()));
  const hours = receivingWords(business.data?.receiving_days, times);

  return (
    <Screen padded={false} edges={["bottom"]} keyboard>
      <Stack.Screen options={{ title: id ? word("account.changeForGood") : word("common.standingOrder") }} />
      <ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
        <View style={s.card}>
          <Typography variant="micro" tone="muted">{word("account.from")}</Typography>
          <Typography variant="heading">{storeName}</Typography>
        </View>

        <View style={s.card}>
          <Typography variant="label" weight="heavy">{word("account.howOften")}</Typography>
          <Segmented options={FREQUENCIES} value={frequency} onChange={setFrequency} accessibilityLabel={word("account.howOften")} />
          {frequency === "monthly" ? (
            <>
              <Typography variant="caption" tone="muted">{word("account.monthlyPickTheDate")}</Typography>
              <View style={s.wrap}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => (
                  <Pressable key={n} onPress={() => setMonthDay(n)} style={[s.dateChip, monthDay === n && s.on]} accessibilityRole="radio" accessibilityState={{ checked: monthDay === n }}>
                    <Typography variant="label" weight={monthDay === n ? "heavy" : "medium"} tone={monthDay === n ? "primary" : "default"}>{n}</Typography>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <>
              <Typography variant="label" weight="heavy">{word("account.whichDays")}</Typography>
              <View style={s.wrap}>
                {DAY_SHORT.map((label, i) => (
                  <Pressable key={label} onPress={() => toggleDay(i + 1)} style={[s.dayChip, days.includes(i + 1) && s.on]} accessibilityRole="checkbox" accessibilityState={{ checked: days.includes(i + 1) }} accessibilityLabel={DAY_LONG[i]}>
                    <Typography variant="label" weight={days.includes(i + 1) ? "heavy" : "medium"} tone={days.includes(i + 1) ? "primary" : "default"}>{label}</Typography>
                  </Pressable>
                ))}
              </View>
            </>
          )}
        </View>

        <View style={s.card}>
          <Typography variant="label" weight="heavy">{word("account.theList")}</Typography>
          {frequency !== "monthly" && days.length > 1 ? (
            <Segmented options={[{ value: "same", label: word("account.sameListEachDay") }, { value: "per", label: word("account.aListPerDay") }]} value={sameList ? "same" : "per"} onChange={(v) => setSameList(v === "same")} accessibilityLabel={word("account.theList")} />
          ) : null}
          {listDays.length > 1 ? (
            <View style={s.wrap}>
              {listDays.map((d) => (
                <Pressable key={d} onPress={() => setTab(d)} style={[s.tab, String(d) === key && s.on]} accessibilityRole="tab" accessibilityState={{ selected: String(d) === key }}>
                  <Typography variant="label" weight={String(d) === key ? "heavy" : "medium"}>{DAY_LONG[d - 1]} · {(lists[String(d)] ?? []).length}{word("account.items")}</Typography>
                </Pressable>
              ))}
            </View>
          ) : null}
          {current.map((l) => (
            <View key={l.product_id} style={s.line}>
              <ProductImage uri={l.image} size={40} />
              <View style={{ flex: 1 }}>
                <Typography variant="label" numberOfLines={2}>{l.name}</Typography>
                <Typography variant="caption" tone="muted">{l.unit_label} · {formatInr(l.price)}{word("account.today")}</Typography>
              </View>
              <View style={s.stepper}>
                <Pressable onPress={() => setCurrent(current.map((x) => (x.product_id === l.product_id ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("common.oneLess2", { name: l.name })}>
                  <Ionicons name="remove-circle-outline" size={24} color={c.primaryInk} />
                </Pressable>
                <Typography variant="label" weight="heavy">{l.quantity}</Typography>
                <Pressable onPress={() => setCurrent(current.map((x) => (x.product_id === l.product_id ? { ...x, quantity: Math.min(500, x.quantity + 1) } : x)))} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("common.oneMore2", { name: l.name })}>
                  <Ionicons name="add-circle-outline" size={24} color={c.primaryInk} />
                </Pressable>
              </View>
              <Pressable onPress={() => setCurrent(current.filter((x) => x.product_id !== l.product_id))} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("common.remove2", { name: l.name })}>
                <Ionicons name="close" size={20} color={c.muted} />
              </Pressable>
            </View>
          ))}
          {repeatHere ? <Typography variant="caption" tone="muted">{word("account.repeatingOrder", { order_number: repeatHere.order_number })}</Typography> : null}
          {!existing && repeat && !repeatHere ? <Typography variant="caption" tone="gold">{word("account.repeatOtherShop", { order_number: repeat.order_number })}</Typography> : null}
          {adding ? (
            <View style={{ gap: 8 }}>
              <TextField label={word("account.findAnItemAt")} value={query} onChangeText={setQuery} autoCorrect={false} placeholder={word("account.forExampleIdliRava")} />
              {(search.data ?? []).map((p) => (
                <Pressable key={p.id} onPress={() => addLine({ product_id: p.id, name: p.name, unit_label: p.unit_label, image: p.images[0] ?? null, price: p.price })} style={s.found} accessibilityRole="button" accessibilityLabel={word("common.add5", { name: p.name })}>
                  <Typography variant="label" style={{ flex: 1 }} numberOfLines={1}>{p.name} · {p.unit_label}</Typography>
                  <Typography variant="label" weight="heavy" tone="primary">{formatInr(p.price)}{word("account.add")}</Typography>
                </Pressable>
              ))}
              {cartHere.length ? (
                <Button title={word("account.copyMyBusinessCartItems", { cartHere: cartHere.length })} variant="secondary" size="sm" onPress={() => cartHere.forEach((l) => addLine({ product_id: l.productId, name: l.name, unit_label: l.unit_label, image: l.image, price: l.price }, l.quantity))} />
              ) : null}
              {pastHere.map((o) => (
                <Button key={o.id} title={word("account.copyOrderItems", { order_number: o.order_number, value: o.order_items.filter((i) => i.quantity > 0 && i.change !== "removed").length })} variant="ghost" size="sm"
                  onPress={() => o.order_items.filter((i) => i.quantity > 0 && i.change !== "removed" && i.product_id).forEach((i) => addLine({ product_id: i.product_id, name: i.name, unit_label: i.unit_label, image: i.image_url, price: i.unit_price }, i.quantity))} />
              ))}
            </View>
          ) : (
            <Button title={word("account.addItems")} variant="ghost" size="sm" onPress={() => setAdding(true)} />
          )}
          <View style={s.total}>
            <Typography variant="label" weight="heavy">{listDays.length > 1 ? word("account.atTodaySPrices2", { DAY_LONG: DAY_LONG[Number(key) - 1] }) : word("account.atTodaySPrices")}</Typography>
            <Typography variant="label" weight="heavy">{formatInr(amount)}</Typography>
          </View>
          <Typography variant="caption" tone="muted">{STANDING_PRICES_NOTE}</Typography>
        </View>

        <View style={s.card}>
          <Typography variant="label" weight="heavy">{word("common.deliveryTime")}</Typography>
          {choices.length ? (
            <View style={s.wrap}>
              {choices.map((w) => {
                const on = chosenWindow?.from === w.from && chosenWindow?.to === w.to;
                return (
                  <Pressable key={`${w.from}-${w.to}`} onPress={() => setWindow(w)} style={[s.tab, on && s.on]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    <Typography variant="label" weight={on ? "heavy" : "medium"}>{windowWords(w.from, w.to)}</Typography>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Typography variant="caption" tone="muted">{hours ? word("account.insideYourReceivingHours", { hours }) : word("account.addYourReceivingHours")}</Typography>
          <Button title={word("common.changeHours")} variant="ghost" size="sm" onPress={() => router.push("/account/business")} />
        </View>

        <View style={s.card}>
          <Typography variant="label" weight="heavy">{word("account.firstOrder")}</Typography>
          <View style={s.wrap}>
            {dates.map((d) => (
              <Pressable key={d} onPress={() => setStartsOn(d)} style={[s.tab, firstDate === d && s.on]} accessibilityRole="radio" accessibilityState={{ checked: firstDate === d }}>
                <Typography variant="label" weight={firstDate === d ? "heavy" : "medium"}>{dateWords(d)}</Typography>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={s.card}>
          <Typography variant="label" weight="heavy">{word("common.payment")}</Typography>
          <OptionCard icon="cash-outline" title={word("account.payAtDelivery")} subtitle={word("account.cashOrUpiAt")} selected={payment === "cod"} onPress={() => setPayment("cod")} />
          <OptionCard icon="phone-portrait-outline" title={word("account.prepaidOnline")} subtitle={word("account.upiCardOrNetbanking")} selected={payment === "prepaid"} onPress={() => setPayment("prepaid")} />
          <Typography variant="caption" tone="muted">{word("common.neverOnCredit")}</Typography>
        </View>

        <Typography variant="caption" tone="muted" style={{ marginHorizontal: 4 }}>{standingPromise(mine.data?.cutoff ?? "21:00")}</Typography>
        {save.error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{save.error instanceof Error ? save.error.message : word("common.couldNotSave")}</Typography> : null}
        <Button title={id ? word("account.saveForGood") : word("account.startTheStandingOrder")} fullWidth loading={save.isPending} onPress={() => save.mutate()} />
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    list: { padding: 12, paddingBottom: 48, gap: 12 },
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    dayChip: { borderWidth: 1, borderColor: c.line, borderRadius: t.radius.button, minWidth: t.fs(42), minHeight: t.touch - 4, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
    dateChip: { borderWidth: 1, borderColor: c.line, borderRadius: t.radius.button, minWidth: t.fs(38), minHeight: t.fs(38), alignItems: "center", justifyContent: "center" },
    tab: { borderWidth: 1, borderColor: c.line, borderRadius: t.radius.pill, paddingHorizontal: 12, minHeight: t.touch - 4, justifyContent: "center" },
    on: { borderColor: c.primaryInk, backgroundColor: c.mint },
    line: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    stepper: { flexDirection: "row", alignItems: "center", gap: 8 },
    found: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.touch, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    total: { flexDirection: "row", justifyContent: "space-between", paddingTop: 6 },
  }),
);
