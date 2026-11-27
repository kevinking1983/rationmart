import Ionicons from "@expo/vector-icons/Ionicons";
import { MEAL_LABEL, MEALS, type DishCard, type Meal, type MealPlan } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { PeopleStepper, ScreenTitle, useCookStyles } from "@/components/cook/parts";
import { addLines, useAdder } from "@/components/home/addToCart";
import { HOME_KEY } from "@/components/home/data";
import { joinNames, rupees } from "@/components/home/words";
import { Button, Chip, Screen } from "@/components/ui";
import { dishesApi } from "@/lib/api/dishes";
import { selectionFeedback } from "@/lib/haptics";
import { useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";

/** The most meals in one list (plan_meals takes up to 21: three a day for a week). */
const MAX_MEALS = 21;

/**
 * A week of meals (Cook tonight's "Plan the whole week"): choose dishes and how often, then one
 * list for all of them (plan_meals, 0119), each product once for every dish that needs it, minus
 * what is probably at home. The customer ticks what to add; nothing goes to the cart by itself.
 */
export default function MealPlanScreen() {
  const s = useCookStyles();
  const { colors: c } = useTheme();
  const params = useLocalSearchParams<{ people?: string }>();
  const store = useLocation((st) => st.store?.id ?? null);
  const bottomSpace = useCartBarSpace();
  const [people, setPeople] = useState(Math.min(12, Math.max(1, Number(params.people) || 4)));
  const [meal, setMeal] = useState<Meal>("dinner");
  const [times, setTimes] = useState<Record<string, number>>({});
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const adder = useAdder();

  const all = useQuery({ queryKey: [HOME_KEY, "dishes-list"], queryFn: () => dishesApi.list(null), staleTime: 30 * 60_000 });
  const meals = useMemo(() => MEALS.filter((m) => (all.data ?? []).some((d) => d.meals.includes(m))), [all.data]);
  const forMeal = (all.data ?? []).filter((d) => d.meals.includes(meal));
  const chosen = Object.values(times).reduce((a, b) => a + b, 0);

  const make = useMutation({
    mutationFn: () => dishesApi.planMeals(Object.entries(times).flatMap(([id, n]) => Array<string>(n).fill(id)), people, store),
    onSuccess: (p: MealPlan) => setTicked(new Set(p.lines.filter((l) => l.suggested).map((l) => l.product_id))),
  });
  const plan = make.data;

  const change = (d: DishCard, by: number) => {
    const now = times[d.dish_id] ?? 0;
    const n = Math.max(0, Math.min(7, now + by));
    if (n === now || (by > 0 && chosen >= MAX_MEALS)) return;
    selectionFeedback();
    setTimes((t) => ({ ...t, [d.dish_id]: n }));
    make.reset();
  };
  const toggle = (id: string) =>
    setTicked((t) => {
      const n = new Set(t);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pickedLines = (plan?.lines ?? []).filter((l) => ticked.has(l.product_id));
  const total = pickedLines.reduce((sum, l) => sum + l.line_total, 0);

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace + 24 }} showsVerticalScrollIndicator={false}>
        <ScreenTitle title="A week of meals" sub="Pick your dishes for the week. We make one list, minus what you already have." />
        <View style={[s.box, s.boxHead]}>
          <Text style={[s.dishName, { flex: 1 }]}>Cooking for</Text>
          <PeopleStepper value={people} onChange={(n) => { setPeople(n); make.reset(); }} />
        </View>

        {all.isLoading ? <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel="Loading" /> : null}
        {meals.length > 1 ? (
          <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel="Meal">
            {meals.map((m) => (
              <Chip key={m} label={MEAL_LABEL[m]} selected={m === meal} onPress={() => setMeal(m)} />
            ))}
          </View>
        ) : null}

        {forMeal.length ? (
          <View style={s.box}>
            {forMeal.map((d, i) => {
              const n = times[d.dish_id] ?? 0;
              return (
                <View key={d.dish_id} style={[s.line, i === 0 && { borderTopWidth: 0, marginTop: 0 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.lineText, s.bold]}>{d.name}</Text>
                    <Text style={s.lineSub}>{[d.is_veg ? "Veg" : "Non-veg", d.minutes ? `about ${d.minutes} minutes` : null].filter(Boolean).join(" · ")}</Text>
                  </View>
                  <View style={s.stepper} accessibilityLabel={`${d.name}, ${n} ${n === 1 ? "time" : "times"} this week`}>
                    <Pressable onPress={() => change(d, -1)} disabled={n === 0} style={s.stepBtn} accessibilityRole="button" accessibilityLabel={`One less ${d.name}`}>
                      <Ionicons name="remove" size={18} color={n === 0 ? c.muted : c.ink} />
                    </Pressable>
                    <Text style={[s.stepText, { minWidth: 28 }]}>{n}</Text>
                    <Pressable onPress={() => change(d, 1)} style={s.stepBtn} accessibilityRole="button" accessibilityLabel={`One more ${d.name}`}>
                      <Ionicons name="add" size={18} color={c.ink} />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        <View style={{ paddingHorizontal: 16, marginTop: 14 }}>
          <Button
            title={chosen ? `Make my list · ${chosen} ${chosen === 1 ? "meal" : "meals"}` : "Pick a few dishes"}
            disabled={!chosen}
            loading={make.isPending}
            onPress={() => make.mutate()}
          />
          {chosen >= MAX_MEALS ? <Text style={s.muted}>That&apos;s a full week: three meals a day.</Text> : null}
          {make.isError ? <Text style={s.muted}>Couldn&apos;t make the list just now. Please try again.</Text> : null}
        </View>

        {plan ? (
          <View style={s.box}>
            <Text style={s.section}>Your list for the week</Text>
            <Text style={s.sub}>{plan.dishes.map((d) => (d.times > 1 ? `${d.name} × ${d.times}` : d.name)).join(", ")} · for {plan.people}</Text>
            {plan.lines.map((l) => {
              const on = ticked.has(l.product_id);
              return (
                <Pressable key={l.product_id} onPress={() => toggle(l.product_id)} style={s.line} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  accessibilityLabel={`${l.name}${l.quantity > 1 ? `, ${l.quantity} packs` : ""}, ${rupees(l.line_total)}, for ${l.dishes.join(", ")}`}>
                  <View style={[s.box18, on && s.boxOn]}>{on ? <Ionicons name="checkmark" size={14} color={c.onPrimary} /> : null}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.lineText}><Text style={s.bold}>{l.quantity > 1 ? `${l.quantity} × ` : ""}</Text>{l.name}</Text>
                    <Text style={s.lineSub} numberOfLines={2}>For {joinNames(l.dishes, 3)}</Text>
                    {!l.suggested ? <Text style={s.lineHave}>Probably already in your kitchen</Text> : l.enough === false ? <Text style={s.lineSub}>Only a little in stock here</Text> : null}
                  </View>
                  <Text style={s.linePrice}>{rupees(l.line_total)}</Text>
                </Pressable>
              );
            })}
            {plan.unavailable.length ? <Text style={s.muted}>Not in stock here right now: {joinNames(plan.unavailable, 5)}.</Text> : null}
            {store ? (
              <Button
                title={pickedLines.length ? `Add ${pickedLines.length} ${pickedLines.length === 1 ? "item" : "items"} · ${rupees(total)}` : "Tick what you need"}
                disabled={!pickedLines.length}
                loading={adder.busy}
                style={{ marginTop: 12 }}
                onPress={() => void adder.run(() => addLines(pickedLines.map((l) => ({ product_id: l.product_id, quantity: l.quantity }))))}
              />
            ) : (
              <>
                <Text style={s.muted}>Set your delivery location to see what&apos;s in stock near you and add it to your cart.</Text>
                <Button title="Set delivery location" style={{ marginTop: 12 }} onPress={() => router.push("/location")} />
              </>
            )}
            {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
          </View>
        ) : null}
      </ScrollView>
      <CartBar />
    </Screen>
  );
}
