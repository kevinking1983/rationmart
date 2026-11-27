import Ionicons from "@expo/vector-icons/Ionicons";
import type { PlanItem, Product, Section } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { ScreenTitle } from "@/components/cook/parts";
import { addProduct } from "@/components/home/addToCart";
import { HOME_KEY } from "@/components/home/data";
import { rupees } from "@/components/home/words";
import { Button, Screen, TextField } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { makeStyles, useTheme } from "@/lib/theme";
import { useCartBarSpace } from "@/components/cart/CartBar";
import { MAX_PER_LINE } from "@/stores/cart";
import { useLocation } from "@/stores/location";

type Line = { product: Product; quantity: number; reason: string | null };

const SECTION_NAME: Record<Section, string> = { ten_min: "10-minute", two_day: "2-day", b2b: "Business" };

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginHorizontal: 16, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, padding: 14, gap: 10 },
    mint: { backgroundColor: c.mint, borderColor: c.mint },
    cream: { backgroundColor: c.cream, borderColor: c.cream },
    k: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.8, color: c.mintInk },
    kMint: { color: c.primaryInk },
    h: { fontSize: t.fs(17), lineHeight: t.fs(22), fontWeight: "800", color: c.ink },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted },
    row: { flexDirection: "row", gap: 12 },
    line: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.lineSoft },
    thumb: { width: 40, height: 40, borderRadius: 10, overflow: "hidden" },
    name: { fontSize: t.fs(13), lineHeight: t.fs(17), fontWeight: "600", color: c.ink },
    size: { fontSize: t.fs(11), color: c.muted },
    reason: { fontSize: t.fs(11), lineHeight: t.fs(15), color: c.mintInk, fontWeight: "600" },
    out: { fontSize: t.fs(11), color: c.dangerInk, fontWeight: "700" },
    stepper: { flexDirection: "row", alignItems: "center", backgroundColor: c.primary, borderRadius: t.radius.button, minHeight: t.fs(32) },
    stepBtn: { width: t.fs(30), height: t.fs(32), alignItems: "center", justifyContent: "center" },
    qty: { minWidth: t.fs(20), textAlign: "center", fontSize: t.fs(13), fontWeight: "800", color: c.onPrimary },
    price: { minWidth: t.fs(58), textAlign: "right", fontSize: t.fs(13), fontWeight: "800", color: c.ink },
    totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", paddingTop: 10, borderTopWidth: 1, borderTopColor: c.line },
    total: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    bar: { height: 8, borderRadius: 4, backgroundColor: c.lineSoft, overflow: "hidden" },
    fill: { height: 8, borderRadius: 4, backgroundColor: c.primary },
    message: { fontSize: t.fs(13), lineHeight: t.fs(18), fontWeight: "700", color: c.mintInk, marginHorizontal: 16, marginTop: 12 },
  }),
);

/**
 * Your monthly list (the ration plan, in the For you look): a budget and household size give a
 * month of staples from the brands the customer usually buys (or the best value), within the
 * budget. Fixed rules, not AI; the customer edits it, saves it and adds it to the cart in one go.
 * Opened with ?section= for the section the list was saved in.
 */
export default function PlanScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ section?: string }>();
  const current = useLocation((st) => st.section);
  const setSection = useLocation((st) => st.setSection);
  const asked = (["ten_min", "two_day", "b2b"] as const).find((x) => x === params.section) ?? null;
  // The list belongs to one section; ordering it happens in that section's cart.
  const section: Section = asked ?? current;
  const elsewhere = section !== current;
  const store = useLocation((st) => st.store);
  const storeId = elsewhere ? "" : (store?.id ?? "");
  const bottomSpace = useCartBarSpace();
  const saved = useQuery({ queryKey: [HOME_KEY, "plan", section, "screen"], queryFn: () => uspApi.plan.get(section) });
  const savedLines = useQuery({
    queryKey: [HOME_KEY, "plan-lines", section, saved.data?.updated_at ?? "", storeId],
    queryFn: async (): Promise<Line[]> => {
      const plan = saved.data!;
      const products = await catalogApi.byIds(storeId, plan.items.map((i) => i.product_id));
      return plan.items.flatMap((i) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: null }] : [];
      });
    },
    enabled: !!saved.data && !!storeId,
  });
  const [budgetInput, setBudget] = useState<string | null>(null);
  const [peopleInput, setPeople] = useState<string | null>(null);
  const [edited, setLines] = useState<Line[] | null>(null);
  const [leftOut, setLeftOut] = useState<{ label: string; why: string }[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const budget = budgetInput ?? (saved.data ? String(saved.data.monthly_budget / 100) : "");
  const people = peopleInput ?? (saved.data ? String(saved.data.people) : "3");
  const lines = edited ?? savedLines.data ?? null;

  const suggest = useMutation({
    mutationFn: async () => {
      if (!storeId) throw new Error("Choose your delivery location first.");
      const paise = Math.round(Number(budget) * 100);
      if (!paise || paise < 10000) throw new Error("Enter your monthly budget in rupees (at least ₹100).");
      const sg = await uspApi.plan.suggest(storeId, paise, Number(people) || 1);
      const products = await catalogApi.byIds(storeId, sg.items.map((i) => i.product_id));
      return { sg, products };
    },
    onSuccess: ({ sg, products }) => {
      setLines(sg.items.flatMap((i: PlanItem) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: i.reason }] : [];
      }));
      setLeftOut(sg.left_out);
      setMessage(null);
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Couldn't suggest a list just now."),
  });
  const save = useMutation({
    mutationFn: () => uspApi.plan.save(section, Math.round(Number(budget) * 100), Number(people) || 1, (lines ?? []).map((l) => ({ product_id: l.product.id, quantity: l.quantity }))),
    onSuccess: () => {
      setMessage("Saved. Open it any month and add it to your cart in one go.");
      void qc.invalidateQueries({ queryKey: [HOME_KEY] });
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Couldn't save the list just now."),
  });
  const addAll = () => {
    for (const l of lines ?? []) if (l.product.available > 0) addProduct(l.product, l.quantity, storeId);
    router.push("/cart");
  };
  const setQty = (i: number, q: number) => setLines((lines ?? []).flatMap((l, j) => (j !== i ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, MAX_PER_LINE) }])));
  const total = (lines ?? []).reduce((sum, l) => sum + l.product.price * l.quantity, 0);
  const budgetPaise = Math.round(Number(budget) * 100);

  return (
    <Screen padded={false} keyboard>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace + 24 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenTitle title="Your monthly list" sub="A month of staples within your budget, ready when you are. You choose what stays." />

        {elsewhere ? (
          <View style={[s.box, s.cream]}>
            <Text style={s.h}>This list is for {SECTION_NAME[section]} delivery</Text>
            <Text style={s.sub}>Switch to {SECTION_NAME[section]} to see today&apos;s prices and order it.</Text>
            <Button title={`Switch to ${SECTION_NAME[section]}`} size="sm" style={{ alignSelf: "flex-start" }} onPress={() => setSection(section)} />
          </View>
        ) : null}

        <View style={[s.box, s.mint]}>
          <Text style={[s.k, s.kMint]}>YOUR BUDGET</Text>
          <Text style={s.sub}>Tell us your monthly budget and how many eat at home. We suggest rice, atta, dal, oil, sugar, salt, tea and detergent from the brands you usually buy (or the best value), plus your other monthly items.</Text>
          <View style={s.row}>
            <View style={{ flex: 1 }}><TextField label="Monthly budget (₹)" keyboardType="number-pad" value={budget} onChangeText={(t) => setBudget(t.replace(/[^\d]/g, ""))} placeholder="4000" /></View>
            <View style={{ width: 110 }}><TextField label="People" keyboardType="number-pad" value={people} onChangeText={(t) => setPeople(t.replace(/[^\d]/g, "").slice(0, 2))} /></View>
          </View>
          <Button title={lines ? "Suggest again" : "Suggest my month"} loading={suggest.isPending} disabled={elsewhere} onPress={() => suggest.mutate()} />
        </View>

        {message ? <Text style={s.message} accessibilityLiveRegion="polite">{message}</Text> : null}

        {lines ? (
          <View style={s.box}>
            <Text style={s.k}>YOUR MONTH</Text>
            {lines.length === 0 ? <Text style={s.sub}>Nothing fits yet. Try a little higher budget.</Text> : lines.map((l, i) => (
              <View key={l.product.id} style={s.line}>
                <View style={s.thumb}><ProductImage uri={l.product.images[0]} size={40} outOfStock={l.product.available <= 0} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={2}>{l.product.name}</Text>
                  <Text style={s.size}>{l.product.unit_label}</Text>
                  {l.reason ? <Text style={s.reason}>{l.reason}</Text> : null}
                  {l.product.available <= 0 ? <Text style={s.out}>Out of stock right now</Text> : null}
                </View>
                <View style={s.stepper}>
                  <Pressable onPress={() => setQty(i, l.quantity - 1)} style={s.stepBtn} accessibilityRole="button" accessibilityLabel={`One less ${l.product.name}`}>
                    <Ionicons name="remove" size={16} color={c.onPrimary} />
                  </Pressable>
                  <Text style={s.qty} accessibilityLiveRegion="polite">{l.quantity}</Text>
                  <Pressable onPress={() => setQty(i, l.quantity + 1)} style={s.stepBtn} accessibilityRole="button" accessibilityLabel={`One more ${l.product.name}`}>
                    <Ionicons name="add" size={16} color={c.onPrimary} />
                  </Pressable>
                </View>
                <Text style={s.price}>{rupees(l.product.price * l.quantity)}</Text>
              </View>
            ))}
            {leftOut.length ? <Text style={s.sub}>Left out: {leftOut.map((x) => `${x.label} (${x.why.toLowerCase()})`).join(", ")}</Text> : null}
            <View style={s.totalRow}>
              <Text style={s.total}>Month&apos;s total</Text>
              <Text style={s.total}>{rupees(total)}{budgetPaise ? <Text style={s.sub}> of {rupees(budgetPaise)}</Text> : null}</Text>
            </View>
            {budgetPaise ? <View style={s.bar}><View style={[s.fill, { width: `${Math.min(100, (total / budgetPaise) * 100)}%` }]} /></View> : null}
            <Button title="Add all to cart" disabled={!lines.length || elsewhere} onPress={addAll} />
            <Button title="Save this list" variant="secondary" disabled={!lines.length || !budget} loading={save.isPending} onPress={() => save.mutate()} />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
