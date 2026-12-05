import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, View } from "react-native";

import { RunsOut } from "@/components/preferences/RunsOut";
import { Button, Screen, Segmented, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { preferencesApi } from "@/lib/api/preferences";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { DEFAULT_PREFERENCES, VEG_HOME_CHOICE, VEG_HOME_LABEL, VEG_HOME_NOTE, VEG_HOME_TEXT, VEG_HOME_TITLE, type VegHome } from "@ration/api";
import { makeStyles, useTheme } from "@/lib/theme";

const VEG_OPTIONS = [
  { value: "bottom", label: VEG_HOME_LABEL.bottom },
  { value: "hide", label: VEG_HOME_LABEL.hide },
] as const;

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
  // veg build (0180): a new Vegetarian home choice refreshes every list already loaded (categories, search,
  // suggestions, the monthly list); the choice shows at once while it saves.
  const saveVeg = useMutation({ mutationFn: preferencesApi.save, onSuccess: () => void qc.invalidateQueries() });
  const vegHome: VegHome = (saveVeg.isPending ? saveVeg.variables?.veg_home : current.veg_home) ?? "off";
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

        {/* checkout build (0176, point 135): no choice any more; the store always calls first. */}
        <View style={styles.card}>
          <RunsOut />
        </View>

        <View style={styles.card}>
          <Typography variant="heading">Suggestions from your orders</Typography>
          <View style={styles.row}>
            <Typography variant="caption" style={{ flex: 1 }}>Suggest my usual items in the cart and in my monthly plan, from what I ordered before. Off: only general suggestions.</Typography>
            <Switch value={current.personal_suggestions !== false} onValueChange={(v) => save.mutate({ ...current, personal_suggestions: v })} accessibilityLabel="Suggestions from my orders" />
          </View>
        </View>

        {/* veg build (0180, point 136): saved on the server with the other choices; Home, categories, search,
            suggestions, reminders and the smart monthly list follow it. */}
        <View style={styles.card}>
          <Typography variant="heading">Vegetarian home</Typography>
          <View style={styles.row}>
            <Typography variant="label" style={{ flex: 1 }}>{VEG_HOME_TITLE}</Typography>
            <Switch value={vegHome !== "off"} onValueChange={(v) => saveVeg.mutate({ ...current, veg_home: v ? "bottom" : "off" })} accessibilityLabel={VEG_HOME_TITLE} />
          </View>
          <Typography variant="caption" tone="muted">{VEG_HOME_TEXT}</Typography>
          {vegHome !== "off" ? (
            <>
              <Typography variant="label">{VEG_HOME_CHOICE}</Typography>
              <Segmented options={VEG_OPTIONS} value={vegHome} onChange={(v) => saveVeg.mutate({ ...current, veg_home: v })} accessibilityLabel={VEG_HOME_CHOICE} />
              <Typography variant="caption" tone="muted">{VEG_HOME_NOTE}</Typography>
            </>
          ) : null}
        </View>

        {/* checkout build (0176): kept from the old choice, shown only while some remain, so they can be removed. */}
        {m?.never_substitute.length ? (
          <View style={styles.card}>
            <Typography variant="heading">Items never to replace</Typography>
            <Typography variant="caption" tone="muted">Saved before: the store now calls you before replacing anything.</Typography>
            {m.never_substitute.map((p) => (
              <View key={p.product_id} style={styles.row}>
                <Typography variant="label" style={{ flex: 1 }}>{p.name} <Typography variant="caption" tone="muted">· {p.unit_label}</Typography></Typography>
                <Button title="Remove" size="sm" variant="ghost" onPress={() => unpin.mutate(p.product_id)} />
              </View>
            ))}
          </View>
        ) : null}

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
