import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UpdateBanners, UpdateRequired, useAppUpdate } from "@/components/AppUpdate";
import { NetworkBar } from "@/components/NetworkBar";
import { OfferAlert } from "@/components/OfferAlert";
import { PermissionPrompt } from "@/components/PermissionPrompt";
import { registerForPush, useNotificationTaps } from "@/lib/push";
import { queryClient } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { isRider, useAuth } from "@/stores/auth";
import { useRider } from "@/stores/rider";

import "@/lib/location";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { colors: c } = useTheme();
  const status = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const userId = useAuth((s) => s.session?.user.id);
  const initialise = useAuth((s) => s.initialise);
  // "Please update": checked before login and whenever the app comes back to the foreground.
  const update = useAppUpdate("delivery");
  const online = useRider((s) => s.online);

  useEffect(() => initialise(), [initialise]);
  useEffect(() => {
    // New orders need notifications: asked kindly at login (why first); location waits for going online.
    if (userId && isRider(profile)) void registerForPush(userId, { ask: "auto" });
  }, [userId, profile]);
  useEffect(() => {
    if (status !== "loading" && update.checked) SplashScreen.hideAsync();
  }, [status, update.checked]);
  useNotificationTaps(status === "signed_in" && isRider(profile));

  if (status === "loading" || !update.checked) return null;
  if (update.need === "required" && update.status) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <UpdateRequired status={update.status} />
      </SafeAreaProvider>
    );
  }
  const rider = status === "signed_in" && isRider(profile);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        {/* Dark icons on the light screens; the dark-headed screens switch to light while focused (useLightStatusBar). */}
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.sunken } }}>
          <Stack.Protected guard={rider}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="order/[id]" />
            <Stack.Screen name="location-notice" />
            <Stack.Screen name="delete-account" />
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
        {rider ? <NetworkBar /> : null}
        {/* "An update is ready" (restart now), "A new version is available" (the download page) and Console's notice; never during a delivery. */}
        <UpdateBanners status={update.status} consoleNotice={update.need === "available"} rider={rider} />
        {/* Why the app asks for a permission, before Android's popup (lib/permissions.ts). */}
        <PermissionPrompt />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
