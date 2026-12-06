import { planCartLines } from "@ration/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View, type ScrollViewInstance } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { PeopleStepper, PlanList, ScreenTitle, tickedTotal, useCookStyles, useTicks } from "@/components/cook/parts";
import { addLines, useAdder } from "@/components/home/addToCart";
import { HOME_KEY } from "@/components/home/data";
import { joinNames, rupees, shortDate } from "@/components/home/words";
import { Button, Chip, Screen } from "@/components/ui";
import { dishesApi } from "@/lib/api/dishes";
import { useSections } from "@/lib/api/sections";
import { useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * The festival planner (festival_plan, 0119): the coming festivals, the list for one of them for
 * N people (the team's festival lists, minus what was bought recently), what the customer bought
 * for it last time, and its recipes. A fixed rule, not AI; only ticked lines go to the cart.
 * Never a countdown: the festival's day is shown as a date.
 */
export default function FestivalScreen() {
  const s = useCookStyles();
  const { colors: c } = useTheme();
  const params = useLocalSearchParams<{ id?: string; show?: string }>();
  const store = useLocation((st) => st.store?.id ?? null);
  const section = useLocation((st) => st.section);
  const setSection = useLocation((st) => st.setSection);
  const twoDayOpen = !!useSections().data?.find((x) => x.channel === "two_day" && x.is_enabled);
  const bottomSpace = useCartBarSpace();
  const [id, setId] = useState<string | null>(params.id ?? null);
  const [people, setPeople] = useState(4);
  const adder = useAdder();
  const again = useAdder();
  const scroll = useRef<ScrollViewInstance>(null);
  const [recipesY, setRecipesY] = useState<number | null>(null);

  const coming = useQuery({ queryKey: [HOME_KEY, "festivals-coming", 6], queryFn: () => dishesApi.festivalsComing(6), staleTime: 30 * 60_000 });
  const chosen = id ?? coming.data?.[0]?.festival_id ?? null;
  const plan = useQuery({
    queryKey: [HOME_KEY, "festival-plan", chosen ?? "", people, store ?? "none"],
    queryFn: () => dishesApi.festivalPlan(chosen!, people, store),
    enabled: !!chosen,
    placeholderData: keepPreviousData,
  });
  // Opened with "Festival recipes": go straight to them once they are on screen.
  useEffect(() => {
    if (params.show === "recipes" && recipesY != null) scroll.current?.scrollTo({ y: recipesY, animated: true });
  }, [params.show, recipesY]);

  const f = plan.data;
  const fresh = !!f && !plan.isPlaceholderData;
  const lines = f?.lines ?? [];
  const { ticked, toggle } = useTicks(fresh ? `${chosen}:${people}:${store}` : null, lines);
  const { count, total } = tickedTotal(lines, ticked);
  const lastAvailable = (f?.last_time?.items ?? []).filter((i) => i.available);

  return (
    <Screen padded={false}>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: bottomSpace + 24 }} showsVerticalScrollIndicator={false}>
        <ScreenTitle title={word("common.festivalPlanner")} sub={word("festival.theFestivalsComingUp")} />

        {coming.isLoading ? <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} /> : null}
        {coming.data && !coming.data.length ? (
          <View style={s.box}><Text style={s.hintText}>{word("festival.noFestivalsArePlanned")}</Text></View>
        ) : null}
        {(coming.data?.length ?? 0) > 1 ? (
          <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel={word("festival.festival")}>
            {coming.data!.map((x) => (
              <Chip key={x.festival_id} label={`${x.name} · ${shortDate(x.day)}`} selected={x.festival_id === chosen} onPress={() => setId(x.festival_id)} />
            ))}
          </View>
        ) : null}

        {f ? (
          <View style={s.box}>
            <View style={s.boxHead}>
              <View style={{ flex: 1 }}>
                <Text style={s.dishName}>{f.name}</Text>
                <Text style={s.sub}>{[f.day ? `On ${shortDate(f.day)}` : null, f.short_line].filter(Boolean).join(" · ")}</Text>
              </View>
              <PeopleStepper value={people} onChange={setPeople} />
            </View>
            <PlanList lines={lines} ticked={ticked} onToggle={toggle} />
            {f.unavailable.length ? <Text style={s.muted}>{word("common.notInStockHere")}{joinNames(f.unavailable, 4)}.</Text> : null}
            {store ? (
              <Button
                title={count ? word("festival.add", { count, value: count === 1 ? word("common.item3") : word("common.items2"), total: rupees(total) }) : word("common.tickWhatYouNeed")}
                disabled={!count}
                loading={adder.busy}
                style={{ marginTop: 12 }}
                onPress={() => void adder.run(() => addLines(planCartLines(lines, ticked), { from: "list", list: "festival" }))}
              />
            ) : (
              <>
                <Text style={s.muted}>{word("common.setYourDeliveryLocationToSee")}</Text>
                <Button title={word("common.setDeliveryLocation")} style={{ marginTop: 12 }} onPress={() => router.push("/location")} />
              </>
            )}
            {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
          </View>
        ) : chosen && plan.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loadingTheList")} />
        ) : null}

        {f && section === "ten_min" && twoDayOpen ? (
          <View style={[s.box, { backgroundColor: c.cream, borderColor: c.cream }]}>
            <Text style={[s.hintText, s.bold]}>{word("festival.buyingInBulkFor")}</Text>
            <Text style={s.sub}>{word("festival.bulkItemsComeEasy")}</Text>
            <Button title={word("common.shop2Day")} size="sm" variant="secondary" style={{ marginTop: 10, alignSelf: "flex-start" }} onPress={() => setSection("two_day")} />
          </View>
        ) : null}

        {f?.last_time && f.last_time.items.length ? (
          <View style={s.box}>
            <Text style={s.section}>{word("festival.whatYouBoughtLast")}</Text>
            <Text style={s.sub}>{word("festival.yourOwnOrderAround")}{shortDate(f.last_time.day)}.</Text>
            {f.last_time.items.map((i) => (
              <View key={i.product_id} style={s.line}>
                <View style={{ flex: 1 }}>
                  <Text style={s.lineText}><Text style={s.bold}>{i.quantity} × </Text>{i.name}</Text>
                  <Text style={s.lineSub}>{i.unit_label}{i.available ? (i.price != null ? word("festival.today", { price: rupees(i.price) }) : "") : word("festival.notInStockHere")}</Text>
                </View>
              </View>
            ))}
            {store && lastAvailable.length ? (
              <Button
                title={word("festival.addTheseAgain")}
                variant="secondary"
                size="sm"
                loading={again.busy}
                style={{ marginTop: 12, alignSelf: "flex-start" }}
                onPress={() => void again.run(() => addLines(lastAvailable.map((i) => ({ product_id: i.product_id, quantity: i.quantity })), { from: "list", list: "festival" }))}
              />
            ) : null}
            {again.note ? <Text style={s.note} accessibilityLiveRegion="polite">{again.note}</Text> : null}
          </View>
        ) : null}

        {f?.dishes.length ? (
          <View style={s.box} onLayout={(e) => setRecipesY(e.nativeEvent.layout.y)}>
            <Text style={s.section}>{word("common.festivalRecipes")}</Text>
            <Text style={s.sub}>{word("festival.openOneForIts")}</Text>
            <View style={[s.chips, { paddingHorizontal: 0 }]}>
              {f.dishes.map((d) => (
                <Chip key={d.dish_id} label={d.name} onPress={() => router.push({ pathname: "/cook", params: { dish: d.dish_id } })} />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
      <CartBar />
    </Screen>
  );
}
