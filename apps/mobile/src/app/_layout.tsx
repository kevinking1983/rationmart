import { QueryClientProvider } from "@tanstack/react-query";
import { router, Stack, type ErrorBoundaryProps } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UpdateBanners, UpdateRequired, useAppUpdate } from "@/components/AppUpdate";
import { WakeListener } from "@/components/assistant/WakeListener";
import { OfflineBanner } from "@/components/OfflineBanner";
import { PermissionPrompt } from "@/components/PermissionPrompt";
import { PrivacyNoticeGate } from "@/components/PrivacyNotice";
import { ScreenError } from "@/components/ScreenError";
import { colors } from "@/constants/theme";
import { useCartFollowsStore } from "@/lib/cartFollows";
import { takeLoginReturn } from "@/lib/login";
import { useOnlineWatch } from "@/lib/online";
import { registerForPush, useNotificationTaps } from "@/lib/push";
import { queryClient } from "@/lib/query";
import { useAuth } from "@/stores/auth";

SplashScreen.preventAutoHideAsync();

/** A screen that crashed: a friendly page with "Try again" instead of a blank or red screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <ScreenError error={error} retry={retry} />
    </SafeAreaProvider>
  );
}

export default function RootLayout() {
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id);
  const initialise = useAuth((s) => s.initialise);
  // "Please update": checked before login and whenever the app comes back to the foreground.
  const update = useAppUpdate("customer");

  useEffect(() => initialise(), [initialise]);

  // Registers this phone when notifications are already allowed; asking waits for the first order
  // (order/[id].tsx) or Account > Turn on notifications: never every permission on first open.
  useEffect(() => {
    if (userId) void registerForPush(userId);
  }, [userId]);

  // Login asked while exploring (lib/login.ts): the login screens close by themselves when the
  // guard below turns (back to where the visitor was); then go on to what they asked for.
  const wasStatus = useRef(status);
  useEffect(() => {
    const before = wasStatus.current;
    wasStatus.current = status;
    if (before !== "signed_out" || status !== "signed_in") return;
    // What a visitor loaded (AI switches, payment options, invite status) is asked again as the customer.
    void queryClient.invalidateQueries();
    const next = takeLoginReturn();
    if (!next) return;
    const t = setTimeout(() => router.push(next), 0);
    return () => clearTimeout(t);
  }, [status]);
  // No internet: a banner, and queries wait instead of failing (lib/online.ts).
  useOnlineWatch();
  // Before a location the cart holds the default list's prices; once set, it moves to the store (0098).
  useCartFollowsStore();

  useEffect(() => {
    if (status !== "loading" && update.checked) SplashScreen.hideAsync();
  }, [status, update.checked]);
  useNotificationTaps(status === "signed_in");

  if (status === "loading" || !update.checked) return null;
  if (update.need === "required" && update.status) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <UpdateRequired status={update.status} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        {/* Dark icons on the light screens; the dark-headed screens switch to light while focused (useLightStatusBar). */}
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
          {/* Explore without logging in: the shop, the cart and picking an area are open to visitors. */}
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="location" options={{ presentation: "modal" }} />
          <Stack.Screen name="cart" />
          <Stack.Screen name="search" options={{ animation: "fade" }} />
          <Stack.Screen name="product/[slug]" />
          <Stack.Screen name="category/[slug]" />
          {/* The account's own stack opens its contact and legal pages to visitors and guards the rest. */}
          <Stack.Screen name="account" />
          {/* Screens that need an account (lib/login.ts asks first), so logging out or an expired session closes them all. */}
          <Stack.Protected guard={status === "signed_in"}>
            <Stack.Screen name="order/[id]" />
            <Stack.Screen name="help/new" />
            <Stack.Screen name="help/[id]" />
            <Stack.Screen name="photo-order" />
            <Stack.Screen name="list" />
            <Stack.Screen name="assistant" />
            <Stack.Screen name="buy-again" />
          </Stack.Protected>
          <Stack.Protected guard={status === "signed_out"}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          <Stack.Screen name="payment" />
        </Stack>
        <OfflineBanner />
        {/* "An update is ready" (restart now), "A new version is available" (the download page) and Console's notice; never in checkout. */}
        <UpdateBanners status={update.status} consoleNotice={update.need === "available"} />
        {/* "Hey RATION": only when the customer switched it on, and only while the app is on screen. */}
        {status === "signed_in" ? <WakeListener /> : null}
        {/* Why RATION asks for a permission, before Android's popup (lib/permissions.ts). */}
        <PermissionPrompt />
        {/* The privacy notice at first login (DPDP Act): once per version, "I agree" saves the time. */}
        {status === "signed_in" ? <PrivacyNoticeGate /> : null}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
