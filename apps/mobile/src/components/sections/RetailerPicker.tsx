import Ionicons from "@expo/vector-icons/Ionicons";
import { reopenLabel } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { NotHereYet } from "@/components/b2b/NotHereYet";
import { Button, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { b2bApi } from "@/lib/api/b2b";
import { queryKeys } from "@/lib/query";
import { useLocation } from "@/stores/location";
import { formatInr } from "@ration/shared";
import { makeStyles, useTheme } from "@/lib/theme";

const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

/** B2B: wholesale shops delivering to the address. Choosing one opens its catalogue. */
export function RetailerPicker() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const location = useLocation((s) => s.location);
  const choose = useLocation((s) => s.chooseRetailer);
  const retailers = useQuery({
    queryKey: queryKeys.retailers(location?.lat ?? 0, location?.lng ?? 0),
    queryFn: () => b2bApi.retailers(location!.lat, location!.lng),
    enabled: !!location,
  });
  if (retailers.isLoading) return <ActivityIndicator color={c.primaryInk} style={{ marginTop: spacing.xxxl }} />;
  const list = retailers.data ?? [];
  // b2border (0151): none delivers here: Tell me when, on the area's business list.
  if (retailers.isSuccess && list.length === 0) return <NotHereYet />;
  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={retailers.isFetching} onRefresh={() => { void retailers.refetch(); }} tintColor={c.primaryInk} />}
    >
      <Typography variant="title">Wholesale shops near you</Typography>
      <Typography tone="muted">Order in bulk for your shop, office or kitchen. A shop with its stock on RationMart accepts your order at once; others confirm stock first, and you pay after they confirm.</Typography>
      {list.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="storefront-outline" size={40} color={c.mintInk} />
          <Typography tone="muted" center>No B2B shops deliver to this address yet.</Typography>
        </View>
      ) : (
        list.map((r) => (
          <View key={r.id} style={styles.card}>
            <View style={styles.top}>
              <View style={{ flex: 1 }}>
                <Typography variant="heading">{r.name}</Typography>
                <Typography variant="caption" tone="muted">{r.address} · {km(r.distance_m)}</Typography>
              </View>
              {/* Offline while ordering is closed (launch event): people still browse the shop. */}
              {r.is_open ? null : (
                <View style={styles.closed}>
                  <Typography variant="caption" tone="danger" weight="semibold">Offline</Typography>
                </View>
              )}
            </View>
            {/* The shop's own pause or holiday: when it takes orders again (0095). */}
            {r.open_state === "closed_now" && r.reopens_at ? <Typography variant="caption" tone="danger" weight="semibold">{reopenLabel(r.reopens_at)}</Typography> : null}
            <Typography variant="caption" tone="muted">
              Minimum order {formatInr(r.min_order_amount)} · delivery {r.delivery_fee ? formatInr(r.delivery_fee) : "free"}
              {r.free_delivery_above && r.delivery_fee ? ` (free above ${formatInr(r.free_delivery_above)})` : ""} · {r.delivery_mode === "self" ? "delivered by the shop" : "delivered by RationMart"}
            </Typography>
            <Button title="Shop here" size="sm" fullWidth onPress={() => choose(r)} />
          </View>
        ))
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { padding: spacing.lg, paddingBottom: 120, gap: spacing.md },
    empty: { alignItems: "center", gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.sunken },
    card: { backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, padding: spacing.md, gap: spacing.sm },
    top: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
    closed: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.dangerTint },
  }),
);
