import type { PlanItem, Product } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";

type Line = { product: Product; quantity: number; reason: string | null };

/**
 * The monthly ration plan: a budget and household size give a month's staples from the brands the
 * customer usually buys (or the best value), within the budget. Fixed rules, not AI; the customer
 * edits it, saves it and adds it to the cart in one go each month.
 */
export default function PlanScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const section = useLocation((s) => s.section);
  const store = useLocation((s) => s.store);
  const storeId = store?.id ?? "";
  const add = useCart((s) => s.add);
  const saved = useQuery({ queryKey: ["ration-plan", section], queryFn: () => uspApi.plan.get(section) });
  const savedLines = useQuery({
    queryKey: ["ration-plan-lines", section, saved.data?.updated_at ?? "", storeId],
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
      const s = await uspApi.plan.suggest(storeId, paise, Number(people) || 1);
      const products = await catalogApi.byIds(storeId, s.items.map((i) => i.product_id));
      return { s, products };
    },
    onSuccess: ({ s, products }) => {
      setLines(s.items.flatMap((i: PlanItem) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: i.reason }] : [];
      }));
      setLeftOut(s.left_out);
      setMessage(null);
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Could not suggest a plan."),
  });
  const save = useMutation({
    mutationFn: () => uspApi.plan.save(section, Math.round(Number(budget) * 100), Number(people) || 1, (lines ?? []).map((l) => ({ product_id: l.product.id, quantity: l.quantity }))),
    onSuccess: () => { setMessage("Plan saved. Open it any month and add it to your cart."); void qc.invalidateQueries({ queryKey: ["ration-plan", section] }); },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Could not save the plan."),
  });
  const addAll = () => {
    for (const l of lines ?? []) {
      if (l.product.available <= 0) continue;
      for (let i = 0; i < Math.min(l.quantity, MAX_PER_LINE, l.product.available); i++) add(l.product, storeId);
    }
    router.push("/cart");
  };
  const setQty = (i: number, q: number) => setLines((lines ?? []).flatMap((l, j) => (j !== i ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, MAX_PER_LINE) }])));
  const total = (lines ?? []).reduce((sum, l) => sum + l.product.price * l.quantity, 0);

  return (
    <>
      <Stack.Screen options={{ title: "Monthly ration plan" }} />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 40 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <Typography tone="muted">
          Tell us your monthly budget and how many people eat at home. We suggest a month of staples (rice, atta, dal, oil, sugar, salt, tea, detergent) from the brands you usually buy, or the best value, plus your other monthly items, within your budget. You choose what stays.
        </Typography>
        <View style={styles.row}>
          <View style={{ flex: 1 }}><TextField label="Monthly budget (₹)" keyboardType="number-pad" value={budget} onChangeText={(t) => setBudget(t.replace(/[^\d]/g, ""))} placeholder="4000" /></View>
          <View style={{ width: 110 }}><TextField label="People" keyboardType="number-pad" value={people} onChangeText={(t) => setPeople(t.replace(/[^\d]/g, "").slice(0, 2))} /></View>
        </View>
        <Button title={lines ? "Suggest again" : "Suggest my month"} loading={suggest.isPending} onPress={() => suggest.mutate()} />
        {message ? <Typography tone="success" accessibilityLiveRegion="polite">{message}</Typography> : null}
        {lines ? (
          <View style={styles.card}>
            {lines.length === 0 ? <Typography tone="muted">Nothing fits yet. Try a higher budget.</Typography> : lines.map((l, i) => (
              <View key={l.product.id} style={styles.line}>
                <View style={{ flex: 1 }}>
                  <Typography variant="label">{l.product.name} <Typography variant="caption" tone="muted">· {l.product.unit_label}</Typography></Typography>
                  {l.reason ? <Typography variant="caption" tone="muted">{l.reason}</Typography> : null}
                  {l.product.available <= 0 ? <Typography variant="caption" tone="danger">Out of stock right now</Typography> : null}
                </View>
                <Button title="−" size="sm" variant="secondary" accessibilityLabel={`One less ${l.product.name}`} onPress={() => setQty(i, l.quantity - 1)} />
                <Typography accessibilityLiveRegion="polite">{l.quantity}</Typography>
                <Button title="+" size="sm" variant="secondary" accessibilityLabel={`One more ${l.product.name}`} onPress={() => setQty(i, l.quantity + 1)} />
                <Typography variant="label" weight="semibold" style={{ minWidth: 64, textAlign: "right" }}>{formatInr(l.product.price * l.quantity)}</Typography>
              </View>
            ))}
            {leftOut.length ? <Typography variant="caption" tone="muted">Left out: {leftOut.map((x) => `${x.label} (${x.why.toLowerCase()})`).join(", ")}</Typography> : null}
            <View style={styles.line}>
              <Typography weight="semibold" style={{ flex: 1 }}>Month&apos;s total</Typography>
              <Typography weight="semibold">{formatInr(total)}{budget ? ` of ${formatInr(Number(budget) * 100)}` : ""}</Typography>
            </View>
            <Button title="Add all to cart" disabled={!lines.length} onPress={addAll} />
            <Button title="Save this plan" variant="secondary" disabled={!lines.length || !budget} loading={save.isPending} onPress={() => save.mutate()} />
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
});
