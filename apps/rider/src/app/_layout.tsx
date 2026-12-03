import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UpdateBanners, UpdateRequired, useAppUpdate } from "@/components/AppUpdate";
import { NetworkBar } from "@/components/NetworkBar";
import { OfferAlert } from "@/components/OfferAlert";
import { OnTheWayPace } from "@/components/OnTheWayPace";
import { OpeningAnimation } from "@/components/OpeningAnimation";
import { PermissionPrompt } from "@/components/PermissionPrompt";
import { registerForPush, useNotificationTaps } from "@/lib/push";
import { queryClient } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { isRider, useAuth } from "@/stores/auth";
import { useRider } from "@/stores/rider";

import "@/lib/location";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const status = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const userId = useAuth((s) => s.session?.user.id);
  const initialise = useAuth((s) => s.initialise);
  // "Please update": checked before login and whenever the app comes back to the foreground.
  const update = useAppUpdate("delivery");

  useEffect(() => initialise(), [initialise]);
  const ready = status !== "loading" && update.checked;
  useEffect(() => {
    // New orders need notifications: asked kindly at login (why first); location waits for going online.
    // Once the app is on: before that the "why" screen (PermissionPrompt) is not mounted yet, and
    // Android's popup came straight over the opening animation.
    if (ready && userId && isRider(profile)) void registerForPush(userId, { ask: "auto" });
  }, [ready, userId, profile]);
  useEffect(() => {
    // The opening animation hides the phone's start screen once its first frame shows; this is the
    // fallback, so the start screen can never stay up once the app is ready.
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  // Only once the app (its screens) is on: a tap handled before that went nowhere and was not tried
  // again, so a partner opening a "New order" push from a closed app landed on the home screen.
  useNotificationTaps(ready && !(update.need === "required" && update.status) && status === "signed_in" && isRider(profile));

  return (
    <SafeAreaProvider>
      {ready ? <App update={update} /> : null}
      {/* Over everything on a fresh open; it goes as soon as the app is ready (or on a tap). */}
      <OpeningAnimation key="opening" ready={ready} />
    </SafeAreaProvider>
  );
}

/** The app itself, once login and the update check are ready. */
function App({ update }: { update: ReturnType<typeof useAppUpdate> }) {
  const { colors: c } = useTheme();
  const status = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const online = useRider((s) => s.online);
  if (update.need === "required" && update.status) {
    return (
      <>
        <StatusBar style="dark" />
        <UpdateRequired status={update.status} />
      </>
    );
  }
  const rider = status === "signed_in" && isRider(profile);

  return (
    <>
      <QueryClientProvider client={queryClient}>
        {/* Dark icons on the light screens; the dark-headed screens switch to light while focused (useLightStatusBar). */}
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.sunken } }}>
          <Stack.Protected guard={rider}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="order/[id]" />
            <Stack.Screen name="location-notice" />
            <Stack.Screen name="delete-account" />
            {/* morning build (0144): a morning round's doors and the photo at each. */}
            <Stack.Screen name="morning" />
            <Stack.Screen name="morning-photo" />
          </Stack.Protected>
          <Stack.Protected guard={status === "signed_in" && !rider}>
            <Stack.Screen name="not-partner" />
          </Stack.Protected>
          <Stack.Protected guard={status === "signed_out"}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          {/* The delivery partners' terms and privacy notice: also before logging in. */}
          <Stack.Screen name="legal" />
        </Stack>
        {rider ? <OfferAlert online={online} /> : null}
        {/* livemap: the position every 10 seconds while an order is on the way. */}
        {rider ? <OnTheWayPace /> : null}
        {rider ? <NetworkBar /> : null}
        {/* "An update is ready" (restart now), "A new version is available" (the download page) and Console's notice; never during a delivery. */}
        <UpdateBanners status={update.status} consoleNotice={update.need === "available"} rider={rider} />
        {/* Why the app asks for a permission, before Android's popup (lib/permissions.ts). */}
        <PermissionPrompt />
      </QueryClientProvider>
    </>
  );
}
