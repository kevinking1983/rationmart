import Ionicons from "@expo/vector-icons/Ionicons";
import { answersProblem, FIRST_LIST_WORDS as W, FOOD_CHOICES, GRAIN_CHOICES, type FirstListAnswers } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";

import { useCartBarSpace } from "@/components/cart/CartBar";
import { ScreenTitle } from "@/components/cook/parts";
import { HOME_KEY } from "@/components/home/data";
import { ChoiceCards, PeopleChoice, useFirstListStyles } from "@/components/plan/FirstListParts";
import { Button, Screen, TextField } from "@/components/ui";
import { uspApi } from "@/lib/api/usp";
import { askLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useFirstList } from "@/stores/firstList";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    lead: { marginHorizontal: 16, marginTop: 2, fontSize: t.fs(13), lineHeight: t.fs(18), color: c.muted },
    box: { marginHorizontal: 16, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, padding: 14, gap: 10 },
    twoDay: { marginHorizontal: 16, marginTop: 14, backgroundColor: c.mint, borderRadius: t.radius.tile, padding: 14, flexDirection: "row", gap: 10, alignItems: "center" },
    twoDayTitle: { fontSize: t.fs(13), fontWeight: "800", color: c.primaryInk },
    twoDaySub: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.ink },
    message: { fontSize: t.fs(13), lineHeight: t.fs(18), fontWeight: "700", color: c.dangerInk, marginHorizontal: 16, marginTop: 12 },
    make: { marginHorizontal: 16, marginTop: 16 },
    center: { paddingVertical: 60, alignItems: "center" },
  }),
);

/**
 * firstlist build (0149): a first monthly list in one minute, the questions (FirstList-App, FirstList-AppDark).
 * The Home card's "Start a list" opens it, and Account > Your monthly list while no list is saved. No login is
 * needed to answer; Make my list asks for one, and the answers wait in memory. With a saved list this screen goes
 * straight to the list, as Account > Your monthly list always did. Nothing is added to the cart here.
 */
export default function FirstListScreen() {
  const s = useStyles();
  const f = useFirstListStyles();
  const { colors: c } = useTheme();
  const signedIn = useAuth((st) => st.status === "signed_in");
  const kept = useFirstList((st) => st.answers);
  const make = useFirstList((st) => st.make);
  const setKept = useFirstList((st) => st.setAnswers);
  const [answers, setAnswersState] = useState<FirstListAnswers>(kept);
  const [message, setMessage] = useState<string | null>(null);
  const bottomSpace = useCartBarSpace();
  const plans = useQuery({ queryKey: [HOME_KEY, "plans"], queryFn: () => uspApi.plan.list(), enabled: signedIn });
  const hasList = signedIn && (plans.data?.length ?? 0) > 0;

  useEffect(() => {
    if (hasList) router.replace("/account/plan");
  }, [hasList]);

  const setAnswers = (a: FirstListAnswers) => {
    setAnswersState(a);
    setKept(a);
    setMessage(null);
  };

  const makeList = () => {
    const problem = answersProblem(answers);
    if (problem) return setMessage(problem);
    // leftovers build: a visitor's answers are also kept on the phone through the login (stores/firstList.ts).
    make(answers, !signedIn);
    if (signedIn) router.replace("/account/plan");
    else askLogin({ next: "/account/plan", reason: W.loginReason });
  };

  if (hasList || (signedIn && plans.isLoading)) {
    return (
      <Screen>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={s.center}><ActivityIndicator color={c.primaryInk} /></View>
      </Screen>
    );
  }

  return (
    <Screen padded={false} keyboard>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace + 24 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenTitle title={W.title} sub={W.questionsLead} />
        <Text style={s.lead}>{W.questionsSub}</Text>

        <View style={s.box}>
          <Text style={f.q}>{W.people}</Text>
          <PeopleChoice value={answers.people} onChange={(people) => setAnswers({ ...answers, people })} />
        </View>

        <View style={s.box}>
          <Text style={f.q}>{W.grain}</Text>
          <ChoiceCards label={W.grain} choices={GRAIN_CHOICES} value={answers.grain} onChange={(grain) => setAnswers({ ...answers, grain })} />
        </View>

        <View style={s.box}>
          <Text style={f.q}>{W.food}</Text>
          <ChoiceCards label={W.food} choices={FOOD_CHOICES} value={answers.food} onChange={(food) => setAnswers({ ...answers, food })} />
        </View>

        <View style={s.box}>
          <View style={f.qRow}>
            <Text style={f.q}>{W.budget}</Text>
            <Text style={f.optional}>{W.budgetOptional}</Text>
          </View>
          <Text style={f.hint}>{W.budgetHint}</Text>
          <TextField label={W.budgetLabel} keyboardType="number-pad" value={answers.budget} placeholder="4500"
            onChangeText={(t) => setAnswers({ ...answers, budget: t.replace(/[^\d]/g, "").slice(0, 7) })} />
        </View>

        <View style={s.twoDay}>
          <Ionicons name="calendar-outline" size={22} color={c.primaryInk} />
          <View style={{ flex: 1 }}>
            <Text style={s.twoDayTitle}>{W.twoDayTitle}</Text>
            <Text style={s.twoDaySub}>{W.twoDaySub}</Text>
          </View>
        </View>

        {message ? <Text style={s.message} accessibilityLiveRegion="polite">{message}</Text> : null}
        <View style={s.make}><Button title={W.make} onPress={makeList} /></View>
      </ScrollView>
    </Screen>
  );
}
