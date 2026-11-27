import { MEAL_LABEL, MEALS, planCartLines, type DishCard, type Meal } from "@ration/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { PeopleStepper, PlanList, ScreenTitle, tickedTotal, useCookStyles, useTicks } from "@/components/cook/parts";
import { addLines, useAdder } from "@/components/home/addToCart";
import { HOME_KEY, useDishesClose } from "@/components/home/data";
import { joinNames, mealNow, rupees } from "@/components/home/words";
import { Button, Chip, Screen } from "@/components/ui";
import { dishesApi } from "@/lib/api/dishes";
import { useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";

/** "Veg · about 40 minutes". */
const dishLine = (d: Pick<DishCard, "is_veg" | "minutes" | "short_line">) =>
  [d.is_veg ? "Veg" : "Non-veg", d.minutes ? `about ${d.minutes} minutes` : null, d.short_line].filter(Boolean).join(" · ");

/**
 * Cook tonight (the mockup's Cook): pick a meal and a dish, say how many are eating, and get the
 * list minus what is probably already in the kitchen (cook_tonight, 0119: the team's recipe book
 * and the customer's own recent buying; a fixed rule, not AI). Every line has a tick the customer
 * controls; only ticked lines are added. "Plan the whole week" opens a week of meals.
 */
export default function CookScreen() {
  const s = useCookStyles();
  const { colors: c, easyMode } = useTheme();
  const params = useLocalSearchParams<{ dish?: string }>();
  const store = useLocation((st) => st.store?.id ?? null);
  const bottomSpace = useCartBarSpace();
  // Null: the meal for this time of day, or the meal of a dish opened from Home or a festival.
  const [mealChoice, setMeal] = useState<Meal | null>(null);
  const [dishId, setDishId] = useState<string | null>(params.dish ?? null);
  const [people, setPeople] = useState<number | null>(null);
  const adder = useAdder();

  const all = useQuery({ queryKey: [HOME_KEY, "dishes-list"], queryFn: () => dishesApi.list(null), staleTime: 30 * 60_000 });
  const close = useDishesClose();
  const opened = params.dish ? (all.data ?? []).find((x) => x.dish_id === params.dish) : undefined;
  const now = mealNow();
  const meals = useMemo(() => MEALS.filter((m) => (all.data ?? []).some((d) => d.meals.includes(m))), [all.data]);
  const wanted: Meal = mealChoice ?? (opened && !opened.meals.includes(now) ? (opened.meals[0] ?? now) : now);
  // A meal with no dishes in the book yet falls back to one that has some.
  const meal: Meal = meals.includes(wanted) || !meals.length ? wanted : meals[0]!;
  const forMeal = useMemo(() => (all.data ?? []).filter((d) => d.meals.includes(meal)), [all.data, meal]);
  const dish = forMeal.find((d) => d.dish_id === dishId) ?? forMeal[0] ?? null;
  const count = people ?? dish?.serves ?? 4;

  const plan = useQuery({
    queryKey: [HOME_KEY, "cook", dish?.dish_id ?? "", count, store ?? "none"],
    queryFn: () => dishesApi.cookTonight(dish!.dish_id, count, store),
    enabled: !!dish,
    placeholderData: keepPreviousData,
  });
  const lines = plan.data?.lines ?? [];
  const { ticked, toggle } = useTicks(plan.data && !plan.isPlaceholderData ? `${dish?.dish_id}:${count}:${store}` : null, lines);

  const pick = (d: DishCard) => {
    setDishId(d.dish_id);
    setPeople(null);
  };
  const { count: chosen, total } = tickedTotal(lines, ticked);
  const closeNames = (close.data ?? []).map((d) => d.name);

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace + 24 }} showsVerticalScrollIndicator={false}>
        <ScreenTitle title="Cook tonight" sub="Pick a dish. We list what you need, minus what you already have." />
        {closeNames.length ? (
          <View style={[s.hint, { marginHorizontal: 16 }]}>
            <Text style={s.hintText}>
              <Text style={s.bold}>From your kitchen: </Text>with what you usually buy, {joinNames(closeNames)} {closeNames.length === 1 ? "is" : "are"} only a couple of items away.
            </Text>
          </View>
        ) : null}

        {all.isLoading ? <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel="Loading" /> : null}
        {all.isError ? (
          <View style={s.box}>
            <Text style={s.hintText}>Couldn&apos;t load the dishes just now.</Text>
            <Button title="Try again" size="sm" variant="secondary" style={{ marginTop: 10, alignSelf: "flex-start" }} onPress={() => void all.refetch()} />
          </View>
        ) : null}

        {meals.length > 1 ? (
          <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel="Meal">
            {meals.map((m) => (
              <Chip key={m} label={MEAL_LABEL[m]} selected={m === meal} onPress={() => { setMeal(m); setDishId(null); setPeople(null); }} />
            ))}
          </View>
        ) : null}
        {forMeal.length ? (
          <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel="Dish">
            {forMeal.map((d) => (
              <Chip key={d.dish_id} label={d.name} selected={d.dish_id === dish?.dish_id} onPress={() => pick(d)} />
            ))}
          </View>
        ) : null}

        {dish ? (
          <View style={s.box}>
            <View style={s.boxHead}>
              <View style={{ flex: 1 }}>
                <Text style={s.dishName}>{dish.name} for {count}</Text>
                <Text style={s.sub}>{dishLine(dish)}</Text>
              </View>
              <PeopleStepper value={count} onChange={setPeople} />
            </View>
            {plan.isLoading ? <ActivityIndicator color={c.primaryInk} style={{ marginVertical: 24 }} accessibilityLabel="Loading the list" /> : null}
            {plan.isError ? <Text style={s.muted}>Couldn&apos;t make the list just now. Pull down or pick the dish again.</Text> : null}
            <PlanList lines={lines} ticked={ticked} onToggle={toggle} />
            {plan.data && !store ? <Text style={s.muted}>Set your delivery location to see what&apos;s in stock near you and add it to your cart.</Text> : null}
            {plan.data?.unavailable.length ? <Text style={s.muted}>Not in stock here right now: {joinNames(plan.data.unavailable, 4)}.</Text> : null}
            {store ? (
              <Button
                title={chosen ? `Add ${chosen} ${chosen === 1 ? "item" : "items"} · ${rupees(total)}` : "Tick what you need"}
                disabled={!chosen}
                loading={adder.busy}
                style={{ marginTop: 12 }}
                onPress={() => void adder.run(() => addLines(planCartLines(lines, ticked)))}
              />
            ) : (
              <Button title="Set delivery location" style={{ marginTop: 12 }} onPress={() => router.push("/location")} />
            )}
            {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
            {easyMode ? null : (
              <Pressable onPress={() => router.push({ pathname: "/meal-plan", params: { people: String(count) } })} accessibilityRole="button">
                <Text style={s.link}>Plan the whole week instead ›</Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </ScrollView>
      <CartBar />
    </Screen>
  );
}
