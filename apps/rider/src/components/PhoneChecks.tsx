import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useMocked } from "@/lib/location";
import { alertsReachable, turnOnAlerts } from "@/lib/push";
import { useAuth } from "@/stores/auth";

const BATTERY_KEY = "ration-rider-battery-asked";

/** Opens Android's battery optimisation list (where "Unrestricted" or "Don't optimise" is chosen), else the app's settings. */
export const openBatterySettings = () => {
  if (Platform.OS !== "android") return void Linking.openSettings();
  void Linking.sendIntent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS").catch(() => Linking.openSettings());
};

/**
 * What can keep new orders from reaching the rider, checked whenever the app comes back: alerts
 * switched off, battery optimisation (asked once; Android stops apps it "optimises" while the
 * phone is locked) and a fake-location app.
 */
export function PhoneChecks({ online }: { online: boolean }) {
  const [alerts, setAlerts] = useState<boolean | null>(null);
  const [battery, setBattery] = useState(false);
  const mocked = useMocked((s) => s.mocked);
  const userId = useAuth((s) => s.session?.user.id);
  const check = useCallback(() => void alertsReachable().then(setAlerts), []);
  useEffect(() => {
    check();
    void AsyncStorage.getItem(BATTERY_KEY).then((v) => setBattery(Platform.OS === "android" && v !== "done"), () => undefined);
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => sub.remove();
  }, [check]);
  const batteryDone = () => {
    setBattery(false);
    void AsyncStorage.setItem(BATTERY_KEY, "done").catch(() => undefined);
  };
  if (alerts !== false && !(battery && online) && !mocked) return null;
  return (
    <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
      {alerts === false ? (
        <View style={[styles.box, { backgroundColor: colors.dangerTint }]} accessibilityLiveRegion="polite">
          <Typography variant="label" weight="semibold" tone="danger">Notifications are off</Typography>
          <Typography variant="caption" tone="danger">You will miss new orders with the app closed. Turn on notifications for RationMart Delivery, with sound.</Typography>
          <Button title="Turn on notifications" size="sm" variant="secondary" onPress={() => void turnOnAlerts(userId).then(check)} />
        </View>
      ) : null}
      {mocked ? (
        <View style={[styles.box, { backgroundColor: colors.dangerTint }]} accessibilityLiveRegion="polite">
          <Typography variant="label" weight="semibold" tone="danger">Turn off fake-location apps</Typography>
          <Typography variant="caption" tone="danger">
            Your phone says your position is being faked (a mock-location app, or developer options). Turn it off. Arrived, Delivered and other door steps on a faked position are checked by RationMart.
          </Typography>
        </View>
      ) : null}
      {battery && online ? (
        <View style={[styles.box, { backgroundColor: colors.accentTint }]}>
          <Typography variant="label" weight="semibold">Get orders with the phone locked</Typography>
          <Typography variant="caption" tone="muted">
            Android may stop RationMart Delivery to save battery. In the list that opens, find RationMart Delivery and choose Unrestricted (or Don&apos;t optimise).
          </Typography>
          <View style={styles.row}>
            <Button title="Open battery settings" size="sm" variant="secondary" onPress={openBatterySettings} style={{ flex: 1 }} />
            <Button title="Done" size="sm" variant="ghost" onPress={batteryDone} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: spacing.md, gap: spacing.xs, borderRadius: radius.md },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center", marginTop: spacing.xs },
});
