import Ionicons from "@expo/vector-icons/Ionicons";
import { describeBrowseError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { OpenWaitlistForm } from "@/components/location/OpenWaitlist";
import { Button, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { browseApi } from "@/lib/api/browse";
import { useAuth } from "@/stores/auth";

/**
 * "We don't deliver here yet": the customer can ask for one message when we do. Saved with their
 * consent (the tick), kept up to 12 months, then deleted; "Remove me" deletes it at once.
 */
export function AreaWaitlist({ at }: { at: { lat: number; lng: number; label?: string; pincode?: string } }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id);
  const [consent, setConsent] = useState(false);
  const key = ["area-waitlist", userId, at.lat.toFixed(3), at.lng.toFixed(3)];
  const joined = useQuery({ queryKey: key, queryFn: () => browseApi.areaWaitlist.joined(at.lat, at.lng), enabled: !!userId });
  const join = useMutation({
    mutationFn: () => browseApi.areaWaitlist.join({ lat: at.lat, lng: at.lng, area: at.label ?? null, pincode: at.pincode ?? null }, consent),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["area-waitlist", userId] }),
  });
  const leave = useMutation({
    mutationFn: browseApi.areaWaitlist.leave,
    onSuccess: () => { setConsent(false); void qc.invalidateQueries({ queryKey: ["area-waitlist", userId] }); },
  });
  // waitlist build: without a login, the waitlist without a login (name, phone and area; no SMS).
  if (!userId) return <OpenWaitlistForm at={at} />;
  if (joined.data) {
    return (
      <View style={styles.box} accessibilityLiveRegion="polite">
        <View style={styles.row}>
          <Ionicons name="notifications" size={20} color={c.primaryInk} />
          <Typography variant="caption" style={{ flex: 1 }}>You are on the list. We will message you once when we deliver here.</Typography>
        </View>
        <Button title="Remove me" size="sm" variant="ghost" loading={leave.isPending} onPress={() => leave.mutate()} accessibilityHint="Deletes every place you asked us about" />
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <Pressable onPress={() => setConsent(!consent)} style={styles.row} accessibilityRole="checkbox" accessibilityState={{ checked: consent }}>
        <Ionicons name={consent ? "checkbox" : "square-outline"} size={22} color={consent ? c.primaryInk : c.muted} />
        <Typography variant="caption" style={{ flex: 1 }}>
          Message me once when RationMart delivers here. We keep this place with your account for up to 12 months, then delete it.
        </Typography>
      </Pressable>
      <Button title="Tell me when you deliver here" size="sm" variant="secondary" disabled={!consent} loading={join.isPending} onPress={() => join.mutate()} />
      {join.isError ? <Typography variant="caption" tone="danger">{describeBrowseError(join.error)}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { gap: spacing.sm, marginTop: spacing.sm, padding: spacing.sm, borderRadius: radius.md, backgroundColor: c.card },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  }),
);
