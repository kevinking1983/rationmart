import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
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
        sound: "default",
        lightColor: "#D9A441",
      });
    }
    const existing = await Notifications.getPermissionsAsync();
    const status = existing.granted ? existing.status : (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return;
    const { data: token } = await Notifications.getExpoPushTokenAsync();
    await supabase.from("push_tokens").upsert({ user_id: userId, token, platform: Platform.OS === "ios" ? "ios" : "android", updated_at: new Date().toISOString() });
  } catch (e) {
    console.warn("push registration failed", e);
  }
};

/**
 * Opens what a tapped notification is about: a support reply opens the help request, an order
 * update opens the order. Also handles the tap that launched the app.
 */
export const useNotificationTaps = (enabled: boolean): void => {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!enabled || !response) return;
    const data = response.notification.request.content.data as { ticket_id?: string; order_id?: string };
    if (data.ticket_id) router.push({ pathname: "/help/[id]", params: { id: data.ticket_id } });
    else if (data.order_id) router.push({ pathname: "/order/[id]", params: { id: data.order_id } });
  }, [enabled, response]);
};
