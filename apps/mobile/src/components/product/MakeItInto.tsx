import Ionicons from "@expo/vector-icons/Ionicons";
import { describeDishesError, planCartLines, type DishUsing, type PlanLine } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Rail, Sheet, Typography } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { tapFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";

import { dishesApi } from "./api";
import { addQuantities } from "./cart";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, overflow: "hidden" },
    photo: { height: t.fs(84), backgroundColor: c.cream, alignItems: "center", justifyContent: "center" },
    body: { padding: 10, gap: 2 },
    name: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    sub: { fontSize: t.fs(11), lineHeight: t.fs(15), color: c.muted },
    line: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: c.primaryInk, alignItems: "center", justifyContent: "center" },
    boxOn: { backgroundColor: c.primary, borderColor: c.primary },
  }),
);

/**
 * "Make it into" (mockup screen 4): dishes from the recipe book that use this product (0124, a
 * fixed rule, not AI). A dish opens its list for the family (Cook tonight's lines: what is probably
 * at home is left unticked), and the customer adds what they tick. Hidden under two dishes.
 */
export function MakeItInto({ productId, storeId }: { productId: string; storeId: string | null }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const dishes = useQuery({ queryKey: ["dishes-with", productId], queryFn: () => dishesApi.withProduct(productId, 8), staleTime: 30 * 60_000, retry: false });
  const [open, setOpen] = useState<DishUsing | null>(null);
  return (
    <>
      <Rail
        items={dishes.data}
        min={2}
        head={{ title: "Make it into", subtitle: "Home dishes that use it" }}
        itemWidth={156}
        keyOf={(d) => d.dish_id}
        renderItem={(d) => (
          <Pressable onPress={() => setOpen(d)} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]} accessibilityRole="button"
            accessibilityLabel={`${d.name}${d.short_line ? `, ${d.short_line}` : ""}`} accessibilityHint="Shows what it needs for your family">
            <View style={s.photo}>
              {d.photo_url ? <Image source={{ uri: d.photo_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name="restaurant-outline" size={28} color={c.goldInk} />}
            </View>
            <View style={s.body}>
              <Text style={s.name} numberOfLines={1}>{d.name}</Text>
              <Text style={s.sub} numberOfLines={2}>{d.short_line ?? (d.minutes ? `About ${d.minutes} minutes` : `Serves ${d.serves}`)}</Text>
            </View>
          </Pressable>
        )}
      />
      {open ? <DishSheet dish={open} storeId={storeId} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** One dish's list for N people, ticked where it is not at home; "Add N · ₹X". */
function DishSheet({ dish, storeId, onClose }: { dish: DishUsing; storeId: string | null; onClose: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [people, setPeople] = useState(dish.serves);
  const plan = useQuery({ queryKey: ["cook-tonight", dish.dish_id, people, storeId], queryFn: () => dishesApi.cookTonight(dish.dish_id, people, storeId), retry: false });
  // The ticks start from the plan (what is not at home) and are the customer's once they change one.
  const [edits, setEdits] = useState<{ people: number; set: Set<string> } | null>(null);
  const lines = plan.data?.lines ?? [];
  const ticked = edits && edits.people === plan.data?.people ? edits.set : new Set(lines.filter((l) => l.suggested && l.product).map((l) => l.label));
  const chosen = planCartLines(lines, ticked);
  const total = lines.filter((l) => ticked.has(l.label) && l.line_total).reduce((n, l) => n + (l.line_total ?? 0), 0);
  const add = useMutation({
    mutationFn: async () => {
      if (!storeId) throw new Error("Choose your delivery location first.");
      const products = await catalogApi.byIds(storeId, chosen.map((l) => l.product_id));
      const byId = new Map(products.map((p) => [p.id, p]));
      addQuantities(chosen.flatMap((l) => (byId.get(l.product_id) ? [{ product: byId.get(l.product_id)!, quantity: l.quantity }] : [])), storeId);
    },
    onSuccess: () => { tapFeedback(); onClose(); },
  });
  const toggle = (l: PlanLine) => {
    const next = new Set(ticked);
    if (next.has(l.label)) next.delete(l.label);
    else next.add(l.label);
    setEdits({ people: plan.data?.people ?? people, set: next });
  };
  return (
    <Sheet visible onClose={onClose} title={dish.name} subtitle={dish.short_line ?? undefined}
      footer={
        <View style={{ gap: 6 }}>
          {add.error ? <Typography variant="caption" tone="danger">{describeDishesError((add.error as Error).message) ?? (add.error as Error).message}</Typography> : null}
          <Button title={chosen.length ? `Add ${chosen.length} · ${formatInr(total)}` : "Nothing ticked"} fullWidth disabled={!chosen.length || !storeId} loading={add.isPending} onPress={() => add.mutate()} />
        </View>
      }>
      <View style={[s.line, { justifyContent: "space-between" }]}>
        <Typography variant="label" weight="semibold">For {people} {people === 1 ? "person" : "people"}</Typography>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="−" size="sm" variant="secondary" disabled={people <= 1} onPress={() => setPeople(people - 1)} accessibilityLabel="Fewer people" />
          <Button title="+" size="sm" variant="secondary" disabled={people >= 20} onPress={() => setPeople(people + 1)} accessibilityLabel="More people" />
        </View>
      </View>
      {plan.isLoading ? <Typography tone="muted" style={{ paddingVertical: 12 }}>Getting the list ready…</Typography> : null}
      {plan.isError ? <Typography tone="muted" style={{ paddingVertical: 12 }}>This list could not load. Try again in a moment.</Typography> : null}
      {lines.map((l) => {
        const can = !!l.product;
        const on = ticked.has(l.label);
        return (
          <Pressable key={l.label} onPress={() => can && toggle(l)} disabled={!can} style={s.line} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !can }}
            accessibilityLabel={`${l.label}, ${l.amount}${l.have ? ", probably in your kitchen" : ""}${can ? "" : ", not in stock here"}`}>
            <View style={[s.box, on && s.boxOn, !can && { opacity: 0.4 }]}>{on ? <Ionicons name="checkmark" size={15} color={c.onPrimary} /> : null}</View>
            <View style={{ flex: 1 }}>
              <Typography variant="label" weight="semibold">{l.label} <Typography variant="caption" tone="muted">{l.amount}</Typography></Typography>
              <Typography variant="caption" tone="muted" numberOfLines={1}>
                {l.have ? "Probably in your kitchen" : l.basic ? "A kitchen basic" : l.optional ? "To finish" : l.product ? `${l.quantity} × ${l.product.name} · ${l.product.unit_label}` : "Not in stock here"}
              </Typography>
            </View>
            {l.line_total ? <Typography variant="label" weight="heavy">{formatInr(l.line_total)}</Typography> : null}
          </Pressable>
        );
      })}
    </Sheet>
  );
}
