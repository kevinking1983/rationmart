import Ionicons from "@expo/vector-icons/Ionicons";
import { FlashList } from "@shopify/flash-list";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { ProductRow } from "@/components/catalog/ProductRow";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, fontSize, radius, spacing } from "@/constants/theme";
import { analytics } from "@/lib/analytics";
import { catalogApi } from "@/lib/api/catalog";
import { useLocalNames } from "@/lib/api/usp";
import { queryKeys } from "@/lib/query";
import { useLocation } from "@/stores/location";
import { goBack } from "@/lib/nav";

const SUGGESTIONS = ["Milk", "Bread", "Atta", "Rice", "Eggs", "Chips", "Onion", "Juice"];

export default function SearchScreen() {
  const storeId = useLocation((s) => s.store?.id ?? "");
  const section = useLocation((s) => s.section);
  // Opened with ?q= (e.g. from a shopping-list line with no match), it starts with that search.
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [text, setText] = useState(q ?? "");
  const [debounced, setDebounced] = useState((q ?? "").trim());

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const bottomSpace = useCartBarSpace();
  const results = useQuery({
    queryKey: queryKeys.search(storeId, debounced),
    queryFn: () => catalogApi.search(storeId, debounced),
    enabled: !!storeId && debounced.length >= 2,
  });
  const names = useLocalNames((results.data ?? []).map((p) => p.id));
  // The search the shopper settles on (with how many results were in stock) goes to the demand report.
  useEffect(() => {
    if (results.data) analytics.search(debounced, results.data, { section, store_id: storeId });
  }, [results.data, debounced, section, storeId]);

  return (
    <Screen padded={false} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.field}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Search for products"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search products"
          />
          {text ? (
            <Pressable onPress={() => setText("")} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {debounced.length < 2 ? (
        <View style={styles.suggestions}>
          <Typography variant="label" tone="muted">POPULAR SEARCHES</Typography>
          <View style={styles.chips}>
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} onPress={() => setText(s)} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Search for ${s}`}>
                <Typography variant="label">{s}</Typography>
              </Pressable>
            ))}
          </View>
        </View>
      ) : !storeId ? (
        <View style={styles.empty}>
          <Typography variant="heading" center>Set your delivery location</Typography>
          <Typography tone="muted" center>We search the store that delivers to you.</Typography>
          <Button title="Set delivery location" onPress={() => router.push("/location")} />
        </View>
      ) : results.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Searching" />
      ) : results.isError ? (
        <View style={styles.empty}>
          <Typography variant="heading" center>Search did not work</Typography>
          <Typography tone="muted" center>Check your internet connection and try again.</Typography>
          <Button title="Try again" onPress={() => void results.refetch()} />
        </View>
      ) : (
        <FlashList
          data={results.data ?? []}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => <ProductRow product={item} localName={names[item.id]} />}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Typography variant="heading" center>No results for “{debounced}”</Typography>
              <Typography tone="muted" center>Try a different spelling or browse categories.</Typography>
            </View>
          }
        />
      )}
      <CartBar />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  field: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  input: { flex: 1, fontSize: fontSize.md, color: colors.text },
  suggestions: { padding: spacing.lg, gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, minHeight: 40, justifyContent: "center", borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  sep: { height: 1, backgroundColor: colors.divider },
  empty: { marginTop: spacing.xxxl, padding: spacing.lg, gap: spacing.sm, alignItems: "center" },
});
