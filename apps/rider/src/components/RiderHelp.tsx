import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { doorApi } from "@/lib/api";
import { currentPosition } from "@/lib/location";
import { openUrl } from "@/lib/maps";

/** A tel: link: Indian mobiles get +91, short numbers (112) stay as they are. */
const telOf = (digits: string) => `tel:${digits.length === 12 && digits.startsWith("91") ? `+${digits}` : digits}`;

/**
 * Help while delivering (owner's point 77): call the order's store, call support, and an emergency
 * button held down for a second. Emergency records an alert for the admins in the Console (the
 * rider, the order, the live location, the time) and dials the emergency number at the same time:
 * the call never waits for the network.
 */
export function RiderHelp({ orderId }: { orderId?: string | null }) {
  const help = useQuery({ queryKey: ["rider-help", orderId ?? "current"], queryFn: () => doorApi.rider.help(orderId ?? null), staleTime: 5 * 60_000 });
  const [sent, setSent] = useState<"sending" | "sent" | "failed" | null>(null);
  const [hint, setHint] = useState(false);
  const h = help.data;
  const emergencyNumber = h?.emergency_phone ?? "112";

  const emergency = () => {
    setHint(false);
    setSent("sending");
    // The alert goes at once with the last location the server has, then again with a fresh fix.
    const order = orderId ?? h?.order_id ?? null;
    void doorApi.rider
      .sos(order, null)
      .then(async () => {
        setSent("sent");
        const pos = await currentPosition().catch(() => null);
        if (pos) await doorApi.rider.sos(order, pos).catch(() => undefined);
      })
      .catch(() => setSent("failed"));
    openUrl(telOf(emergencyNumber));
  };

  return (
    <View style={styles.card}>
      <Typography variant="heading">Need help?</Typography>
      <View style={styles.row}>
        <Button
          title="Call store"
          size="sm"
          variant="secondary"
          left={<Ionicons name="storefront-outline" size={16} color={colors.primary} />}
          disabled={!h?.store_phone}
          onPress={() => h?.store_phone && openUrl(telOf(h.store_phone))}
          accessibilityLabel={h?.store_phone ? `Call ${h.store_name ?? "the store"}` : "No store number for this order"}
          style={{ flex: 1 }}
        />
        <Button
          title="Call support"
          size="sm"
          variant="secondary"
          left={<Ionicons name="headset-outline" size={16} color={colors.primary} />}
          disabled={!h?.support_phone}
          onPress={() => h?.support_phone && openUrl(telOf(h.support_phone))}
          style={{ flex: 1 }}
        />
      </View>
      <Button
        title="Emergency: hold to call"
        variant="danger"
        fullWidth
        left={<Ionicons name="warning" size={18} color={colors.surface} />}
        haptic={false}
        onPress={() => setHint(true)}
        onLongPress={emergency}
        delayLongPress={800}
        accessibilityLabel={`Emergency. Hold to call ${emergencyNumber} and alert RationMart's admins with your location`}
      />
      {hint ? <Typography variant="caption" tone="danger">Hold the button for a second to call {emergencyNumber}. RationMart&apos;s admins are alerted with your location.</Typography> : null}
      {sent === "sending" ? <Typography variant="caption" tone="muted">Alerting RationMart…</Typography> : null}
      {sent === "sent" ? <Typography variant="caption" tone="success">RationMart&apos;s admins have your alert and location.</Typography> : null}
      {sent === "failed" ? <Typography variant="caption" tone="danger">The alert did not go through (no internet?). Call support when you can.</Typography> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm },
});
