import { QueryClientProvider } from "@tanstack/react-query";
import { router, Stack, type ErrorBoundaryProps } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UpdateBanners, UpdateRequired, useAppUpdate } from "@/components/AppUpdate";
import { WakeListener } from "@/components/assistant/WakeListener";
import { OfflineBanner } from "@/components/OfflineBanner";
import { OpeningAnimation } from "@/components/OpeningAnimation";
import { PermissionPrompt } from "@/components/PermissionPrompt";
import { PrivacyNoticeGate } from "@/components/PrivacyNotice";
import { ScreenError } from "@/components/ScreenError";
import { useCartFollowsStore } from "@/lib/cartFollows";
import { takeLoginReturn } from "@/lib/login";
import { useOnlineWatch } from "@/lib/online";
import { registerForPush, useNotificationTaps } from "@/lib/push";
import { queryClient } from "@/lib/query";
import { ThemedStatusBar, ThemeProvider, useTheme } from "@/lib/theme";
import { capPhotoCache } from "@/lib/wipe";
import { useArrivalNote } from "@/lib/api/sources";
import { useAppearanceReady } from "@/stores/appearance";
import { useAuth } from "@/stores/auth";
import { restoreFirstList } from "@/stores/firstList";

SplashScreen.preventAutoHideAsync();
// Public photos saved on the phone: at most 250 MB (point 24).
capPhotoCache();

/** A screen that crashed: a friendly page with "Try again" instead of a blank or red screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemedStatusBar />
        <ScreenError error={error} retry={retry} />
      </ThemeProvider>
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
  // leftovers build: the first monthly list's answers, kept through a login the app was closed in.
  useEffect(() => void restoreFirstList(), []);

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
  // sources build (0190): a link's label and this app handed to the account once logged in.
  useArrivalNote();

  // The saved Light / Dark is read before the first screen shows (theme build).
  const themeReady = useAppearanceReady();
  const ready = status !== "loading" && update.checked && themeReady;
  useEffect(() => {
    // The opening animation hides the phone's still start screen at its first frame; this is for
    // when it does not play (an app reopened without a restart).
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  useNotificationTaps(status === "signed_in");

  // The opening animation (login build) lies over the app until it is ready, then folds away; it
  // stays in the same place in the tree so it is never restarted.
  return (
    <>
      <RootScreens ready={ready} update={update} status={status} />
      <OpeningAnimation ready={ready} />
    </>
  );
}

function RootScreens({ ready, update, status }: { ready: boolean; update: ReturnType<typeof useAppUpdate>; status: ReturnType<typeof useAuth.getState>["status"] }) {
  if (!ready) return null;
  if (update.need === "required" && update.status) {
    return (
      <SafeAreaProvider>
        <ThemeProvider>
          <ThemedStatusBar />
          <UpdateRequired status={update.status} />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          {/* The status bar follows the theme; screens with a green header switch to light icons while focused (useLightStatusBar). */}
          <ThemedStatusBar />
          <ThemedStack>
            {/* Explore without logging in: the shop, the cart and picking an area are open to visitors. */}
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="location" options={{ presentation: "modal" }} />
            <Stack.Screen name="cart" />
            <Stack.Screen name="search" options={{ animation: "fade" }} />
            <Stack.Screen name="product/[slug]" />
            <Stack.Screen name="category/[slug]" />
            {/* firstlist build (0149): the first monthly list's questions are open to visitors; Make my list asks for a login. */}
            <Stack.Screen name="monthly-list" />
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
              {/* notify build (0143): the smart monthly list (the month's message opens it). */}
              <Stack.Screen name="monthly" />
            </Stack.Protected>
            <Stack.Protected guard={status === "signed_out"}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>
            <Stack.Screen name="payment" />
          </ThemedStack>
          <OfflineBanner />
          {/* "An update is ready" (restart now), "A new version is available" (the download page) and Console's notice; never in checkout. */}
          <UpdateBanners status={update.status} consoleNotice={update.need === "available"} />
          {/* The wake phrase "Mira": only when the customer switched it on, and only while the app is on screen. */}
          {status === "signed_in" ? <WakeListener /> : null}
          {/* Why RATION asks for a permission, before Android's popup (lib/permissions.ts). */}
          <PermissionPrompt />
          {/* The privacy notice at first login (DPDP Act): once per version, "I agree" saves the time. */}
          {status === "signed_in" ? <PrivacyNoticeGate /> : null}
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** The screens' stack, its background the theme's page colour (no white flash between dark screens). */
function ThemedStack({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>{children}</Stack>;
}
