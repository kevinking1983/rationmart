import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance, AndroidNotificationVisibility } from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";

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
 * Asks for permission (once) and stores the Expo push token for the signed-in user.
 * Safe to call on every app start; it is a no-op on simulators and when denied.
 */
export const registerForPush = async (userId: string): Promise<void> => {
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
    const existing = await Notifications.getPermissionsAsync();
    const status = existing.granted ? existing.status : (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return;
    const { data: token } = await Notifications.getExpoPushTokenAsync();
    await supabase.from("push_tokens").upsert({ user_id: userId, token, platform: Platform.OS === "ios" ? "ios" : "android", updated_at: new Date().toISOString() });
    registeredToken = token;
  } catch (e) {
    // A build made on a computer without google-services.json has no Firebase: push is simply off there.
    if (/FirebaseApp is not initialized|Firebase Messaging/i.test(String(e))) return;
    console.warn("push registration failed", e);
  }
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
