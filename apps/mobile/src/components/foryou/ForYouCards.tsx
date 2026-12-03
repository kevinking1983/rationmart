import Ionicons from "@expo/vector-icons/Ionicons";
import type { CustomerSavings, FestivalSoon, SavedPlan, TopUpItem, UpcomingFestival } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { addLines, addProducts, useAdder } from "@/components/home/addToCart";
import { HOME_KEY } from "@/components/home/data";
import { rupees } from "@/components/home/words";
import { Button } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { makeStyles, useTheme } from "@/lib/theme";

import { budgetWords } from "./budget";

type IconName = keyof typeof Ionicons.glyphMap;

export const useForYouStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginHorizontal: 16, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, padding: 14 },
    mint: { backgroundColor: c.mint, borderColor: c.mint },
    deep: { backgroundColor: c.primaryDark, borderColor: c.primaryDark },
    k: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.8, color: c.mintInk },
    kMint: { color: c.primaryInk },
    kDeep: { color: c.goldOnGreen },
    h: { fontSize: t.fs(17), lineHeight: t.fs(22), fontWeight: "800", color: c.ink, marginTop: 3, marginBottom: 2 },
    hDeep: { color: c.onPrimary },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
    subDeep: { color: c.onPrimaryMuted },
    row: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 },
    thumb: { width: 40, height: 40, borderRadius: 10, overflow: "hidden" },
    rowName: { flex: 1, fontSize: t.fs(13), fontWeight: "600", color: c.ink },
    rowSide: { fontSize: t.fs(13), fontWeight: "700", color: c.mintInk },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14, alignItems: "center" },
    note: { fontSize: t.fs(12), fontWeight: "700", color: c.mintInk, marginTop: 8 },
    noteDeep: { color: c.goldOnGreen },
    photos: { flexDirection: "row", gap: 6, marginTop: 10 },
    photo: { width: 44, height: 44, borderRadius: 10, overflow: "hidden", backgroundColor: c.card },
    more: { width: 44, height: 44, borderRadius: 10, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
    moreText: { fontSize: t.fs(12), fontWeight: "800", color: c.primaryInk },
    split: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
    link: { fontSize: t.fs(12), fontWeight: "700", color: c.primaryInk },
    linkDeep: { color: c.onPrimary },
    track: { height: 10, borderRadius: 5, backgroundColor: c.lineSoft, marginTop: 8, overflow: "hidden" },
    fill: { height: 10, borderRadius: 5, backgroundColor: c.primary },
    grid: { flexDirection: "row", gap: 8, marginTop: 10 },
    cell: { flex: 1, backgroundColor: c.sunken, borderRadius: 12, padding: 10 },
    cellBig: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    cellLabel: { fontSize: t.fs(11), lineHeight: t.fs(14), color: c.muted },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
    chip: { backgroundColor: "rgba(255,255,255,0.12)", borderRadius: t.radius.pill, paddingHorizontal: 10, paddingVertical: 6 },
    chipText: { fontSize: t.fs(12), fontWeight: "600", color: c.onPrimary },
    entry: { flexDirection: "row", alignItems: "center", gap: 12 },
    icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    entryTitle: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
  }),
);

/** Your kitchen: the usual items that are due, at the usual quantity. Not now hides it for today. */
export function PantryCard({ items, onLater }: { items: TopUpItem[]; onLater: () => void }) {
  const s = useForYouStyles();
  const adder = useAdder();
  if (!items.length) return null;
  return (
    <View style={s.box}>
      <Text style={s.k}>YOUR KITCHEN</Text>
      <Text style={s.h}>Kitchen basics, ready when you are</Text>
      <Text style={s.sub}>A few kitchen basics, a tap away.</Text>
      {items.map((p) => (
        <Pressable key={p.id} style={s.row} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: p.slug } })} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.unit_label}, ${rupees(p.price * p.quantity)}`}>
          <View style={s.thumb}><ProductImage uri={p.images[0]} size={40} /></View>
          <Text style={s.rowName} numberOfLines={2}>{p.name}</Text>
          <Text style={s.rowSide}>{p.quantity > 1 ? `${p.quantity} × ` : ""}{p.unit_label} · {rupees(p.price * p.quantity)}</Text>
        </Pressable>
      ))}
      {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
      <View style={s.actions}>
        <Button title="Add these to cart" size="sm" loading={adder.busy} onPress={() => void adder.run(() => addProducts(items))} />
        <Button title="Not now" size="sm" variant="secondary" onPress={onLater} />
      </View>
    </View>
  );
}

/** Your monthly list (the saved ration plan), with a peek at its items; without one, an offer to make it. */
export function MonthlyListCard({ plan, storeId }: { plan: SavedPlan | null; storeId: string }) {
  const s = useForYouStyles();
  const adder = useAdder();
  const ids = (plan?.items ?? []).map((i) => i.product_id);
  const products = useQuery({
    queryKey: [HOME_KEY, "plan-products", storeId, ids.join(",")],
    queryFn: () => catalogApi.byIds(storeId, ids.slice(0, 4)),
    enabled: !!storeId && ids.length > 0,
  });
  const open = () => router.push({ pathname: "/account/plan", params: plan ? { section: plan.section } : {} });
  if (!plan || !plan.items.length) {
    return (
      <View style={[s.box, s.mint]}>
        <Text style={[s.k, s.kMint]}>YOUR MONTHLY LIST</Text>
        <Text style={s.h}>A month of staples, in one list</Text>
        <Text style={s.sub}>Tell us your budget and how many eat at home. We suggest the staples; you choose what stays.</Text>
        <View style={s.actions}>
          <Button title="Make my list" size="sm" onPress={open} />
        </View>
      </View>
    );
  }
  const shown = products.data ?? [];
  const more = plan.items.length - shown.length;
  return (
    <View style={[s.box, s.mint]}>
      <Text style={[s.k, s.kMint]}>YOUR MONTHLY LIST</Text>
      <Text style={s.h}>Your month&apos;s essentials, ready when you are</Text>
      <Text style={s.sub}>Your usual items for the month, ready to check. Change anything you like.</Text>
      {shown.length ? (
        <View style={s.photos}>
          {shown.map((p) => (
            <View key={p.id} style={s.photo}><ProductImage uri={p.images[0]} size={44} /></View>
          ))}
          {more > 0 ? <View style={s.more}><Text style={s.moreText}>+{more}</Text></View> : null}
        </View>
      ) : null}
      {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
      <View style={s.actions}>
        <Button title="Take a look" size="sm" onPress={() => router.push("/monthly")} />
        <Button title="Add all to cart" size="sm" variant="secondary" loading={adder.busy} onPress={() => void adder.run(() => addLines(plan.items))} />
      </View>
    </View>
  );
}

/** The monthly budget against this month's orders in the plan's section, in warm words. */
export function BudgetCard({ budget, spent }: { budget: number; spent: number }) {
  const s = useForYouStyles();
  if (budget <= 0) return null;
  const share = Math.min(1, spent / budget);
  return (
    <View style={s.box} accessible accessibilityLabel={`Your monthly budget. ${budgetWords(spent, budget)}. ${rupees(spent)} of ${rupees(budget)} this month.`}>
      <View style={s.split}>
        <View style={{ flex: 1 }}>
          <Text style={s.k}>YOUR MONTHLY BUDGET</Text>
          <Text style={s.h}>{budgetWords(spent, budget)}</Text>
        </View>
        <Pressable onPress={() => router.push("/account/plan")} hitSlop={10} accessibilityRole="button" accessibilityLabel="Change budget">
          <Text style={s.link}>Change budget</Text>
        </Pressable>
      </View>
      <View style={s.track}><View style={[s.fill, { width: `${Math.max(share * 100, spent > 0 ? 3 : 0)}%` }]} /></View>
      <Text style={[s.sub, { marginTop: 6 }]}>{rupees(spent)} of {rupees(budget)} this month</Text>
    </View>
  );
}

/** Your savings this month, from the customer's own bills; boxes with nothing in them are left out. */
export function SavingsBox({ month, year }: { month: CustomerSavings | null; year: CustomerSavings | null }) {
  const s = useForYouStyles();
  const total = month?.total ?? 0;
  const yearTotal = year?.total ?? 0;
  if (total <= 0 && yearTotal <= 0) return null;
  const cells = month
    ? [
        { a: month.on_mrp, l: "against MRP" },
        { a: month.coupons, l: "coupons and offers" },
        { a: month.combos, l: "combos" },
      ].filter((x) => x.a > 0)
    : [];
  return (
    <View style={s.box}>
      <Text style={s.k}>YOUR SAVINGS</Text>
      <Text style={s.h}>{total > 0 ? `Nice! You saved ${rupees(total)} this month` : `You saved ${rupees(yearTotal)} this year`}</Text>
      {cells.length > 1 ? (
        <View style={s.grid}>
          {cells.map((x) => (
            <View key={x.l} style={s.cell}>
              <Text style={s.cellBig}>{rupees(x.a)}</Text>
              <Text style={s.cellLabel}>{x.l}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text style={[s.sub, { marginTop: 8 }]}>
        {total > 0 && yearTotal > total ? `${rupees(yearTotal)} so far this year. ` : ""}From your own bills, compared with MRP.
      </Text>
    </View>
  );
}

/** The festival planner on deep green: the coming festival, a few of its items, and the planner. */
export function FestivalCard({ upcoming, next }: { upcoming: UpcomingFestival | null; next: FestivalSoon | null }) {
  const s = useForYouStyles();
  const f = upcoming ?? next;
  if (!f) return null;
  const open = (recipes?: boolean) => router.push({ pathname: "/festival", params: recipes ? { id: f.festival_id, show: "recipes" } : { id: f.festival_id } });
  return (
    <View style={[s.box, s.deep]}>
      <Text style={[s.k, s.kDeep]}>FESTIVAL PLANNER</Text>
      <Text style={[s.h, s.hDeep]}>{upcoming ? upcoming.title : `Plan ahead for ${f.name}`}</Text>
      <Text style={[s.sub, s.subDeep]}>{upcoming ? `${upcoming.line} ` : ""}Bulk items come easy with 2-day delivery.</Text>
      {upcoming?.preview.length ? (
        <View style={s.chips}>
          {upcoming.preview.slice(0, 4).map((p) => (
            <View key={p.product_id} style={s.chip}><Text style={s.chipText}>{p.label}</Text></View>
          ))}
        </View>
      ) : null}
      <View style={s.actions}>
        <Button title="Plan my festive list" size="sm" variant="accent" onPress={() => open()} />
        <Pressable onPress={() => open(true)} hitSlop={8} accessibilityRole="button" style={{ paddingHorizontal: 8, paddingVertical: 8 }}>
          <Text style={[s.link, s.linkDeep]}>Festival recipes ›</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** A plain way in: an icon, what it is, one line, and a small button. */
export function EntryCard({ icon, title, body, action, onPress }: { icon: IconName; title: string; body: string; action: string; onPress: () => void }) {
  const s = useForYouStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.box, s.entry, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}>
      <View style={s.icon}><Ionicons name={icon} size={22} color={c.primaryInk} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.entryTitle}>{title}</Text>
        <Text style={s.sub}>{body}</Text>
      </View>
      <Text style={s.link}>{action} ›</Text>
    </Pressable>
  );
}

