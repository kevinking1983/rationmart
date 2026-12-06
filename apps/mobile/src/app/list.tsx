import Ionicons from "@expo/vector-icons/Ionicons";
import { describeAiError, type ListToCart } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { addQuantities } from "@/components/product/cart";
import { Closing } from "@/components/product/Closing";
import { SmartHeader } from "@/components/smart/SmartHeader";
import { AiBadge, Button, Card, Screen, Typography } from "@/components/ui";
import { aiApi, useAiFeature } from "@/lib/api/ai";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { makeStyles, useTheme } from "@/lib/theme";
import { MAX_PER_LINE } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

type Line = ListToCart["lines"][number];
type Choice = { productId: string | null; packs: number };

const firstAvailable = (line: Line) => line.candidates.find((c) => c.available)?.product_id ?? null;

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { padding: 16, gap: 14 },
    eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    eyebrow: { color: c.mintInk, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6 },
    input: { minHeight: t.fs(130), borderRadius: t.radius.card, backgroundColor: c.mint, padding: 12, fontSize: t.fs(14), lineHeight: t.fs(20), color: c.ink, textAlignVertical: "top" },
    tools: { flexDirection: "row", alignItems: "center", gap: 14, flexWrap: "wrap" },
    tool: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36 },
    toolText: { color: c.primaryInk, fontSize: t.fs(13), fontWeight: "700" },
    line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    qty: { fontWeight: "800" },
    from: { fontSize: t.fs(11), color: c.muted },
    price: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    step: { flexDirection: "row", alignItems: "center", gap: 2 },
    stepButton: { width: t.fs(30), height: t.fs(30), borderRadius: 8, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
    ask: { borderRadius: t.radius.box, backgroundColor: c.cream, padding: 12, gap: 8 },
    options: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    option: { minHeight: t.fs(34), paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, justifyContent: "center" },
    optionOn: { borderColor: c.primaryInk, borderWidth: 1.5 },
    optionText: { fontSize: t.fs(12), fontWeight: "700", color: c.ink },
    optionOff: { opacity: 0.45 },
    foot: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
    link: { color: c.primaryInk, fontSize: t.fs(13), fontWeight: "700" },
  }),
);

/**
 * "Paste or type anything" (Smart ordering, mockup screen 2): a WhatsApp message, a note or a long
 * sentence becomes a suggested cart, each line with "from “…”" (what it was read from). A line with
 * several fitting items asks "Which one?" (pick one, or Skip); nothing goes in the cart until the
 * customer taps Add. With the AI on, AI reads it (marked AI with Report); otherwise RationMart's
 * fixed rules match it line by line.
 */
export default function ListToCartScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const useAi = useAiFeature("list_to_cart");
  const store = useLocation((st) => st.store);
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ id: string | null; asked: string; output: ListToCart } | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [error, setError] = useState<string | null>(null);

  const read = useMutation({
    mutationFn: async () => {
      if (!store) throw new Error("Choose your delivery location first.");
      const words = text.trim();
      if (!words) throw new Error("Type or paste your list first.");
      if (!useAi) return { id: null, asked: words, output: await uspApi.matchList(store.id, words) };
      const r = await aiApi.listToCart(store.id, { text: words });
      return { id: r.recommendation_id, asked: words, output: r.output };
    },
    onSuccess: (r) => {
      setResult(r);
      setChoices(r.output.lines.map((l) => ({ productId: firstAvailable(l), packs: Math.max(1, l.packs) })));
    },
    onError: (e) => setError(describeAiError(e)),
  });

  const chosen = result ? result.output.lines.map((l, i) => ({ l, c: choices[i], cand: l.candidates.find((x) => x.product_id === choices[i]?.productId) ?? null })).filter((x) => x.cand) : [];
  const total = chosen.reduce((n, x) => n + x.cand!.price * x.c.packs, 0);
  const aiRead = !!result?.output.lines.some((l) => l.ai);

  const addToCart = useMutation({
    mutationFn: async () => {
      if (!result || !store) return;
      const products = await catalogApi.byIds(store.id, chosen.map((x) => x.cand!.product_id));
      const byId = new Map(products.map((p) => [p.id, p]));
      addQuantities(chosen.flatMap((x) => (byId.get(x.cand!.product_id) ? [{ product: byId.get(x.cand!.product_id)!, quantity: x.c.packs }] : [])), store.id, { from: "list", list: "typed" });
      const unchanged = result.output.lines.every((l, i) => choices[i].productId === firstAvailable(l) && choices[i].packs === Math.max(1, l.packs));
      // The customer's own add is the decision on the AI's suggestion (accepted as it was, or edited).
      if (result.id) await aiApi.decide(result.id, unchanged ? "accepted" : "edited").catch(() => {});
    },
    onSuccess: () => router.replace("/cart"),
    onError: (e) => setError(describeAiError(e)),
  });

  const startAgain = () => {
    if (result?.id) void aiApi.decide(result.id, "rejected").catch(() => {});
    setResult(null);
    setError(null);
  };
  const setChoice = (i: number, patch: Partial<Choice>) => setChoices((cs) => cs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const paste = async () => {
    const got = await Clipboard.getStringAsync().catch(() => "");
    if (got) setText((t) => (t.trim() ? `${t.trim()}\n${got}` : got).slice(0, 3000));
  };

  const lineRow = (l: Line, i: number) => {
    const ch = choices[i];
    const cand = l.candidates.find((x) => x.product_id === ch?.productId) ?? null;
    if (!cand) return null;
    return (
      <View key={`row-${i}`} style={s.line}>
        <View style={{ flex: 1 }}>
          <Typography variant="label"><Text style={s.qty}>{ch.packs} ×</Text> {cand.name}{cand.brand ? ` · ${cand.brand}` : ""} · {cand.unit}</Typography>
          <Text style={s.from} numberOfLines={1}>{word("common.from2")}{l.as_written}”{l.corrected ? word("list.readAs", { corrected: l.corrected }) : ""}</Text>
        </View>
        <View style={s.step}>
          <Pressable onPress={() => (ch.packs <= 1 ? setChoice(i, { productId: null }) : setChoice(i, { packs: ch.packs - 1 }))} style={s.stepButton} hitSlop={4}
            accessibilityRole="button" accessibilityLabel={ch.packs <= 1 ? word("list.leaveOut", { name: cand.name }) : word("common.oneFewer", { name: cand.name })}>
            <Ionicons name={ch.packs <= 1 ? "close" : "remove"} size={15} color={c.ink} />
          </Pressable>
          <Pressable onPress={() => setChoice(i, { packs: Math.min(MAX_PER_LINE, ch.packs + 1) })} style={s.stepButton} hitSlop={4} accessibilityRole="button" accessibilityLabel={word("common.oneMore2", { name: cand.name })}>
            <Ionicons name="add" size={15} color={c.ink} />
          </Pressable>
        </View>
        <Text style={s.price}>{formatInr(cand.price * ch.packs)}</Text>
      </View>
    );
  };

  const askBox = (l: Line, i: number) => (
    <View key={`ask-${i}`} style={s.ask} accessibilityRole="radiogroup">
      <Typography variant="label" weight="heavy">“{l.as_written}{word("list.whichOne2")}</Typography>
      <View style={s.options}>
        {l.candidates.slice(0, 4).map((x) => {
          const on = choices[i]?.productId === x.product_id;
          return (
            <Pressable key={x.product_id} disabled={!x.available} onPress={() => setChoice(i, { productId: x.product_id })} style={[s.option, on && s.optionOn, !x.available && s.optionOff]}
              accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !x.available }} accessibilityLabel={`${x.name}, ${x.unit}, ${x.available ? formatInr(x.price) : word("common.outOfStock3")}`}>
              <Text style={s.optionText}>{x.name} {x.unit} · {x.available ? formatInr(x.price) : word("common.soldOut")}</Text>
            </Pressable>
          );
        })}
        <Pressable onPress={() => setChoice(i, { productId: null })} style={[s.option, choices[i]?.productId === null && s.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: choices[i]?.productId === null }}>
          <Text style={s.optionText}>{word("common.skip")}</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <Screen padded={false} edges={["top"]} keyboard>
      <SmartHeader title={word("list.pasteOrTypeAnything")} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} keyboardShouldPersistTaps="handled">
        <View style={s.scroll}>
          {!result ? (
            <Card>
              <View style={s.eyebrowRow}>
                <Text style={s.eyebrow}>{word("common.pasteOrTypeAnything")}</Text>
                {useAi ? <AiBadge /> : null}
              </View>
              <TextInput value={text} onChangeText={setText} multiline maxLength={3000} style={s.input} placeholderTextColor={c.muted}
                placeholder={word("list.hiPlsSend2kgOnions")}
                accessibilityLabel={word("common.yourList")} />
              <Typography variant="caption" tone="muted">{word("list.anyFormatAWhatsapp")}</Typography>
              <View style={s.tools}>
                <Pressable onPress={() => void paste()} style={s.tool} accessibilityRole="button" accessibilityLabel={word("list.pasteWhatYouCopied")}>
                  <Ionicons name="clipboard-outline" size={16} color={c.primaryInk} />
                  <Text style={s.toolText}>{word("list.paste")}</Text>
                </Pressable>
                <Pressable onPress={() => router.replace("/photo-order")} style={s.tool} accessibilityRole="link" accessibilityLabel={word("list.gotAHandwrittenListSnap")}>
                  <Ionicons name="camera-outline" size={16} color={c.primaryInk} />
                  <Text style={s.toolText}>{word("list.handwrittenSnapItInstead")}</Text>
                </Pressable>
              </View>
              {error ? <Typography tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
              <Button title={word("list.makeMyCart")} loading={read.isPending} disabled={!text.trim()} onPress={() => { setError(null); read.mutate(); }}
                accessibilityHint={useAi ? word("list.aiReadsYourList") : word("list.weMatchEachLineYou")} />
            </Card>
          ) : (
            <Card>
              <View style={s.eyebrowRow}>
                <Text style={s.eyebrow}>{word("list.yourSuggestedCart")}</Text>
                {aiRead ? <AiBadge /> : null}
              </View>
              <Typography variant="heading" weight="heavy" accessibilityRole="header">{word("list.hereSYourSuggested")}</Typography>
              <Typography variant="caption" tone="muted">
                {aiRead ? word("list.readByAiMatched") : word("list.matchedByRationmartS")}
              </Typography>
              <View>
                {result.output.lines.map((l, i) => (l.candidates.length > 1 ? null : lineRow(l, i)))}
              </View>
              {result.output.lines.map((l, i) => (l.candidates.length > 1 ? (
                <View key={`q-${i}`} style={{ gap: 6 }}>
                  {askBox(l, i)}
                  {lineRow(l, i)}
                </View>
              ) : null))}
              {result.output.lines.filter((l) => l.candidates.length <= 1 && !l.candidates.some((x) => x.available)).map((l, i) => (
                <Pressable key={`none-${i}`} onPress={() => router.push({ pathname: "/search", params: { q: l.search_terms[0] ?? l.as_written } })} accessibilityRole="link">
                  <Typography variant="caption" tone="muted">{word("list.nothingInStockHere")}{l.as_written}”. <Text style={s.link}>{word("list.searchForIt")}</Text></Typography>
                </Pressable>
              ))}
              {result.output.unreadable.length ? <Typography variant="caption" tone="muted">{word("list.couldNotRead")}{result.output.unreadable.join(", ")}</Typography> : null}
              {result.output.ai_unavailable ? <Typography variant="caption" tone="gold">{word("common.someLinesCouldNot")}</Typography> : null}
              {error ? <Typography tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
              <View style={s.foot}>
                <Button title={chosen.length ? word("list.addItem", { chosen: chosen.length, value: chosen.length === 1 ? "" : word("common.s"), total: formatInr(total) }) : word("list.nothingChosenYet")} disabled={!chosen.length}
                  loading={addToCart.isPending} onPress={() => { setError(null); addToCart.mutate(); }} style={{ flexGrow: 1 }} />
                <Button title={word("list.startAgain")} variant="ghost" size="sm" onPress={startAgain} />
              </View>
              {aiRead ? (
                <AiBadge report={{ feature: "list_to_cart", asked: result.asked, recommendationId: result.id,
                  answer: () => result.output.lines.filter((l) => l.ai).map((l) => `${l.as_written} → ${l.candidates[0]?.name ?? "no match"}`).join("\n") }} />
              ) : null}
            </Card>
          )}
        </View>
        <Closing title={word("common.howeverYouLikeTo")} />
      </ScrollView>
    </Screen>
  );
}
