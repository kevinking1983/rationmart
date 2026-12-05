import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { SignInCard } from "@/components/home/Cards";
import { HOME_KEY, useHomeContext, useSavedPlan, useSavings, useTopUp, useUpcomingFestival } from "@/components/home/data";
import { spentThisMonth } from "@/components/foryou/budget";
import { BudgetCard, EntryCard, FestivalCard, MonthlyListCard, PantryCard, SavingsBox } from "@/components/foryou/ForYouCards";
import { Screen } from "@/components/ui";
import { useAiFeature } from "@/lib/api/ai";
import { dishesApi } from "@/lib/api/dishes";
import { ordersApi } from "@/lib/api/orders";
import { openWithLogin } from "@/lib/login";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    head: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4, gap: 2 },
    title: { fontSize: t.fs(24), lineHeight: t.fs(30), fontWeight: "900", color: c.ink },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
  }),
);

/**
 * For you (the mockup's ForYou): the customer's own things, the most useful first. Time to top up,
 * the monthly list and its budget, what they saved, the coming festival, then the ways in: snap or
 * paste a list, Cook tonight, the family cart and ordering for parents. Everything only suggests;
 * nothing reaches the cart until they tap. Cards without data are left out (never empty boxes).
 */
export default function ForYouScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  const qc = useQueryClient();
  const { signedIn, userId, storeId } = useHomeContext();
  const firstName = useAuth((st) => st.profile?.full_name?.trim().split(/\s+/)[0] ?? null);
  const section = useLocation((st) => st.section);
  const bottomSpace = useCartBarSpace({ inTabs: true });
  const voiceOn = useAiFeature("voice_order");

  const topUp = useTopUp();
  const plan = useSavedPlan(section);
  const month = useSavings("month");
  const year = useSavings("year");
  const upcoming = useUpcomingFestival();
  const next = useQuery({ queryKey: [HOME_KEY, "festivals-coming"], queryFn: () => dishesApi.festivalsComing(1), enabled: !upcoming.isLoading && !upcoming.data, staleTime: 30 * 60_000 });
  const orders = useQuery({ queryKey: queryKeys.orders(userId), queryFn: ordersApi.list, enabled: signedIn && (plan.data?.monthly_budget ?? 0) > 0 });
  // "Not now" hides the top-up card until the screen is opened again.
  const [later, setLater] = useState(false);

  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    await Promise.allSettled([qc.invalidateQueries({ queryKey: [HOME_KEY] }), orders.refetch()]);
    setPulling(false);
  };

  const budget = plan.data?.monthly_budget ?? 0;
  return (
    <Screen padded={false}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomSpace + 24 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primaryInk} />}
      >
        <View style={s.head}>
          <Text style={s.title} accessibilityRole="header">{firstName && signedIn ? word("forYou.pickedForYou2", { firstName }) : word("forYou.pickedForYou")}</Text>
          <Text style={s.sub}>{word("forYou.aFewThingsThat")}</Text>
        </View>

        {signedIn ? (
          <>
            {later ? null : <PantryCard items={topUp.data ?? []} onLater={() => setLater(true)} />}
            {plan.isLoading ? null : <MonthlyListCard plan={plan.data ?? null} storeId={storeId} />}
            {easyMode ? null : <BudgetCard budget={budget} spent={spentThisMonth(orders.data ?? [], plan.data?.section ?? section)} />}
            <SavingsBox month={month.data ?? null} year={year.data ?? null} />
          </>
        ) : (
          <SignInCard />
        )}

        {easyMode ? null : <FestivalCard upcoming={upcoming.data ?? null} next={next.data?.[0] ?? null} />}

        <EntryCard
          icon="camera-outline"
          title={word("forYou.snapOrPasteYour")}
          body={word("forYou.aHandwrittenListOr")}
          action={word("common.tryIt")}
          onPress={() => openWithLogin("/list", "Log in to fill your cart from a list.")}
        />
        {voiceOn ? (
          <EntryCard icon="mic-outline" title={word("common.talkToUs2")} body={word("forYou.sayWhatYouNeed")} action={word("forYou.talk")} onPress={() => openWithLogin({ pathname: "/assistant", params: { listen: "1" } }, "Log in to talk to RationMart.")} />
        ) : null}
        <EntryCard icon="restaurant-outline" title={word("common.cookTonight")} body={word("forYou.pickADishWe")} action={word("forYou.open")} onPress={() => router.push("/cook")} />
        <EntryCard icon="people-outline" title={word("common.familyCart")} body={word("common.everyoneAtHomeAdds")} action={word("forYou.open")} onPress={() => openWithLogin("/family", "Log in to share a cart with your family.")} />
        <EntryCard icon="home-outline" title={word("common.orderForYourParents")} body={word("forYou.sendGroceriesToTheir")} action={word("common.chooseAddress")} onPress={() => router.push("/location")} />
        {signedIn ? (
          <>
            <EntryCard icon="repeat-outline" title={word("common.buyAgain")} body={word("forYou.everythingYouOrderedBefore")} action={word("forYou.open")} onPress={() => router.push("/buy-again")} />
            <EntryCard icon="bookmark-outline" title={word("common.whatRationmartRemembers")} body={word("forYou.yourChoicesAndYour")} action={word("forYou.open")} onPress={() => router.push("/account/memory")} />
          </>
        ) : null}
      </ScrollView>
      <CartBar inTabs />
    </Screen>
  );
}
