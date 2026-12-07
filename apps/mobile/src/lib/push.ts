import { isNotifierData, notifierRoute, notifierSection } from "@ration/api";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import { messagesApi } from "@/lib/api/myAccount";
import { notifierApi } from "@/lib/api/notifier";
import { askPermission } from "@/lib/permissions";
import { supabase } from "@/lib/supabase";
import { useLocation } from "@/stores/location";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Android shows its notifications popup only once the app has a channel: made before asking. */
const makeChannels = async (): Promise<void> => {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("orders", {
    name: "Order updates",
    importance: AndroidImportance.HIGH,
    // No `sound`: the channel then uses the phone's default notification sound.
    lightColor: "#D9A441",
  });
  // notify build (0143): reminders we start (store news, the morning, the month...) on their own
  // channel at normal importance, so the phone's settings can switch them off apart from order
  // updates. Made in JavaScript, so it reaches phones over the air.
  await Notifications.setNotificationChannelAsync("news", {
    name: "Store news and ideas",
    importance: AndroidImportance.DEFAULT,
  });
};

/**
 * waitlist build (0175, review point 132): the token for the one "We're now open" when a store opens near
 * the spot a visitor joined the list for (no login). Asked kindly when they press Join (the why screen, then
 * Android's popup); "Not now" or a blocked permission never stops the join: the SMS still comes. Nothing is
 * kept on the phone; the token goes with the sign-up and is deleted with it. Null when not allowed.
 */
export const waitlistPushToken = async (): Promise<string | null> => {
  if (!Device.isDevice) return null;
  try {
    await makeChannels();
    const answer = await askPermission("notifications", { auto: true, why: "We tell you once when RationMart opens near the spot you chose." });
    if (answer !== "granted") return null;
    const { data } = await Notifications.getExpoPushTokenAsync();
    return data || null;
  } catch {
    return null;
  }
};

/**
 * Stores the Expo push token for the signed-in user when notifications are allowed. Safe to call on
 * every app start: it asks nothing then (never all permissions at once on first open). With `ask`,
 * the moment notifications matter (an order was just placed): the why screen first, Android's popup
 * after Allow (lib/permissions.ts); "Not now" holds for a week and a blocked permission is not
 * raised by itself (Account > Turn on notifications offers "Open settings"). No-op on simulators.
 */
export const registerForPush = async (userId: string, opts: { ask?: "auto" | "tap" } = {}): Promise<void> => {
  if (!Device.isDevice) return;
  try {
    await makeChannels();
    const allowed = opts.ask
      ? (await askPermission("notifications", { auto: opts.ask === "auto" })) === "granted"
      : (await Notifications.getPermissionsAsync()).granted;
    if (!allowed) return;
    const { data: token } = await Notifications.getExpoPushTokenAsync();
    registeredToken = token;
    await supabase.from("push_tokens").upsert({ user_id: userId, token, platform: Platform.OS === "ios" ? "ios" : "android", updated_at: new Date().toISOString() });
  } catch (e) {
    // A build made on a computer without google-services.json has no Firebase: push is simply off there.
    if (/FirebaseApp is not initialized|Firebase Messaging/i.test(String(e))) return;
    console.warn("push registration failed", e);
  }
};

/**
 * Whether notifications are allowed on this phone (null: not known, e.g. a simulator), checked again
 * whenever the app comes back (the customer may have allowed them in the phone's settings).
 */
export const usePushAllowed = (): [boolean | null, () => void] => {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const check = useCallback(() => {
    if (!Device.isDevice) return;
    void Notifications.getPermissionsAsync().then((p) => setAllowed(p.granted), () => setAllowed(null));
  }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => sub.remove();
  }, [check]);
  return [allowed, check];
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
 * update opens the order, a reminder what it names. Also handles the tap that launched the app.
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
    const data = response.notification.request.content.data as { ticket_id?: string; order_id?: string; photo_request_id?: string; message_id?: string; message_kind?: string };
    // messages build (0186): the message kept in Account > Messages is opened too (its unread dot goes).
    if (data.message_id) void messagesApi.open(data.message_id).catch(() => undefined);
    // notify build (0143): a reminder opens what it is about (Search with "Ready for you", the
    // monthly list, a festival, a dish, or an admin's choice); the tap is noted once.
    if (isNotifierData(data)) {
      if (data.send_id) void notifierApi.opened(data.send_id).catch(() => undefined);
      // b2bhome build (0154): a Business reminder opens in the Business section.
      if (notifierSection(data)) useLocation.getState().setSection("b2b");
      const to = notifierRoute(data, "app");
      router.push({ pathname: to.pathname, params: to.params } as never);
    } else if (data.ticket_id) router.push({ pathname: "/help/[id]", params: { id: data.ticket_id } });
    // statement build (0193): "Your <month> statement is ready" opens Account > Statements.
    else if (data.message_kind === "statement") router.push("/account/statements");
    // m-shop build: the store's message about a handwritten list (PHOTO_MESSAGE, 0121) opens the list's steps and Reply.
    else if (data.photo_request_id) router.push({ pathname: "/photo-order", params: { id: data.photo_request_id } });
    else if (data.order_id) router.push({ pathname: "/order/[id]", params: { id: data.order_id } });
    void Notifications.clearLastNotificationResponseAsync?.().catch(() => undefined);
  }, [enabled, response]);
};
