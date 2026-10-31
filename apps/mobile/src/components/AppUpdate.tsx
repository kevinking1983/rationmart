import Constants from "expo-constants";
import { useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, shadow, spacing } from "@/constants/theme";
import { launchApi, updateNeed, type AppStatus } from "@/lib/api/launch";

/** This copy's version (app.json "version"). */
export const APP_VERSION = Constants.expoConfig?.version ?? null;

interface Update {
  /** False until the first check answered (or gave up), so the login screen never shows before it. */
  checked: boolean;
  need: "required" | "available" | null;
  status: AppStatus | null;
}

/**
 * Checks the app's version settings (app_status) when the app starts and whenever it comes back
 * to the foreground. Without an answer (no internet) the app carries on as it is.
 */
export function useAppUpdate(app: AppStatus["app"]): Update {
  const [update, setUpdate] = useState<Update>({ checked: false, need: null, status: null });
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const status = await launchApi.appStatus(app);
      if (alive) setUpdate((u) => (status ? { checked: true, status, need: updateNeed(status, APP_VERSION) } : { ...u, checked: true }));
    };
    void check();
    // A slow network never holds the app at the splash screen.
    const late = setTimeout(() => alive && setUpdate((u) => (u.checked ? u : { ...u, checked: true })), 4000);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void check();
    });
    return () => {
      alive = false;
      clearTimeout(late);
      sub.remove();
    };
  }, [app]);
  return update;
}

const openUpdate = (status: AppStatus) => {
  if (status.update_url) void Linking.openURL(status.update_url).catch(() => undefined);
};

/** Below the lowest allowed version: the app cannot be used until it is updated. */
export function UpdateRequired({ status }: { status: AppStatus }) {
  return (
    <Screen edges={["top", "bottom"]} style={styles.required}>
      <Typography variant="title" center>Please update</Typography>
      <Typography tone="muted" center>{status.message ?? "This version of the app no longer works. Update it to carry on."}</Typography>
      {status.update_url ? <Button title="Update" variant="accent" size="lg" fullWidth onPress={() => openUpdate(status)} style={{ marginTop: spacing.lg }} /> : null}
      {APP_VERSION ? <Typography variant="caption" tone="muted" center>You have version {APP_VERSION}.</Typography> : null}
    </Screen>
  );
}

/** Below the latest version: a notice the person can close (it comes back on the next start). */
export function UpdateNotice({ status }: { status: AppStatus }) {
  const insets = useSafeAreaInsets();
  const [closed, setClosed] = useState<string | null>(null);
  if (closed === status.latest_version) return null;
  return (
    <View style={[styles.notice, { top: insets.top + spacing.sm }]} accessibilityLiveRegion="polite">
      <Typography variant="label" weight="semibold">A new version is ready</Typography>
      {status.message ? <Typography variant="caption" tone="muted">{status.message}</Typography> : null}
      <View style={styles.row}>
        <Button title="Not now" variant="ghost" size="sm" onPress={() => setClosed(status.latest_version)} />
        {status.update_url ? <Button title="Update" variant="primary" size="sm" onPress={() => openUpdate(status)} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  required: { flexGrow: 1, justifyContent: "center", gap: spacing.md, padding: spacing.xxl },
  notice: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
    ...shadow.card,
  },
  row: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm },
});
