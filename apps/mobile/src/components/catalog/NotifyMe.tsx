import Ionicons from "@expo/vector-icons/Ionicons";
import { describeBrowseError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { preferencesApi } from "@/lib/api/preferences";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * "Notify me when back" on an out-of-stock product: one message when it is back at this store
 * (stock_alerts, 0054). Each tap counts in the unmet-demand report. The same list shows under
 * What RATION remembers.
 */
export function NotifyMe({ storeId, productId }: { storeId: string; productId: string }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id);
  const alerts = useQuery({ queryKey: ["stock-alerts", userId], queryFn: preferencesApi.stockAlerts, enabled: !!userId });
  const on = (alerts.data ?? []).some((a) => a.store_id === storeId && a.product_id === productId && !a.back_at);
  const toggle = useMutation({
    mutationFn: (next: boolean) => preferencesApi.stockAlert(storeId, productId, next),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["stock-alerts", userId] }),
  });
  if (!userId) return null;
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      {on ? (
        <View style={styles.row}>
          <Ionicons name="notifications" size={20} color={c.primaryInk} />
          <Typography variant="caption" style={{ flex: 1 }}>{word("catalog.weWillTellYou")}</Typography>
          <Button title={word("common.cancel")} size="sm" variant="ghost" loading={toggle.isPending} onPress={() => toggle.mutate(false)} />
        </View>
      ) : (
        <Button title={word("catalog.notifyMeWhenBack")} variant="secondary" fullWidth loading={toggle.isPending} onPress={() => toggle.mutate(true)} accessibilityHint={word("catalog.sendsYouOneMessage")} />
      )}
      {toggle.isError ? <Typography variant="caption" tone="danger">{describeBrowseError(toggle.error)}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginTop: spacing.sm, gap: spacing.xs },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: t.radius.card, backgroundColor: c.mint },
  }),
);
