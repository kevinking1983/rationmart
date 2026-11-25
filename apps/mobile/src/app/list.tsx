import Ionicons from "@expo/vector-icons/Ionicons";
import { describeAiError, isVisionUnavailable, type ListToCart, type PhotoReading } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PhotoReadingReview } from "@/components/assistant/PhotoReading";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { aiApi, useAiFeature } from "@/lib/api/ai";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { goBack } from "@/lib/nav";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";

type Choice = { productId: string | null; packs: number };
type Photo = { uri: string; media_type: "image/jpeg" | "image/png" | "image/webp"; data: string };

const firstAvailable = (line: ListToCart["lines"][number]) => line.candidates.find((c) => c.available)?.product_id ?? null;

/**
 * Shopping list to cart. With the AI feature on, the AI reads a typed or photographed list and
 * suggests an item per line, labelled as AI; otherwise fixed rules match a typed list line by line.
 * The customer chooses; nothing goes in the cart until they say so. With reading list photos on
 * (photo_reading), a photo is read on RATION's computer and shown marked line by line; when that
 * reader is off or down, photos go as before.
 */
export default function ListToCartScreen() {
  const insets = useSafeAreaInsets();
  const useAi = useAiFeature("list_to_cart");
  const useReading = useAiFeature("photo_reading");
  // List photos only while "Reading list photos" is on (photo reading off for now, decided 25 Nov 2026):
  // the local model reads no photos, so a photo button would only fail. Switching that card on brings them back.
  const photoOn = useReading;
  const [photoReading, setPhotoReading] = useState<{ id: string | null; reading: PhotoReading } | null>(null);
  const store = useLocation((s) => s.store);
  const add = useCart((s) => s.add);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [result, setResult] = useState<{ id: string | null; output: ListToCart } | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [error, setError] = useState<string | null>(null);

  const pick = async (from: "camera" | "library") => {
    const permission = from === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(from === "camera" ? "Allow camera access" : "Allow photo access", "RATION needs it to read your shopping list.", [
        { text: "Not now", style: "cancel" },
        { text: "Open settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, base64: true };
    const res = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (res.canceled || !res.assets[0]?.base64) return;
    const a = res.assets[0];
    const type = a.mimeType === "image/png" || a.mimeType === "image/webp" ? a.mimeType : "image/jpeg";
    if ((a.base64?.length ?? 0) > 6_000_000) {
      setError("The photo is too large. Take it again a little further away.");
      return;
    }
    setPhoto({ uri: a.uri, media_type: type, data: a.base64! });
  };

  const [photoFailed, setPhotoFailed] = useState(false);
  const setPending = usePendingPhoto((s) => s.set);
  // A photo the AI could not read well can go to the store as a photo order; otherwise it is not kept.
  const sendToStore = (recommendationId?: string | null) => {
    if (!photo) return;
    if (recommendationId) void aiApi.decide(recommendationId, "rejected", "Sent the photo to the store instead").catch(() => {});
    setPending({ uri: photo.uri, mimeType: photo.media_type });
    router.replace("/photo-order");
  };

  const read = useMutation({
    mutationFn: async (): Promise<{ id: string | null; output: ListToCart } | null> => {
      if (!store) throw new Error("Choose your delivery location first.");
      if (photo && useReading) {
        try {
          const r = await aiApi.photoReading(store.id, { media_type: photo.media_type, data: photo.data });
          setPhotoReading({ id: r.recommendation_id, reading: r.output });
          return null;
        } catch (e) {
          // The reader on RATION's computer is off or down: the photo goes as before.
          if (!(useAi && isVisionUnavailable(e))) throw e;
        }
      }
      if (!useAi) {
        if (!text.trim()) throw new Error(photo ? "Type your list, or try the photo again." : "Type or paste your list.");
        return { id: null, output: await uspApi.matchList(store.id, text) };
      }
      if (!text.trim() && !photo) throw new Error(photoOn ? "Type your list or add a photo of it." : "Type or paste your list.");
      const r = await aiApi.listToCart(store.id, photo ? { image: { media_type: photo.media_type, data: photo.data } } : { text: text.trim() });
      return { id: r.recommendation_id, output: r.output };
    },
    onSuccess: (r) => {
      if (!r) return;
      setResult(r);
      setChoices(r.output.lines.map((l) => ({ productId: firstAvailable(l), packs: l.packs })));
    },
    onError: (e) => {
      setError(describeAiError(e));
      if (photo) setPhotoFailed(true);
    },
  });

  const addToCart = useMutation({
    mutationFn: async () => {
      if (!result || !store) return;
      const picked = choices.filter((c) => c.productId);
      const products = await catalogApi.byIds(store.id, picked.map((c) => c.productId!));
      for (const c of picked) {
        const p = products.find((x) => x.id === c.productId);
        if (!p) continue;
        for (let i = 0; i < Math.min(c.packs, MAX_PER_LINE); i++) add(p, store.id);
      }
      const unchanged = result.output.lines.every((l, i) => choices[i].productId === firstAvailable(l) && choices[i].packs === l.packs);
      if (result.id) await aiApi.decide(result.id, unchanged ? "accepted" : "edited").catch(() => {});
    },
    onSuccess: () => router.replace("/cart"),
    onError: (e) => setError(describeAiError(e)),
  });

  const discard = () => {
    if (result?.id) void aiApi.decide(result.id, "rejected").catch(() => {});
    setResult(null);
  };
  const setChoice = (i: number, patch: Partial<Choice>) => setChoices((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const chosen = choices.filter((c) => c.productId).length;

  return (
    <Screen padded={false} edges={["top", "bottom"]} keyboard>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header">Shopping list to cart</Typography>
        <View style={styles.iconButton} />
      </View>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 40 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        {photoReading && photo && store ? (
          <PhotoReadingReview storeId={store.id} uri={photo.uri} recommendationId={photoReading.id} reading={photoReading.reading}
            onDiscard={() => { if (photoReading.id) void aiApi.decide(photoReading.id, "rejected").catch(() => {}); setPhotoReading(null); }}
            onSendToStore={() => sendToStore(photoReading.id)} />
        ) : !result ? (
          <>
            <Typography tone="muted">
              {photoOn
                ? "Type or paste your list, or add a photo of it. RATION's AI suggests a matching item for each line; you choose what goes in your cart."
                : useAi
                ? "Type or paste your list, one item per line. RATION's AI suggests a matching item for each line; you choose what goes in your cart."
                : "Type or paste your list, one item per line. We match each line; you choose what goes in your cart."}
            </Typography>
            <TextField label="Your list" value={text} onChangeText={setText} multiline numberOfLines={6} maxLength={3000} placeholder={"Toor dal 1 kg\nAtta 5 kg\nPaalu 2"} style={styles.textarea} />
            {photoOn ? (
              <>
            <View style={styles.row}>
              <Button title="Take a photo" variant="secondary" size="sm" onPress={() => void pick("camera")} />
              <Button title="Choose a photo" variant="ghost" size="sm" onPress={() => void pick("library")} />
            </View>
            {photo ? (
              <View style={styles.row}>
                <Ionicons name="image-outline" size={20} color={colors.primary} />
                <Typography variant="caption" style={{ flex: 1 }}>{`Photo added. Read by AI${useReading ? " on RATION's computer" : ""} and not kept, unless you send it to the store.`}</Typography>
                <Pressable onPress={() => setPhoto(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Remove the photo">
                  <Typography variant="caption" style={{ color: colors.danger }}>Remove</Typography>
                </Pressable>
              </View>
            ) : null}
              </>
            ) : null}
            <Typography variant="caption" tone="muted">Leave out phone numbers and addresses; only the list is read.</Typography>
            {error ? <Typography tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
            {photoFailed && photo ? (
              <Button title="Send the photo to the store instead" variant="secondary" onPress={() => sendToStore()} accessibilityHint="The store builds the bill from your photo and you approve it" />
            ) : null}
            <Button title="Read my list" loading={read.isPending} onPress={() => { setError(null); read.mutate(); }} />
          </>
        ) : (
          <>
            {result.output.lines.some((l) => l.ai) ? (
              <View style={styles.aiLabel}>
                <Typography variant="caption" weight="bold" style={styles.aiChip}>AI</Typography>
                <Typography variant="caption" tone="muted" style={{ flex: 1 }}>Lines marked AI were read by AI; the rest were matched by RATION&apos;s search. Check each item; nothing is added until you press Add to cart.</Typography>
              </View>
            ) : (
              <Typography variant="caption" tone="muted">Matched by RATION&apos;s search. Check each item; nothing is added until you press Add to cart.</Typography>
            )}
            {result.output.lines.map((l, i) => (
              <View key={i} style={styles.line}>
                <Typography weight="semibold">
                  {l.ai ? <Typography variant="caption" weight="bold" style={styles.aiChip}>AI </Typography> : null}
                  {l.as_written}
                  {l.quantity !== null ? <Typography tone="muted"> · {l.quantity}{l.unit ? ` ${l.unit}` : ""}</Typography> : null}
                </Typography>
                {l.candidates.length === 0 ? (
                  <Pressable onPress={() => router.push({ pathname: "/search", params: { q: l.search_terms[0] ?? l.as_written } })} accessibilityRole="link">
                    <Typography variant="caption" style={{ color: colors.primary }}>No match at this store. Search for it</Typography>
                  </Pressable>
                ) : (
                  <View accessibilityRole="radiogroup">
                    {l.candidates.map((c) => {
                      const selected = choices[i]?.productId === c.product_id;
                      return (
                        <Pressable
                          key={c.product_id}
                          disabled={!c.available}
                          onPress={() => setChoice(i, { productId: c.product_id })}
                          style={[styles.option, selected && styles.optionOn, !c.available && { opacity: 0.5 }]}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected, disabled: !c.available }}
                          accessibilityLabel={`${c.name}, ${c.unit}, ${c.available ? formatInr(c.price) : "out of stock"}`}
                        >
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
                    <Button title="−" size="sm" variant="secondary" accessibilityLabel={`Fewer packs of ${l.as_written}`} onPress={() => setChoice(i, { packs: Math.max(1, choices[i].packs - 1) })} />
                    <Typography accessibilityLiveRegion="polite">{choices[i].packs}</Typography>
                    <Button title="+" size="sm" variant="secondary" accessibilityLabel={`More packs of ${l.as_written}`} onPress={() => setChoice(i, { packs: Math.min(MAX_PER_LINE, choices[i].packs + 1) })} />
                  </View>
                ) : null}
              </View>
            ))}
            {result.output.unreadable.length ? <Typography variant="caption" tone="muted">Could not read: {result.output.unreadable.join(", ")}</Typography> : null}
            {error ? <Typography tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
            <Button title={`Add ${chosen} item${chosen === 1 ? "" : "s"} to cart`} disabled={!chosen} loading={addToCart.isPending} onPress={() => { setError(null); addToCart.mutate(); }} />
            <Button title="Discard" variant="ghost" onPress={discard} />
            {result.output.ai_unavailable ? <Typography variant="caption" tone="accent">Some lines could not be matched right now. Search for those.</Typography> : null}
            {photo ? <Button title="Not right? Send the photo to the store instead" variant="ghost" onPress={() => sendToStore(result.id)} /> : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  scroll: { padding: spacing.lg, gap: spacing.md },
  textarea: { minHeight: 120, textAlignVertical: "top" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  aiLabel: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.accentTint },
  aiChip: { backgroundColor: colors.accent, color: colors.text, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: "hidden" },
  line: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  optionOn: { backgroundColor: colors.primaryTint },
});
