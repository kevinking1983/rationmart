import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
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
    }
    const existing = await Notifications.getPermissionsAsync();
    const status = existing.granted ? existing.status : (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return;
    const { data: token } = await Notifications.getExpoPushTokenAsync();
    registeredToken = token;
    await supabase.from("push_tokens").upsert({ user_id: userId, token, platform: Platform.OS === "ios" ? "ios" : "android", updated_at: new Date().toISOString() });
  } catch (e) {
    // A build made on a computer without google-services.json has no Firebase: push is simply off there.
    if (/FirebaseApp is not initialized|Firebase Messaging/i.test(String(e))) return;
    console.warn("push registration failed", e);
  }
};

/** This phone's push token once registered: logging out removes it, so the next person on the phone does not get the previous person's alerts. */
let registeredToken: string | null = null;

export const unregisterPush = async (): Promise<void> => {
  if (!registeredToken) return;
  const token = registeredToken;
  registeredToken = null;
  await Promise.resolve(supabase.from("push_tokens").delete().eq("token", token)).catch(() => undefined);
};

/**
 * Opens what a tapped notification is about: a support reply opens the help request, an order
 * update opens the order. Also handles the tap that launched the app.
 */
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
    const data = response.notification.request.content.data as { ticket_id?: string; order_id?: string };
    if (data.ticket_id) router.push({ pathname: "/help/[id]", params: { id: data.ticket_id } });
    else if (data.order_id) router.push({ pathname: "/order/[id]", params: { id: data.order_id } });
    void Notifications.clearLastNotificationResponseAsync?.().catch(() => undefined);
  }, [enabled, response]);
};
