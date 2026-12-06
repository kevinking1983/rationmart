import Ionicons from "@expo/vector-icons/Ionicons";
import type { Product, SmartMonthlyList } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { useCartBarSpace } from "@/components/cart/CartBar";
import { ScreenTitle } from "@/components/cook/parts";
import { addProduct } from "@/components/home/addToCart";
import { HOME_KEY } from "@/components/home/data";
import { rupees } from "@/components/home/words";
import { Button, Screen, Tag } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { notifierApi } from "@/lib/api/notifier";
import { askLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginHorizontal: 16, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, padding: 14, gap: 10 },
    mint: { backgroundColor: c.mint, borderColor: c.mint },
    cream: { backgroundColor: c.cream, borderColor: c.cream },
    k: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.8, color: c.mintInk },
    h: { fontSize: t.fs(17), lineHeight: t.fs(22), fontWeight: "800", color: c.ink },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted },
    line: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.lineSoft },
    thumb: { width: 40, height: 40, borderRadius: 10, overflow: "hidden" },
    name: { fontSize: t.fs(13), lineHeight: t.fs(17), fontWeight: "600", color: c.ink },
    size: { fontSize: t.fs(11), color: c.muted },
    stepper: { flexDirection: "row", alignItems: "center", backgroundColor: c.primary, borderRadius: t.radius.button, minHeight: t.fs(32) },
    stepBtn: { width: t.fs(30), height: t.fs(32), alignItems: "center", justifyContent: "center" },
    qty: { minWidth: t.fs(20), textAlign: "center", fontSize: t.fs(13), fontWeight: "800", color: c.onPrimary },
    price: { minWidth: t.fs(58), textAlign: "right", fontSize: t.fs(13), fontWeight: "800", color: c.ink },
    other: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "space-between" },
    otherText: { flex: 1, fontSize: t.fs(12), lineHeight: t.fs(17), color: c.ink },
    totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", paddingTop: 10, borderTopWidth: 1, borderTopColor: c.line },
    total: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    note: { fontSize: t.fs(12), lineHeight: t.fs(17), fontWeight: "700", color: c.mintInk },
    link: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk },
  }),
);

type Line = { product: Product; quantity: number; similarFor: string | null };

const dayText = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/**
 * notify build (0143): the smart monthly list, what the month's message and For you's "Take a look"
 * open. The customer's usual items and amounts, leaving out what they bought recently, a "similar"
 * item where theirs is out of stock, within their monthly budget, seasonal extras apart, the total.
 * Fixed rules, not AI: nothing reaches the cart until they tap "Approve and add to cart".
 */
export default function MonthlyListScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const signedIn = useAuth((st) => !!st.session);
  const section = useLocation((st) => st.section);
  const storeId = useLocation((st) => st.store?.id ?? "");
  const bottomSpace = useCartBarSpace();
  const list = useQuery({
    queryKey: [HOME_KEY, "monthly-smart", storeId, section],
    queryFn: () => notifierApi.monthlyList(storeId, section),
    enabled: signedIn && !!storeId,
  });
  const ids = useMemo(() => {
    const d = list.data;
    return d ? [...new Set([...d.lines, ...d.extras].map((l) => l.product_id).concat(d.left_out.map((l) => l.product_id), d.over_budget.map((l) => l.product_id)))] : [];
  }, [list.data]);
  const products = useQuery({
    queryKey: [HOME_KEY, "monthly-smart-products", storeId, ids.join(",")],
    queryFn: () => catalogApi.byIds(storeId, ids),
    enabled: ids.length > 0,
  });
  const byId = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  // The list as the database made it; the customer's changes are kept on top until the list changes.
  const base = useMemo<Line[] | null>(() => {
    if (!list.data || !products.data) return null;
    return list.data.lines.flatMap((l) => {
      const p = byId.get(l.product_id);
      return p ? [{ product: p, quantity: l.quantity, similarFor: l.similar_for ? `${l.similar_for.name} ${l.similar_for.unit_label}` : null }] : [];
    });
  }, [list.data, products.data, byId]);
  const [edit, setEdit] = useState<{ base: Line[] | null; lines: Line[]; added: string[] } | null>(null);
  const mine = edit && edit.base === base ? edit : null;
  const lines = mine ? mine.lines : base;
  const added = mine ? mine.added : [];
  const setLines = (next: Line[]) => setEdit({ base, lines: next, added });
  const [note, setNote] = useState<string | null>(null);

  const putBack = (productId: string, quantity = 1) => {
    const p = byId.get(productId);
    if (!p || !lines) return;
    setEdit({ base, lines: [...lines, { product: p, quantity, similarFor: null }], added: [...added, productId] });
  };
  const setQty = (i: number, q: number) =>
    setLines((lines ?? []).flatMap((l, j) => (j !== i ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, MAX_PER_LINE) }])));
  const total = (lines ?? []).reduce((n, l) => n + l.product.price * l.quantity, 0);
  const approve = () => {
    let n = 0;
    for (const l of lines ?? []) if (l.product.available > 0 && addProduct(l.product, l.quantity, storeId, { from: "list", list: "monthly" }) > 0) n += 1;
    if (!n) return setNote(word("monthly.thoseArenTIn"));
    router.push("/cart");
  };
  const d: SmartMonthlyList | undefined = list.data;
  const shown = <T extends { product_id: string }>(arr: T[]) => arr.filter((x) => !added.includes(x.product_id));

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace + 24 }} showsVerticalScrollIndicator={false}>
        <ScreenTitle title={d ? word("monthly.theMonthlyList3", { value: d.month.split(" ")[0] }) : word("monthly.theMonthlyList")} sub={word("monthly.yourMonthSEssentials")} />
        {!signedIn ? (
          <View style={[s.box, s.mint]}>
            <Text style={s.h}>{word("monthly.logInToSee")}</Text>
            <Button title={word("common.logIn")} size="sm" style={{ alignSelf: "flex-start" }} onPress={() => askLogin({ reason: word("monthly.logInToSeeYour") })} />
          </View>
        ) : !storeId ? (
          <View style={[s.box, s.mint]}>
            <Text style={s.h}>{word("common.setYourDeliveryLocation")}</Text>
            <Text style={s.sub}>{word("monthly.theListUsesToday")}</Text>
            <Button title={word("common.setDeliveryLocation")} size="sm" style={{ alignSelf: "flex-start" }} onPress={() => router.push("/location")} />
          </View>
        ) : list.isLoading || (ids.length > 0 && products.isLoading) ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} />
        ) : list.isError ? (
          <View style={s.box}>
            <Text style={s.sub}>{word("monthly.couldNotLoadThe")}</Text>
            <Button title={word("common.tryAgain")} variant="secondary" size="sm" style={{ alignSelf: "flex-start" }} onPress={() => void list.refetch()} />
          </View>
        ) : !d || (!lines?.length && !d.left_out.length && !d.over_budget.length) ? (
          <View style={[s.box, s.mint]}>
            <Text style={s.h}>{word("common.aMonthOfStaples")}</Text>
            <Text style={s.sub}>{word("common.tellUsYourBudget")}</Text>
            <Button title={word("common.makeMyList")} size="sm" style={{ alignSelf: "flex-start" }} onPress={() => router.push("/account/plan")} />
          </View>
        ) : (
          <>
            <View style={s.box}>
              <Text style={s.k}>{(lines?.length ?? 0)} {(lines?.length ?? 0) === 1 ? word("common.item2") : word("common.items")} · {rupees(total)}</Text>
              {d.budget ? (
                <Text style={s.sub}>{total <= d.budget ? word("monthly.fitsYourMonthlyBudget", { budget: rupees(d.budget) }) : word("monthly.aLittleOverYour", { budget: rupees(d.budget) })}</Text>
              ) : null}
              {(lines ?? []).map((l, i) => (
                <View key={l.product.id} style={s.line}>
                  <View style={s.thumb}><ProductImage uri={l.product.images[0]} size={40} outOfStock={l.product.available <= 0} /></View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.name} numberOfLines={2}>{l.product.name}</Text>
                    <Text style={s.size}>{l.product.unit_label} · {rupees(l.product.price)}</Text>
                    {l.similarFor ? (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Tag label={word("monthly.similar")} tone="cream" />
                        <Text style={s.size} numberOfLines={2}>{word("monthly.for")}{l.similarFor}{word("common.outOfStock")}</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={s.stepper}>
                    <Pressable onPress={() => setQty(i, l.quantity - 1)} style={s.stepBtn} accessibilityRole="button" accessibilityLabel={word("common.oneLess2", { name: l.product.name })}>
                      <Ionicons name="remove" size={16} color={c.onPrimary} />
                    </Pressable>
                    <Text style={s.qty} accessibilityLiveRegion="polite">{l.quantity}</Text>
                    <Pressable onPress={() => setQty(i, l.quantity + 1)} style={s.stepBtn} accessibilityRole="button" accessibilityLabel={word("common.oneMore2", { name: l.product.name })}>
                      <Ionicons name="add" size={16} color={c.onPrimary} />
                    </Pressable>
                  </View>
                  <Text style={s.price}>{rupees(l.product.price * l.quantity)}</Text>
                </View>
              ))}
              <View style={s.totalRow}>
                <Text style={s.total}>{word("monthly.total")}</Text>
                <Text style={s.total}>{rupees(total)}</Text>
              </View>
              {note ? <Text style={s.note} accessibilityLiveRegion="polite">{note}</Text> : null}
              <Button title={word("monthly.approveAndAddTo")} disabled={!lines?.length} onPress={approve} />
              <Button title={word("common.edit")} variant="secondary" onPress={() => router.push({ pathname: "/account/plan", params: { section: d.section } })} />
              <Text style={s.sub}>{word("monthly.theListIsYours")}</Text>
            </View>

            {shown(d.left_out).length ? (
              <View style={s.box}>
                <Text style={s.k}>{word("monthly.leftOutThisMonth")}</Text>
                {shown(d.left_out).map((x) => (
                  <View key={x.product_id} style={s.other}>
                    <Text style={s.otherText}>{x.name} {x.unit_label}{x.bought_at ? word("monthly.boughtOn", { bought_at: dayText(x.bought_at) }) : ""}</Text>
                    {byId.get(x.product_id) ? <Button title={word("monthly.addBack")} size="sm" variant="secondary" onPress={() => putBack(x.product_id, x.quantity ?? 1)} /> : null}
                  </View>
                ))}
              </View>
            ) : null}

            {shown(d.over_budget).length ? (
              <View style={s.box}>
                <Text style={s.k}>{word("monthly.overTheBudget")}</Text>
                {shown(d.over_budget).map((x) => (
                  <View key={x.product_id} style={s.other}>
                    <Text style={s.otherText}>{x.name} {x.unit_label}</Text>
                    {byId.get(x.product_id) ? <Button title={word("monthly.addBack")} size="sm" variant="secondary" onPress={() => putBack(x.product_id, x.quantity ?? 1)} /> : null}
                  </View>
                ))}
              </View>
            ) : null}

            {d.unavailable.length ? (
              <View style={s.box}>
                <Text style={s.k}>{word("monthly.notInStockNow")}</Text>
                <Text style={s.sub}>{d.unavailable.map((x) => `${x.name} ${x.unit_label}`).join(", ")}</Text>
              </View>
            ) : null}

            {shown(d.extras).filter((x) => byId.get(x.product_id)).length ? (
              <View style={[s.box, s.cream]}>
                <Text style={[s.k, { color: c.goldInk }]}>{d.extras[0].why.toUpperCase()}{word("monthly.extrasNotInThe")}</Text>
                {shown(d.extras).flatMap((x) => {
                  const p = byId.get(x.product_id);
                  return p ? [(
                    <View key={x.product_id} style={s.other}>
                      <Text style={s.otherText}>{p.name} {p.unit_label} · {rupees(p.price)}</Text>
                      <Button title={word("common.add2")} size="sm" variant="secondary" onPress={() => putBack(x.product_id, x.quantity)} />
                    </View>
                  )] : [];
                })}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
