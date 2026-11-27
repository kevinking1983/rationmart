import Ionicons from "@expo/vector-icons/Ionicons";
import { confidenceLabel, describeAiError, type ListCandidate, type PhotoReading, type PhotoReadingLine } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Image, Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { aiApi } from "@/lib/api/ai";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { MAX_PER_LINE, useCart } from "@/stores/cart";

import { ReportAi } from "./ReportAi";

type Line = PhotoReadingLine & { typed?: boolean };
type Choice = { productId: string | null; packs: number };

const pct = (v: number): `${number}%` => `${Math.round(v * 10000) / 100}%`;
const firstAvailable = (l: { candidates: ListCandidate[] }) => l.candidates.find((c) => c.available)?.product_id ?? null;
const BOX: Record<PhotoReadingLine["status"], { borderColor: string; backgroundColor: string; borderStyle: "solid" | "dashed" }> = {
  matched: { borderColor: colors.success, backgroundColor: "rgba(61, 128, 90, 0.12)", borderStyle: "solid" },
  no_match: { borderColor: colors.warning, backgroundColor: "rgba(183, 121, 31, 0.12)", borderStyle: "solid" },
  unread: { borderColor: colors.danger, backgroundColor: "rgba(180, 35, 24, 0.10)", borderStyle: "dashed" },
};

/** The photo with each line the reader found boxed and numbered (the boxes are fractions of the photo). */
export function MarkedPhoto({ uri, width, height, lines }: { uri: string; width: number; height: number; lines: Pick<PhotoReadingLine, "n" | "box" | "status">[] }) {
  return (
    <View style={[styles.photo, { aspectRatio: width > 0 && height > 0 ? width / height : 3 / 4 }]} accessibilityLabel={`Your list, ${lines.length} lines marked`}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" />
      {lines.map((l) => (
        <View key={l.n} pointerEvents="none"
          style={[styles.box, BOX[l.status], { left: pct(l.box[0]), top: pct(l.box[1]), width: pct(l.box[2]), height: pct(l.box[3]) }]}>
          <Typography variant="caption" weight="bold" style={styles.badge}>{l.n}</Typography>
        </View>
      ))}
    </View>
  );
}

/**
 * A list photo read on RATION's computer: the photo with its lines marked, each line's matched
 * product and how sure it is; lines it could not read get a box to type (matched by RATION's fixed
 * rules, no AI). Nothing goes in the cart until the customer presses Add to cart.
 */
export function PhotoReadingReview({ storeId, uri, recommendationId, reading, onDiscard, onSendToStore }: {
  storeId: string;
  uri: string;
  recommendationId: string | null;
  reading: PhotoReading;
  onDiscard: () => void;
  onSendToStore: () => void;
}) {
  const add = useCart((s) => s.add);
  const [lines, setLines] = useState<Line[]>(reading.lines);
  const [choices, setChoices] = useState<Choice[]>(() => reading.lines.map((l) => ({ productId: firstAvailable(l), packs: l.packs })));
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const setChoice = (i: number, patch: Partial<Choice>) => setChoices((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const find = useMutation({
    mutationFn: async (i: number) => {
      const text = (typed[lines[i].n] ?? "").trim();
      if (text.length < 2) throw new Error("Type the item first.");
      return { i, text, m: (await uspApi.matchList(storeId, text)).lines[0] };
    },
    onSuccess: ({ i, text, m }) => {
      setLines((ls) => ls.map((l, j) => (j === i ? { ...l, text, typed: true, status: m?.candidates.length ? "matched" : "no_match", candidates: m?.candidates ?? [], quantity: m?.quantity ?? null,
        unit: m?.unit ?? null, search_terms: m?.search_terms ?? [text], packs: m?.packs ?? 1, matched_by: "rules", confidence: m?.candidates.length ? 1 : 0 } : l)));
      setChoice(i, { productId: m ? firstAvailable(m) : null, packs: m?.packs ?? 1 });
    },
    onError: (e) => setError(describeAiError(e)),
  });

  const addToCart = useMutation({
    mutationFn: async () => {
      const picked = choices.filter((c) => c.productId);
      const products = await catalogApi.byIds(storeId, picked.map((c) => c.productId!));
      for (const c of picked) {
        const p = products.find((x) => x.id === c.productId);
        if (!p) continue;
        for (let k = 0; k < Math.min(c.packs, MAX_PER_LINE); k++) add(p, storeId);
      }
      const unchanged = lines.every((l, i) => !l.typed && choices[i].productId === firstAvailable(reading.lines[i]) && choices[i].packs === reading.lines[i].packs);
      if (recommendationId) await aiApi.decide(recommendationId, unchanged ? "accepted" : "edited").catch(() => {});
    },
    onSuccess: () => router.replace("/cart"),
    onError: (e) => setError(describeAiError(e)),
  });
  const chosen = choices.filter((c) => c.productId).length;

  return (
    <>
      <View style={styles.aiLabel}>
        <Typography variant="caption" weight="bold" style={styles.aiChip}>AI</Typography>
        <Typography variant="caption" tone="muted" style={{ flex: 1 }}>Read by AI on RationMart&apos;s computer. Each line is marked on your photo with the item we matched and how sure we are. Check each one; nothing is added until you press Add to cart.</Typography>
      </View>
      <MarkedPhoto uri={uri} width={reading.width} height={reading.height} lines={lines} />
      <Typography variant="caption" tone="muted">Green: matched · yellow: read, no match here · red: couldn&apos;t read, please type it. The photo is not kept.</Typography>
      {reading.ai_unavailable ? <Typography variant="caption" tone="accent">Some lines could not be matched right now. Search for those.</Typography> : null}
      <ReportAi feature="photo_reading" asked="(a photo of a list, not kept)" recommendationId={recommendationId}
        answer={() => reading.lines.map((l) => `${l.n}. ${l.text || "(not read)"} → ${l.candidates[0]?.name ?? "no match"}`).join("\n")} />
      {!lines.length ? <Typography tone="muted">No writing was found on this photo. Take it again in good light, or type your list.</Typography> : null}
      {lines.map((l, i) => {
        const sure = confidenceLabel(l.confidence);
        return (
          <View key={l.n} style={styles.line}>
            <View style={styles.row}>
              <Typography variant="caption" weight="bold" style={styles.number}>{l.n}</Typography>
              {l.status === "unread"
                ? <Typography weight="semibold" tone="danger">Couldn&apos;t read this line</Typography>
                : <Typography weight="semibold" style={{ flexShrink: 1 }}>“{l.text}”</Typography>}
              {l.status !== "unread" && !l.typed ? <Typography variant="caption" tone={sure === "Sure" ? "success" : "muted"}>{sure} · {Math.round(l.confidence * 100)}%</Typography> : null}
              {l.typed ? <Typography variant="caption" tone="muted">typed by you</Typography> : l.matched_by === "ai" ? <Typography variant="caption" weight="bold" style={styles.aiChip}>AI</Typography> : null}
            </View>
            {l.status === "unread" ? (
              <View style={styles.row}>
                <TextInput value={typed[l.n] ?? ""} onChangeText={(t) => setTyped({ ...typed, [l.n]: t })} maxLength={80} placeholder="Type what this line says, e.g. Sugar 1 kg"
                  placeholderTextColor={colors.textMuted} accessibilityLabel={`What line ${l.n} says`} style={styles.input} />
                <Button title="Find" size="sm" variant="secondary" loading={find.isPending && find.variables === i} onPress={() => { setError(null); find.mutate(i); }} />
              </View>
            ) : l.candidates.length === 0 ? (
              <Pressable onPress={() => router.push({ pathname: "/search", params: { q: l.search_terms[0] ?? l.text } })} accessibilityRole="link">
                <Typography variant="caption" style={{ color: colors.primary }}>No match at this store. Search for it</Typography>
              </Pressable>
            ) : (
              <View accessibilityRole="radiogroup">
                {l.candidates.map((c) => {
                  const selected = choices[i]?.productId === c.product_id;
                  return (
                    <Pressable key={c.product_id} disabled={!c.available} onPress={() => setChoice(i, { productId: c.product_id })}
                      style={[styles.option, selected && styles.optionOn, !c.available && { opacity: 0.5 }]}
                      accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: !c.available }}
                      accessibilityLabel={`${c.name}, ${c.unit}, ${c.available ? formatInr(c.price) : "out of stock"}`}>
                      <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20} color={colors.primary} />
                      <Typography variant="caption" style={{ flex: 1 }}>{c.name}{c.brand ? ` · ${c.brand}` : ""} · {c.unit}</Typography>
                      <Typography variant="caption" weight="semibold">{c.available ? formatInr(c.price) : "Out of stock"}</Typography>
                    </Pressable>
                  );
                })}
                <Pressable onPress={() => setChoice(i, { productId: null })} style={styles.option} accessibilityRole="radio" accessibilityState={{ checked: choices[i]?.productId === null }}>
                  <Ionicons name={choices[i]?.productId === null ? "radio-button-on" : "radio-button-off"} size={20} color={colors.textMuted} />
                  <Typography variant="caption" tone="muted">Skip this line</Typography>
                </Pressable>
              </View>
            )}
            {choices[i]?.productId ? (
              <View style={styles.row}>
                <Typography variant="caption" tone="muted">Packs</Typography>
                <Button title="−" size="sm" variant="secondary" accessibilityLabel={`Fewer packs for line ${l.n}`} onPress={() => setChoice(i, { packs: Math.max(1, choices[i].packs - 1) })} />
                <Typography accessibilityLiveRegion="polite">{choices[i].packs}</Typography>
                <Button title="+" size="sm" variant="secondary" accessibilityLabel={`More packs for line ${l.n}`} onPress={() => setChoice(i, { packs: Math.min(MAX_PER_LINE, choices[i].packs + 1) })} />
              </View>
            ) : null}
          </View>
        );
      })}
      {error ? <Typography tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <Button title={`Add ${chosen} item${chosen === 1 ? "" : "s"} to cart`} disabled={!chosen} loading={addToCart.isPending} onPress={() => { setError(null); addToCart.mutate(); }} />
      <Button title="Discard" variant="ghost" onPress={onDiscard} />
      <Button title="Not right? Send the photo to the store instead" variant="ghost" onPress={onSendToStore} />
    </>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.surfaceMuted, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  box: { position: "absolute", borderWidth: 2, borderRadius: 4 },
  badge: { position: "absolute", left: -2, top: -2, minWidth: 18, textAlign: "center", backgroundColor: colors.text, color: colors.textOnDark, borderRadius: 9, overflow: "hidden", paddingHorizontal: 3, fontSize: 11 },
  number: { minWidth: 22, textAlign: "center", backgroundColor: colors.text, color: colors.textOnDark, borderRadius: 11, overflow: "hidden", paddingHorizontal: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  aiLabel: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.accentTint },
  aiChip: { backgroundColor: colors.accent, color: colors.text, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: "hidden" },
  line: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  optionOn: { backgroundColor: colors.primaryTint },
  input: { flex: 1, minWidth: 160, minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.sm, color: colors.text, backgroundColor: colors.surface },
});
