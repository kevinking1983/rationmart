import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UpdateNotice, UpdateRequired, useAppUpdate } from "@/components/AppUpdate";
import { WakeListener } from "@/components/assistant/WakeListener";
import { colors } from "@/constants/theme";
import { registerForPush, useNotificationTaps } from "@/lib/push";
import { queryClient } from "@/lib/query";
import { useAuth } from "@/stores/auth";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id);
  const initialise = useAuth((s) => s.initialise);
  // "Please update": checked before login and whenever the app comes back to the foreground.
  const update = useAppUpdate("customer");

  useEffect(() => initialise(), [initialise]);

  useEffect(() => {
    if (userId) void registerForPush(userId);
  }, [userId]);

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
          {/* Every signed-in screen is listed here, so logging out (or an expired session) closes them all. */}
          <Stack.Protected guard={status === "signed_in"}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="location" options={{ presentation: "modal" }} />
            <Stack.Screen name="cart" />
            <Stack.Screen name="search" options={{ animation: "fade" }} />
            <Stack.Screen name="product/[slug]" />
            <Stack.Screen name="category/[slug]" />
            <Stack.Screen name="order/[id]" />
            <Stack.Screen name="help/new" />
            <Stack.Screen name="help/[id]" />
            <Stack.Screen name="account" />
            <Stack.Screen name="photo-order" />
            <Stack.Screen name="list" />
            <Stack.Screen name="assistant" />
          </Stack.Protected>
          <Stack.Protected guard={status === "signed_out"}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          <Stack.Screen name="payment" />
        </Stack>
        {update.need === "available" && update.status ? <UpdateNotice status={update.status} /> : null}
        {/* "Hey RATION": only when the customer switched it on, and only while the app is on screen. */}
        {status === "signed_in" ? <WakeListener /> : null}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
