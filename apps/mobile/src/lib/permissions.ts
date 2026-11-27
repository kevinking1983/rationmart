import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { create } from "zustand";

/**
 * Permissions asked kindly (decided 25 Nov 2026). Before Android's own "Allow RATION to…?" popup,
 * a short screen (components/PermissionPrompt.tsx) says why, with Allow and Not now. "Not now" is
 * not a refusal: Android's popup is not shown, so it can still come later. When Android has
 * blocked a permission (refused twice, or "Don't ask again"), only the phone's settings can allow
 * it: the screen then says so with an "Open settings" button to RATION's own settings page.
 * Each permission is asked only when the feature that needs it is used, never all at once.
 */

export type PermissionKind = "microphone" | "camera" | "photos" | "location" | "notifications";

/**
 * granted: allowed (asked now or before). later: "Not now" (nothing refused). denied: refused in
 * Android's popup, which can ask again. blocked: only the phone's settings can allow it.
 * unavailable: this build or phone cannot do it.
 */
export type PermissionAnswer = "granted" | "later" | "denied" | "blocked" | "unavailable";

type Status = { granted: boolean; canAskAgain: boolean };
export interface PermissionAccess {
  check: () => Promise<Status>;
  request: () => Promise<Status>;
}

/** What each screen says. `why` can be replaced by the feature that asks (camera and photos serve several). */
export const PERMISSION_COPY: Record<PermissionKind, { icon: "mic" | "camera" | "images" | "location" | "notifications"; title: string; why: string; privacy?: string; name: string; where: string }> = {
  microphone: {
    icon: "mic",
    title: "Talk to RationMart",
    why: "Say \"1 kg tomatoes and 2 milk\" and we fill your cart.",
    privacy: "The microphone listens only while you talk.",
    name: "Microphone",
    where: "tap Permissions, then Microphone, and choose Allow",
  },
  camera: {
    icon: "camera",
    title: "Use your camera",
    why: "Take a photo of your shopping list or a product and RationMart finds it for you.",
    privacy: "Only the photos you take here are used.",
    name: "Camera",
    where: "tap Permissions, then Camera, and choose Allow",
  },
  photos: {
    icon: "images",
    title: "Choose from your photos",
    why: "Pick a photo of your shopping list or a product and RationMart finds it for you.",
    privacy: "RationMart sees only the photos you choose.",
    name: "Photos",
    where: "tap Permissions, then Photos and videos, and choose Allow",
  },
  location: {
    icon: "location",
    title: "Find your address",
    why: "Your phone's location finds your delivery address and the store that delivers to you.",
    privacy: "It is used only when you ask, while you choose an address.",
    name: "Location",
    where: "tap Permissions, then Location, and choose Allow only while using the app",
  },
  notifications: {
    icon: "notifications",
    title: "Know where your order is",
    why: "We tell you when your order is on its way and delivered, and when support answers you.",
    name: "Notifications",
    where: "tap Notifications and turn them on",
  },
};

const ACCESS: Partial<Record<PermissionKind, PermissionAccess>> = {
  camera: { check: () => ImagePicker.getCameraPermissionsAsync(), request: () => ImagePicker.requestCameraPermissionsAsync() },
  photos: { check: () => ImagePicker.getMediaLibraryPermissionsAsync(), request: () => ImagePicker.requestMediaLibraryPermissionsAsync() },
  location: { check: () => Location.getForegroundPermissionsAsync(), request: () => Location.requestForegroundPermissionsAsync() },
  notifications: { check: () => Notifications.getPermissionsAsync(), request: () => Notifications.requestPermissionsAsync() },
};

// ---------------------------------------------------------------------------------------------
// The screen's queue: one at a time (PermissionPrompt shows the first).
// ---------------------------------------------------------------------------------------------
export type PromptChoice = "allow" | "settings" | "close";
export interface PermissionPromptRequest {
  kind: PermissionKind;
  /** ask: before Android's popup. blocked: only the phone's settings can allow it. */
  mode: "ask" | "blocked";
  why?: string;
  note?: string;
  done: (choice: PromptChoice) => void;
}

export const usePermissionPrompts = create<{ queue: PermissionPromptRequest[]; hosts: number }>(() => ({ queue: [], hosts: 0 }));

const show = (req: Omit<PermissionPromptRequest, "done">): Promise<PromptChoice> =>
  new Promise((resolve) => {
    // No screen to show it on (should not happen): ask as before, straight with Android's popup.
    if (usePermissionPrompts.getState().hosts < 1) return resolve(req.mode === "ask" ? "allow" : "close");
    const entry: PermissionPromptRequest = {
      ...req,
      done: (choice) => {
        usePermissionPrompts.setState((s) => ({ queue: s.queue.filter((q) => q !== entry) }));
        resolve(choice);
      },
    };
    usePermissionPrompts.setState((s) => ({ queue: [...s.queue, entry] }));
  });

// "Not now" on a screen the app opened by itself (not a tap): not again for a while.
const laterKey = (kind: PermissionKind) => `ration-permission-later-${kind}`;
const DAY = 24 * 60 * 60_000;

const safe = async (f: () => Promise<Status>): Promise<Status | null> => {
  try {
    return await f();
  } catch {
    return null;
  }
};

/** Whether the permission is allowed, can be asked, or is blocked; never asks. */
export const permissionState = async (kind: PermissionKind, access?: PermissionAccess): Promise<"granted" | "ask" | "blocked" | "unavailable"> => {
  const a = access ?? ACCESS[kind];
  const now = a ? await safe(a.check) : null;
  return !now ? "unavailable" : now.granted ? "granted" : now.canAskAgain ? "ask" : "blocked";
};

/**
 * Asks for a permission kindly: allowed already, nothing shown; blocked, the "Open settings"
 * screen; otherwise the why screen, and Android's popup only after Allow.
 * auto: the app asks by itself (not on a tap), so a blocked permission shows nothing and "Not now"
 * holds for `laterDays` days.
 */
export const askPermission = async (
  kind: PermissionKind,
  opts: { why?: string; note?: string; access?: PermissionAccess; auto?: boolean; laterDays?: number } = {},
): Promise<PermissionAnswer> => {
  const access = opts.access ?? ACCESS[kind];
  const now = access ? await safe(access.check) : null;
  if (!access || !now) return "unavailable";
  if (now.granted) return "granted";
  if (!now.canAskAgain) {
    if (opts.auto) return "blocked";
    // "Open settings" leaves the app; the next tap finds it allowed (or blocked still).
    await show({ kind, mode: "blocked", why: opts.why, note: opts.note });
    return "blocked";
  }
  if (opts.auto) {
    const at = Number(await AsyncStorage.getItem(laterKey(kind)).catch(() => null)) || 0;
    if (Date.now() - at < (opts.laterDays ?? 7) * DAY) return "later";
  }
  const choice = await show({ kind, mode: "ask", why: opts.why, note: opts.note });
  if (choice !== "allow") {
    if (opts.auto) await AsyncStorage.setItem(laterKey(kind), String(Date.now())).catch(() => undefined);
    return "later";
  }
  const after = await safe(access.request);
  if (after?.granted) return "granted";
  return after && !after.canAskAgain ? "blocked" : "denied";
};
