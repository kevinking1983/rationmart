import Ionicons from "@expo/vector-icons/Ionicons";
import { describeAiError } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { uspApi } from "@/lib/api/usp";
import { makeStyles, useTheme } from "@/lib/theme";
import { MAX_PER_LINE } from "@/stores/cart";

import { cartLines, type WorkLine } from "./photoLines";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, padding: 12, gap: 4 },
    line: { gap: 6, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    top: { flexDirection: "row", alignItems: "center", gap: 8 },
    written: { flex: 1, fontSize: t.fs(12), color: c.muted },
    options: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    option: { minHeight: t.fs(34), paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, justifyContent: "center" },
    optionOn: { borderColor: c.primaryInk, borderWidth: 1.5, backgroundColor: c.mint },
    optionText: { fontSize: t.fs(12), fontWeight: "700", color: c.ink },
    stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
    step: { width: t.fs(32), height: t.fs(32), borderRadius: 8, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
    type: { flexDirection: "row", alignItems: "center", gap: 8 },
    input: { flex: 1, minHeight: t.touch, borderRadius: t.radius.button, borderWidth: 1, borderColor: c.line, paddingHorizontal: 10, fontSize: t.fs(14), color: c.ink, backgroundColor: c.card },
  }),
);

/**
 * Fix by yourself (mockup screen 2): change any item, size or quantity, or remove a line, by hand; a
 * line that could not be read is typed and matched by RationMart's fixed rules (no AI). The list
 * then goes to the cart as an ordinary order (no store call).
 */
export function FixByHand({ storeId, lines, onLines, onAdd, adding }: {
  storeId: string;
  lines: WorkLine[];
  onLines: (lines: WorkLine[]) => void;
  onAdd: () => void;
  adding: boolean;
}) {
  const s = useStyles();
  const { colors: c, dark } = useTheme();
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [extra, setExtra] = useState("");
  const set = (n: number, patch: Partial<WorkLine>) => onLines(lines.map((l) => (l.n === n ? { ...l, ...patch, changed: true } : l)));
  // Typed words matched by the fixed-rule list matcher (the same one as a typed list without AI).
  const find = useMutation({
    mutationFn: async ({ n, words }: { n: number | null; words: string }) => {
      if (words.trim().length < 2) throw new Error("Type the item first.");
      return { n, words: words.trim(), m: (await uspApi.matchList(storeId, words.trim())).lines[0] };
    },
    onSuccess: ({ n, words, m }) => {
      const first = m?.candidates.find((x) => x.available)?.product_id ?? null;
      const patch = { written: words, candidates: m?.candidates ?? [], productId: first, packs: Math.max(1, m?.packs ?? 1), sure: (first ? "check" : "unclear") as WorkLine["sure"], removed: false, changed: true };
      if (n == null) {
        onLines([...lines, { n: Math.max(0, ...lines.map((l) => l.n)) + 1, ...patch }]);
        setExtra("");
      } else onLines(lines.map((l) => (l.n === n ? { ...l, ...patch } : l)));
    },
  });
  const ready = cartLines(lines);
  return (
    <View style={s.box}>
      {lines.map((l) => (
        <View key={l.n} style={[s.line, l.removed && { opacity: 0.5 }]}>
          <View style={s.top}>
            <Text style={s.written} numberOfLines={1}>{l.written ? `“${l.written}”` : word("smart.aLineWeCouldn")}</Text>
            {l.removed ? (
              <Button title={word("common.putBack")} size="sm" variant="ghost" onPress={() => set(l.n, { removed: false })} />
            ) : (
              <Pressable onPress={() => set(l.n, { removed: true })} hitSlop={8} accessibilityRole="button" accessibilityLabel={word("smart.remove", { value: l.written || word("smart.thisLine") })}>
                <Ionicons name="trash-outline" size={18} color={c.dangerInk} />
              </Pressable>
            )}
          </View>
          {l.removed ? null : (
            <>
              {l.candidates.length ? (
                <View style={s.options} accessibilityRole="radiogroup">
                  {l.candidates.slice(0, 4).map((x) => {
                    const on = l.productId === x.product_id;
                    return (
                      <Pressable key={x.product_id} disabled={!x.available} onPress={() => set(l.n, { productId: x.product_id })} style={[s.option, on && s.optionOn, !x.available && { opacity: 0.45 }]}
                        accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !x.available }} accessibilityLabel={`${x.name}, ${x.unit}, ${x.available ? formatInr(x.price) : word("common.outOfStock3")}`}>
                        <Text style={s.optionText}>{x.name} {x.unit} · {x.available ? formatInr(x.price) : word("common.soldOut")}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              {!l.productId ? (
                <View style={s.type}>
                  <TextInput value={typed[l.n] ?? ""} onChangeText={(t) => setTyped({ ...typed, [l.n]: t })} placeholder={word("smart.typeItEG")} placeholderTextColor={c.muted}
                    style={s.input} maxLength={80} accessibilityLabel={word("smart.whatShouldBe", { value: l.written || word("smart.thisLine") })} keyboardAppearance={dark ? "dark" : "light"} />
                  <Button title={word("common.find")} size="sm" variant="secondary" loading={find.isPending && find.variables?.n === l.n} onPress={() => find.mutate({ n: l.n, words: typed[l.n] ?? "" })} />
                </View>
              ) : (
                <View style={s.stepper}>
                  <Typography variant="caption" tone="muted">{word("smart.quantity")}</Typography>
                  <Pressable onPress={() => set(l.n, { packs: Math.max(1, l.packs - 1) })} style={s.step} accessibilityRole="button" accessibilityLabel={word("smart.oneFewer")}><Ionicons name="remove" size={16} color={c.ink} /></Pressable>
                  <Typography variant="label" weight="heavy" accessibilityLiveRegion="polite">{l.packs}</Typography>
                  <Pressable onPress={() => set(l.n, { packs: Math.min(MAX_PER_LINE, l.packs + 1) })} style={s.step} accessibilityRole="button" accessibilityLabel={word("common.oneMore")}><Ionicons name="add" size={16} color={c.ink} /></Pressable>
                </View>
              )}
            </>
          )}
        </View>
      ))}
      <View style={[s.type, { marginTop: 8 }]}>
        <TextInput value={extra} onChangeText={setExtra} placeholder={word("smart.addSomethingElse")} placeholderTextColor={c.muted} style={s.input} maxLength={80}
          accessibilityLabel={word("smart.addAnItemTo")} keyboardAppearance={dark ? "dark" : "light"} onSubmitEditing={() => find.mutate({ n: null, words: extra })} />
        <Button title={word("common.add2")} size="sm" variant="secondary" loading={find.isPending && find.variables?.n == null} onPress={() => find.mutate({ n: null, words: extra })} />
      </View>
      {find.isError ? <Typography variant="caption" tone="danger">{describeAiError(find.error)}</Typography> : null}
      <Button title={ready.length ? word("smart.addItemToCart", { length: ready.length, value: ready.length === 1 ? "" : word("common.s") }) : word("smart.chooseAtLeastOne")} disabled={!ready.length} loading={adding} onPress={onAdd} style={{ marginTop: 10 }}
        accessibilityHint={word("smart.addsYourListTo")} />
    </View>
  );
}
