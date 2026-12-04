import { DELIVERY_QUIET_PATHS, buildDownloadUrl, fetchPublishedBuild, isNewerBuild, isQuietPath, updateBanner, versionCodeOf, type InstalledBuild, type PublishedBuild, type UpdateBanner } from "@ration/api";
import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";
import { useQuery } from "@tanstack/react-query";
import { usePathname } from "expo-router";
import * as Updates from "expo-updates";
import { useEffect, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Screen, Typography } from "@/components/ui";
import { launchApi, riderApi, updateNeed, type AppStatus } from "@/lib/api";
import { env } from "@/lib/env";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";

/** This copy's version (app.json "version"; every build so far says 0.1.0). */
export const APP_VERSION = Constants.expoConfig?.version ?? null;

/**
 * This build's Android package and version code. Read from expo-application's native part, which
 * every build carries (expo-notifications needs it); an older or a development build without it
 * simply offers no new build.
 */
const nativeApp = requireOptionalNativeModule<{ applicationId?: string | null; nativeBuildVersion?: string | null }>("ExpoApplication");
const INSTALLED: InstalledBuild = { package: nativeApp?.applicationId ?? null, versionCode: versionCodeOf(nativeApp?.nativeBuildVersion) };

/**
 * release build (R66): what "Please update" compares, this build's number (its Android version code,
 * a new one for every store build), so one build can be singled out; the version text is the same
 * in every build. A build that cannot tell its number is never stopped.
 */
export const APP_BUILD = INSTALLED.versionCode;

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
      if (alive) setUpdate((u) => (status ? { checked: true, status, need: updateNeed(status, APP_BUILD) } : { ...u, checked: true }));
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
  const styles = useStyles();
  return (
    <Screen edges={["top", "bottom"]} style={styles.required}>
      <Typography variant="title" center>Please update</Typography>
      <Typography tone="muted" center>{status.message ?? "This version of the app no longer works. Update it to carry on."}</Typography>
      {status.update_url ? <Button title="Update" size="lg" fullWidth onPress={() => openUpdate(status)} style={styles.update} /> : null}
      {APP_BUILD ? <Typography variant="caption" tone="muted" center>You have build {APP_BUILD}{APP_VERSION ? ` (version ${APP_VERSION})` : ""}.</Typography> : null}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// "Update" in the app (apps build): a downloaded code update and a newer build on the website
// ---------------------------------------------------------------------------

/**
 * Builds from the Play Store (build profile "play", its own update channel) are updated by the Play
 * Store only: Google's rules forbid an app from updating itself any other way, so only the website's
 * APK offers the website's new build.
 */
const FROM_WEBSITE = Platform.OS === "android" && Updates.channel !== "play" && !!env.siteUrl;

/** How often coming back to the app checks again (opening the app always checks). */
const RECHECK_MS = 30 * 60_000;

/**
 * True once a code update over the air has finished downloading. The app looks for one when it
 * opens (expo-updates does that by itself) and again when it comes back to the foreground after a
 * while, so an app left open for days still gets it.
 */
function useRestartReady(): boolean {
  const { isUpdatePending } = Updates.useUpdates();
  useEffect(() => {
    if (!Updates.isEnabled) return;
    let last = Date.now();
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active" || Date.now() - last < RECHECK_MS) return;
      last = Date.now();
      void (async () => {
        try {
          if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync();
        } catch {
          // No internet or no update service: the next open tries again.
        }
      })();
    });
    return () => sub.remove();
  }, []);
  return Updates.isEnabled && isUpdatePending;
}

/** The download page's build of this app when it is newer than this one, else null. */
function useNewBuild(): PublishedBuild | null {
  const [build, setBuild] = useState<PublishedBuild | null>(null);
  useEffect(() => {
    if (!FROM_WEBSITE) return;
    let alive = true;
    let last = 0;
    const check = async () => {
      last = Date.now();
      const published = await fetchPublishedBuild(env.siteUrl, "delivery");
      if (alive) setBuild(isNewerBuild(published, INSTALLED) ? published : null);
    };
    void check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && Date.now() - last >= RECHECK_MS) void check();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return build;
}

const openUrl = (url: string | null) => {
  if (url) void Linking.openURL(url).catch(() => undefined);
};

/**
 * The update notices, one at a time and never while a delivery is in progress (an order accepted
 * and not yet delivered, or an order's screen open): "An update is ready"
 * (a downloaded code update: Restart now), "A new version is available" (a newer APK on the
 * download page: Update opens it), and Console's "A new version is ready". Each one closes with
 * Not now and comes back at the next start.
 */
export function UpdateBanners({ status, consoleNotice, rider }: { status: AppStatus | null; consoleNotice: boolean; rider: boolean }) {
  const styles = useStyles();
  const { space } = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  // The same list the home screen shows (shared cache). Until it has answered, a rider counts as delivering.
  const active = useQuery({ queryKey: queryKeys.active, queryFn: riderApi.myActive, enabled: rider, refetchInterval: 60_000 });
  const delivering = rider && (active.data ? active.data.length > 0 : true);
  const restartReady = useRestartReady();
  const newBuild = useNewBuild();
  const [closed, setClosed] = useState<ReadonlySet<Exclude<UpdateBanner, null>>>(new Set());
  const [restarting, setRestarting] = useState(false);
  const banner = updateBanner({ restartReady, newBuild: !!newBuild, consoleNotice: consoleNotice && !!status, quiet: delivering || isQuietPath(pathname, DELIVERY_QUIET_PATHS), closed });
  if (!banner) return null;
  const close = () => setClosed((c) => new Set([...c, banner]));
  const restart = async () => {
    setRestarting(true);
    try {
      await Updates.reloadAsync();
    } catch {
      setRestarting(false);
    }
  };
  const content =
    banner === "restart"
      ? { title: "An update is ready", caption: "Restart the app to use it. It takes a moment.", action: "Restart now", onPress: () => void restart() }
      : banner === "download" && newBuild
        ? { title: "A new version is available", caption: "Download it and install it over this app. Your login and deliveries stay.", action: "Update", onPress: () => openUrl(buildDownloadUrl(env.siteUrl, newBuild)) }
        : { title: "A new version is ready", caption: status?.message ?? null, action: status?.update_url ? "Update" : null, onPress: () => openUrl(status?.update_url ?? null) };
  return (
    <View style={[styles.notice, { top: insets.top + space.sm }]} accessibilityLiveRegion="polite">
      <Typography variant="label" weight="heavy">{content.title}</Typography>
      {content.caption ? <Typography variant="caption" tone="muted">{content.caption}</Typography> : null}
      <View style={styles.row}>
        <Button title="Not now" variant="ghost" size="sm" onPress={close} disabled={restarting} />
        {content.action ? <Button title={content.action} variant="primary" size="sm" onPress={content.onPress} loading={restarting} /> : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    required: { flexGrow: 1, justifyContent: "center", gap: t.space.md, padding: t.space.xxl },
    update: { marginTop: t.space.lg },
    notice: {
      position: "absolute",
      left: t.space.gutter,
      right: t.space.gutter,
      backgroundColor: c.card,
      borderRadius: t.radius.box,
      borderWidth: 1,
      borderColor: c.line,
      padding: t.space.md,
      gap: t.space.xs,
      shadowColor: c.shadow,
      shadowOpacity: 0.12,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 4,
    },
    row: { flexDirection: "row", justifyContent: "flex-end", gap: t.space.sm },
  }),
);
