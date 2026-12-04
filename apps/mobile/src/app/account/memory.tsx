import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, View } from "react-native";

import { SubstitutionChoice } from "@/components/preferences/SubstitutionChoice";
import { Button, Screen, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { preferencesApi } from "@/lib/api/preferences";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { DEFAULT_PREFERENCES } from "@ration/api";
import { makeStyles, useTheme } from "@/lib/theme";

/** What RATION remembers about your shopping: see it, change it, delete it. */
export default function MemoryScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const memory = useQuery({ queryKey: queryKeys.memory(userId), queryFn: preferencesApi.memory, enabled: !!userId });
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.memory(userId) });
    void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) });
    void qc.invalidateQueries({ queryKey: ["never-substitute"] });
    // rv-home (0159): Home's packages follow the switch and a cleared history at once (both start with "home").
    void qc.invalidateQueries({ queryKey: ["home"] });
  };
  const save = useMutation({ mutationFn: preferencesApi.save, onSuccess: refresh });
  const unpin = useMutation({ mutationFn: (productId: string) => preferencesApi.setNeverSubstitute(productId, false), onSuccess: refresh });
  const unpair = useMutation({ mutationFn: (p: { product_id: string; suggest_id: string }) => preferencesApi.setPairing(p.product_id, p.suggest_id, false), onSuccess: refresh });
  const unalert = useMutation({ mutationFn: (a: { store_id: string; product_id: string }) => preferencesApi.stockAlert(a.store_id, a.product_id, false), onSuccess: refresh });
  const clear = useMutation({ mutationFn: preferencesApi.clearHistory, onSuccess: refresh });
  const forget = useMutation({ mutationFn: preferencesApi.forget, onSuccess: refresh });
  const m = memory.data;

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: "What RationMart remembers" }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Typography tone="muted">These are the only things RationMart keeps about how you shop. Change or delete them any time.</Typography>

        <View style={styles.card}>
          <SubstitutionChoice title="If an item in your order runs out" />
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Typography variant="label" weight="semibold">Price limit for a replacement</Typography>
              <Typography variant="caption" tone="muted">Up to {current.max_price_increase_pct} % more than the item it replaces</Typography>
            </View>
            <Button title="−" size="sm" variant="secondary" onPress={() => save.mutate({ ...current, max_price_increase_pct: Math.max(0, current.max_price_increase_pct - 5) })} accessibilityLabel="Lower the price limit" />
            <Button title="+" size="sm" variant="secondary" onPress={() => save.mutate({ ...current, max_price_increase_pct: Math.min(50, current.max_price_increase_pct + 5) })} accessibilityLabel="Raise the price limit" />
          </View>
          <View style={styles.row}>
            <Typography variant="label" weight="semibold" style={{ flex: 1 }}>Same brand only</Typography>
            <Switch value={current.same_brand_only} onValueChange={(v) => save.mutate({ ...current, same_brand_only: v })} accessibilityLabel="Replace only with the same brand" />
          </View>
        </View>

        <View style={styles.card}>
          <Typography variant="heading">Suggestions from your orders</Typography>
          <View style={styles.row}>
            <Typography variant="caption" style={{ flex: 1 }}>Suggest my usual items in the cart and in my monthly plan, from what I ordered before. Off: only general suggestions.</Typography>
            <Switch value={current.personal_suggestions !== false} onValueChange={(v) => save.mutate({ ...current, personal_suggestions: v })} accessibilityLabel="Suggestions from my orders" />
          </View>
        </View>

        <View style={styles.card}>
          <Typography variant="heading">Items never to replace</Typography>
          {m?.never_substitute.length ? m.never_substitute.map((p) => (
            <View key={p.product_id} style={styles.row}>
              <Typography variant="label" style={{ flex: 1 }}>{p.name} <Typography variant="caption" tone="muted">· {p.unit_label}</Typography></Typography>
              <Button title="Remove" size="sm" variant="ghost" onPress={() => unpin.mutate(p.product_id)} />
            </View>
          )) : <Typography variant="caption" tone="muted">None. On a product page, choose &quot;Never replace this item&quot;.</Typography>}
        </View>

        <View style={styles.card}>
          <Typography variant="heading">Suggest together</Typography>
          {m?.pairings?.length ? m.pairings.map((p) => (
            <View key={`${p.product_id}-${p.suggest_id}`} style={styles.row}>
              <Typography variant="label" style={{ flex: 1 }}>Suggest {p.suggest_name} <Typography variant="caption" tone="muted">· {p.suggest_unit_label}</Typography> when I add {p.name}</Typography>
              <Button title="Remove" size="sm" variant="ghost" onPress={() => unpair.mutate(p)} accessibilityLabel={`Stop suggesting ${p.suggest_name} with ${p.name}`} />
            </View>
          )) : <Typography variant="caption" tone="muted">None. When the shopping assistant offers an item with another, you can ask it to suggest it every time.</Typography>}
        </View>

        <View style={styles.card}>
          <Typography variant="heading">Tell me when it is back</Typography>
          {m?.stock_alerts?.length ? m.stock_alerts.map((a) => (
            <View key={`${a.store_id}-${a.product_id}`} style={styles.row}>
              <Typography variant="label" style={{ flex: 1 }}>{a.name} <Typography variant="caption" tone="muted">· {a.unit_label} · {a.store_name} · {a.back ? "back in stock" : "waiting"}</Typography></Typography>
              <Button title="Remove" size="sm" variant="ghost" onPress={() => unalert.mutate(a)} accessibilityLabel={`Stop telling me about ${a.name}`} />
            </View>
          )) : <Typography variant="caption" tone="muted">None. Ask the shopping assistant to tell you when an item is back; you get one notification.</Typography>}
        </View>

        <View style={styles.card}>
          <Typography variant="heading">Your shopping history</Typography>
          {memory.isLoading ? <ActivityIndicator color={c.primaryInk} /> : m ? (
            <>
              <Typography variant="label">{m.history.searches} searches, {m.history.views} product views and {m.history.cart_changes} cart changes, used only to improve what we stock and how the app works.</Typography>
              {m.history.recent_searches.length ? <Typography variant="caption" tone="muted">Recent searches: {m.history.recent_searches.join(", ")}</Typography> : null}
              {/* discover build (0118): "Recently viewed" on Home. */}
              {m.history.recently_viewed ? <Typography variant="caption" tone="muted">Recently viewed: {m.history.recently_viewed} {m.history.recently_viewed === 1 ? "product" : "products"}, shown on Home so you can find them again.</Typography> : null}
              <Button title="Clear my shopping history" variant="secondary" fullWidth loading={clear.isPending}
                onPress={() => Alert.alert("Clear your shopping history?", "Your searches, views (Recently viewed too) and cart changes are deleted. Orders are kept.", [{ text: "Cancel", style: "cancel" }, { text: "Clear", style: "destructive", onPress: () => clear.mutate() }])} />
            </>
          ) : null}
        </View>

        <Button title="Forget all my preferences" variant="ghost" fullWidth loading={forget.isPending}
          onPress={() => Alert.alert("Forget your preferences?", "Your choice for out-of-stock items, price limit, items never to replace, items to suggest together and back-in-stock alerts go back to the defaults.", [{ text: "Cancel", style: "cancel" }, { text: "Forget", style: "destructive", onPress: () => forget.mutate() }])} />
        <Typography variant="caption" tone="muted" center>Your orders, addresses and payments are kept as the law requires; ask Help and support to delete your account.</Typography>
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { padding: spacing.lg, gap: spacing.lg },
    card: { backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, padding: spacing.lg, gap: spacing.md },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  }),
);
