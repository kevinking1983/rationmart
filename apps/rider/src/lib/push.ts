import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance, AndroidNotificationVisibility } from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { Linking, Platform } from "react-native";

import { askPermission } from "@/lib/permissions";
import { supabase } from "@/lib/supabase";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Stores the Expo push token for the signed-in rider. Notifications are asked kindly
 * (lib/permissions.ts): the why screen first, Android's popup after Allow. At login (`auto`) a
 * "Not now" holds for a day and a blocked permission is left to the home screen's "Notifications
 * are off" box (PhoneChecks); without `ask` it only registers when already allowed. No-op on simulators.
 */
export const registerForPush = async (userId: string, opts: { ask?: "auto" | "tap" } = {}): Promise<void> => {
  if (!Device.isDevice) return;
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("orders", {
        name: "Order updates",
        importance: AndroidImportance.HIGH,
        // No `sound`: the channel then uses the phone's default notification sound.
        lightColor: "#D9A441",
      });
      // New orders given to the rider (notify-order sends them here): the loudest the phone allows,
      // shown on the lock screen, a long vibration, and through Do not disturb where permitted.
      await Notifications.setNotificationChannelAsync(NEW_ORDERS_CHANNEL, {
        name: "New orders",
        description: "An order is given to you: accept it within the time shown.",
        importance: AndroidImportance.MAX,
        vibrationPattern: [0, 800, 400, 800, 400, 800, 400, 800],
        enableVibrate: true,
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        bypassDnd: true,
        lightColor: "#D9A441",
      });
    }
    // Android shows its notifications popup only once the app has a channel: made above, before asking.
    const allowed = opts.ask
      ? (await askPermission("notifications", { auto: opts.ask === "auto", laterDays: 1 })) === "granted"
      : (await Notifications.getPermissionsAsync()).granted;
    if (!allowed) return;
    const { data: token } = await Notifications.getExpoPushTokenAsync();
    await supabase.from("push_tokens").upsert({ user_id: userId, token, platform: Platform.OS === "ios" ? "ios" : "android", updated_at: new Date().toISOString() });
    registeredToken = token;
  } catch (e) {
    // A build made on a computer without google-services.json has no Firebase: push is simply off there.
    if (/FirebaseApp is not initialized|Firebase Messaging/i.test(String(e))) return;
    console.warn("push registration failed", e);
  }
};

/**
 * "Turn on notifications" on the home screen: asks kindly, or "Open settings" when Android blocked
 * them; when they are allowed but the new-orders channel is off or silent, the phone's settings open.
 */
export const turnOnAlerts = async (userId: string | undefined): Promise<void> => {
  const answer = await askPermission("notifications");
  if (answer !== "granted") return;
  if (userId) await registerForPush(userId);
  if ((await alertsReachable()) === false) void Linking.openSettings();
};

/** The Android channel for new orders (the server's notify-order uses the same id). */
export const NEW_ORDERS_CHANNEL = "new_orders";

/**
 * Can new-order alerts reach the rider? false when notifications are off for the app, or the new
 * orders channel was turned off or made silent in the phone's settings. null on simulators.
 */
export const alertsReachable = async (): Promise<boolean | null> => {
  if (!Device.isDevice) return null;
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return false;
    if (Platform.OS === "android") {
      const channel = await Notifications.getNotificationChannelAsync(NEW_ORDERS_CHANNEL);
      if (channel && channel.importance < AndroidImportance.DEFAULT) return false;
    }
    return true;
  } catch {
    return null;
  }
};

/** This phone's push token once registered: logging out removes it, so delivery alerts stop. */
let registeredToken: string | null = null;

export const unregisterPush = async (): Promise<void> => {
  if (!registeredToken) return;
  const token = registeredToken;
  registeredToken = null;
  await Promise.resolve(supabase.from("push_tokens").delete().eq("token", token)).catch(() => undefined);
};

/** Opens the order a tapped "new delivery" or "ready for pickup" notification is about. */
export const useNotificationTaps = (enabled: boolean): void => {
  const response = Notifications.useLastNotificationResponse();
  // The last response stays the same until another notification is tapped: open each tap once
  // (not again after logging out and back in).
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !response) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    const data = response.notification.request.content.data as { order_id?: string };
    if (data.order_id) router.push({ pathname: "/order/[id]", params: { id: data.order_id } });
    void Notifications.clearLastNotificationResponseAsync?.().catch(() => undefined);
  }, [enabled, response]);
};
