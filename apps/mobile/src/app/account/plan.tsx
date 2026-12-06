import Ionicons from "@expo/vector-icons/Ionicons";
import {
  addAllLabel, addAllSwitches, addedFromListNote, answersFromSaved, budgetPaise, budgetProblem, FIRST_LIST_WORDS as W, FOOD_CHOICES, GRAIN_CHOICES,
  planSection, showQuestions, type FirstListAnswers, type PlanItem, type Product, type Section,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { ScreenTitle } from "@/components/cook/parts";
import { addProduct } from "@/components/home/addToCart";
import { HOME_KEY } from "@/components/home/data";
import { rupees } from "@/components/home/words";
import { Button, Chip, Screen, TextField } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { makeStyles, useTheme } from "@/lib/theme";
import { useCartBarSpace } from "@/components/cart/CartBar";
import { MAX_PER_LINE } from "@/stores/cart";
import { useFirstList, useListAddedNote } from "@/stores/firstList";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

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
    // firstlist build (0149): the answers' chip rows.
    chipsLabel: { fontSize: t.fs(12), fontWeight: "700", color: c.ink },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    center: { paddingVertical: 60, alignItems: "center" },
  }),
);

/**
 * Your monthly list (the ration plan, in the For you look): the answers (people, rice or wheat, food at home, a
 * budget, optional) give a month of staples from the per-person table in Console > Words, plan and freshness.
 * Fixed rules, not AI; the customer edits it, saves it and adds it to the cart in one go.
 * Opened with ?section= for the section the list was saved in. firstlist build (0149): while no list is saved the
 * questions come first (/monthly-list); the first list is always for 2-day, and "Add all to the 2-day cart" moves
 * the customer to 2-day itself.
 */
export default function PlanScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ section?: string }>();
  const current = useLocation((st) => st.section);
  const setSection = useLocation((st) => st.setSection);
  const stores = useLocation((st) => st.stores);
  const store = useLocation((st) => st.store);
  const location = useLocation((st) => st.location);
  const asked = (["ten_min", "two_day", "b2b"] as const).find((x) => x === params.section) ?? null;
  const made = useFirstList((st) => st.made);
  const madeAnswers = useFirstList((st) => st.answers);
  const doneFirst = useFirstList((st) => st.done);
  const setNote = useListAddedNote((st) => st.set);
  const plans = useQuery({ queryKey: [HOME_KEY, "plans"], queryFn: () => uspApi.plan.list() });
  const savedSections = (plans.data ?? []).map((p) => p.section);
  // The list belongs to one section; ordering it happens in that section's cart. A first list is for 2-day.
  const section: Section = made && !asked ? "two_day" : planSection(asked, current, savedSections);
  const saved = (plans.data ?? []).find((p) => p.section === section) ?? null;
  // A 2-day list is priced at the 2-day store even while shopping 10-minute (Add all moves to 2-day);
  // a list of another section asks to switch first, as before.
  const switches = addAllSwitches(section);
  const elsewhere = section !== current && !switches;
  const storeId = section === current ? (store?.id ?? "") : switches ? (stores[section]?.id ?? "") : "";
  const bottomSpace = useCartBarSpace();
  const questions = plans.isSuccess && showQuestions({ signedIn: true, savedCount: plans.data.length, answered: made, asked });
  useEffect(() => {
    if (questions) router.replace("/monthly-list");
  }, [questions]);
  const savedLines = useQuery({
    queryKey: [HOME_KEY, "plan-lines", section, saved?.updated_at ?? "", storeId],
    queryFn: async (): Promise<Line[]> => {
      const plan = saved!;
      const products = await catalogApi.byIds(storeId, plan.items.map((i) => i.product_id));
      return plan.items.flatMap((i) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: null }] : [];
      });
    },
    enabled: !!saved && !!storeId,
  });
  const [answersInput, setAnswers] = useState<FirstListAnswers | null>(null);
  const [edited, setLines] = useState<Line[] | null>(null);
  const [leftOut, setLeftOut] = useState<{ label: string; why: string }[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const answers: FirstListAnswers = answersInput ?? (made ? madeAnswers : saved ? answersFromSaved(saved) : { people: 3, grain: null, food: null, budget: "" });
  const lines = edited ?? (made ? null : savedLines.data ?? null);
  const set = (a: Partial<FirstListAnswers>) => setAnswers({ ...answers, ...a });

  const suggest = useMutation({
    mutationFn: async () => {
      if (!storeId) throw new Error("Choose your delivery location first.");
      if (!answers.people) throw new Error("Choose how many people eat at home.");
      const problem = budgetProblem(answers.budget);
      if (problem) throw new Error(problem);
      const sg = await uspApi.plan.suggest(storeId, budgetPaise(answers.budget), answers.people, answers.grain, answers.food);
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
    onError: (e) => setMessage(e instanceof Error ? e.message : word("account.couldnTSuggestA")),
  });
  // Make my list: the list is made from the answers as soon as the 2-day store is known.
  const autoMade = useRef(false);
  useEffect(() => {
    if (made && storeId && !edited && !autoMade.current) {
      autoMade.current = true;
      suggest.mutate();
    }
  }, [made, storeId, edited, suggest]);
  const save = useMutation({
    mutationFn: () => uspApi.plan.save(section, budgetPaise(answers.budget), answers.people || 1, (lines ?? []).map((l) => ({ product_id: l.product.id, quantity: l.quantity })), answers.grain, answers.food),
    onSuccess: async () => {
      setMessage(W.saved);
      // The saved list must be read back before the first list's answers are let go, or the screen would think
      // nothing is saved yet and go back to the questions.
      await qc.invalidateQueries({ queryKey: [HOME_KEY] });
      doneFirst();
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : word("account.couldnTSaveThe")),
  });
  const addAll = () => {
    if (switches && current !== section) setSection(section);
    let added = 0;
    const out: string[] = [];
    for (const l of lines ?? []) {
      if (l.product.available > 0 && addProduct(l.product, l.quantity, storeId, { from: "list", list: "plan" }) > 0) added += 1;
      else if (l.product.available <= 0) out.push(l.product.name);
    }
    setNote(addedFromListNote(added, section, out));
    router.push("/cart");
  };
  const setQty = (i: number, q: number) => setLines((lines ?? []).flatMap((l, j) => (j !== i ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, MAX_PER_LINE) }])));
  const total = (lines ?? []).reduce((sum, l) => sum + l.product.price * l.quantity, 0);
  const budgetInPaise = budgetPaise(answers.budget) ?? 0;

  if (!plans.isSuccess || questions) {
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
        <ScreenTitle title={W.title} sub={W.listSub} />

        {elsewhere ? (
          <View style={[s.box, s.cream]}>
            <Text style={s.h}>{word("account.thisListIsFor")}{SECTION_NAME[section]}{word("account.delivery")}</Text>
            <Text style={s.sub}>{word("account.switchTo")}{SECTION_NAME[section]}{word("account.toSeeTodayS")}</Text>
            <Button title={word("account.switchTo2", { SECTION_NAME: SECTION_NAME[section] })} size="sm" style={{ alignSelf: "flex-start" }} onPress={() => setSection(section)} />
          </View>
        ) : null}

        {!elsewhere && !storeId ? (
          <View style={[s.box, s.cream]}>
            <Text style={s.h}>{location ? word("account.deliveryDoesNotReach", { SECTION_NAME: SECTION_NAME[section] }) : word("common.whereShouldWeDeliver")}</Text>
            <Text style={s.sub}>{location ? word("account.pickAnotherAddressTo") : word("account.chooseYourDeliveryLocation")}</Text>
            <Button title={location ? word("common.changeLocation") : word("account.chooseLocation")} size="sm" style={{ alignSelf: "flex-start" }} onPress={() => router.push("/location")} />
          </View>
        ) : null}

        <View style={[s.box, s.mint]}>
          <Text style={[s.k, s.kMint]}>{W.answers}</Text>
          <Text style={s.sub}>{W.answersSub}</Text>
          <View style={s.row}>
            <View style={{ flex: 1 }}><TextField label={W.budgetLabel} keyboardType="number-pad" value={answers.budget} onChangeText={(t) => set({ budget: t.replace(/[^\d]/g, "").slice(0, 7) })} placeholder="4500" /></View>
            <View style={{ width: 110 }}><TextField label={word("common.people")} keyboardType="number-pad" value={answers.people ? String(answers.people) : ""} onChangeText={(t) => { const n = Number(t.replace(/[^\d]/g, "").slice(0, 2)); set({ people: n ? Math.min(20, n) : null }); }} /></View>
          </View>
          <Text style={s.chipsLabel}>{W.mostly}</Text>
          <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel={W.mostly}>
            {GRAIN_CHOICES.map((g) => <Chip key={g.value} label={g.label} selected={answers.grain === g.value} onPress={() => set({ grain: g.value })} />)}
          </View>
          <Text style={s.chipsLabel}>{W.food}</Text>
          <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel={W.food}>
            {FOOD_CHOICES.map((f) => <Chip key={f.value} label={f.label} selected={answers.food === f.value} onPress={() => set({ food: f.value })} />)}
          </View>
          <Button title={lines ? word("account.suggestAgain") : word("account.suggestMyMonth")} loading={suggest.isPending} disabled={elsewhere} onPress={() => suggest.mutate()} />
        </View>

        {message ? <Text style={s.message} accessibilityLiveRegion="polite">{message}</Text> : null}

        {lines ? (
          <View style={s.box}>
            <Text style={s.k}>{word("account.yourMonth")}{lines.length ? ` · ${lines.length} ${lines.length === 1 ? word("common.item2") : word("common.items")}` : ""}</Text>
            {lines.length === 0 ? <Text style={s.sub}>{word("account.nothingFitsYetTryA")}</Text> : lines.map((l, i) => (
              <View key={l.product.id} style={s.line}>
                <View style={s.thumb}><ProductImage uri={l.product.images[0]} size={40} outOfStock={l.product.available <= 0} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={2}>{l.product.name}</Text>
                  <Text style={s.size}>{l.product.unit_label}</Text>
                  {l.reason ? <Text style={s.reason}>{l.reason}</Text> : null}
                  {l.product.available <= 0 ? <Text style={s.out}>{word("common.outOfStockRight")}</Text> : null}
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
            {leftOut.length ? <Text style={s.sub}>{word("account.leftOut")}{leftOut.map((x) => `${x.label} (${x.why.toLowerCase()})`).join(", ")}</Text> : null}
            <View style={s.totalRow}>
              <Text style={s.total}>{word("account.monthSTotal")}</Text>
              <Text style={s.total}>{rupees(total)}{budgetInPaise ? <Text style={s.sub}>{word("common.of")}{rupees(budgetInPaise)}</Text> : null}</Text>
            </View>
            {budgetInPaise ? <View style={s.bar}><View style={[s.fill, { width: `${Math.min(100, (total / budgetInPaise) * 100)}%` }]} /></View> : null}
            <Button title={addAllLabel(section)} disabled={!lines.length || elsewhere || !storeId} onPress={addAll} />
            <Button title={word("account.saveThisList")} variant="secondary" disabled={!lines.length || !answers.people} loading={save.isPending} onPress={() => save.mutate()} />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
