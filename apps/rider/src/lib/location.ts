/**
 * Live location publishing. While the partner is online, positions go to rider_locations
 * every few seconds: a foreground watcher while the app is open, and a background task
 * (expo-task-manager) so customers keep seeing the rider when the phone is in a pocket.
 *
 * Nothing is asked or shared before the rider has read and accepted the notice on how RATION
 * uses their location (the location-notice screen; Google Play's prominent disclosure).
 *
 * Each position carries Android's "mock location" flag: door steps taken on a faked position are
 * flagged for an admin (0085), and the app asks the rider to turn fake-location apps off.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { RIDER_NOTICE_VERSION } from "@ration/api";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Alert } from "react-native";
import { create } from "zustand";

import { trackingApi } from "@/lib/api";
import { onNetworkBack } from "@/lib/network";

export const LOCATION_TASK = "ration-rider-location";

/** Whether the latest position came from a fake-location app (Android). */
export const useMocked = create<{ mocked: boolean }>(() => ({ mocked: false }));

const publish = async (loc: Pick<Location.LocationObject, "coords" | "mocked">): Promise<void> => {
  const mocked = loc.mocked === true;
  if (useMocked.getState().mocked !== mocked) useMocked.setState({ mocked });
  await trackingApi.publishPosition(loc.coords.latitude, loc.coords.longitude, loc.coords.heading ?? null, mocked);
};

// The background task sends a position at least every BACKGROUND_EVERY_MS, also while the rider
// waits with the phone locked (automatic assignment only looks at riders heard from in the last
// 10 minutes), and at once after moving MOVED_M.
const BACKGROUND_EVERY_MS = 60_000;
const MOVED_M = 25;
let lastSent: { at: number; lat: number; lng: number } | null = null;
const movedMetres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const dLat = (b.lat - a.lat) * 111_320;
  const dLng = (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng);
};

TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { locations } = data as { locations: Location.LocationObject[] };
  const last = locations[locations.length - 1];
  if (!last) return;
  const here = { lat: last.coords.latitude, lng: last.coords.longitude };
  if (lastSent && Date.now() - lastSent.at < BACKGROUND_EVERY_MS - 5_000 && movedMetres(lastSent, here) < MOVED_M) return;
  try {
    await publish(last);
    lastSent = { at: Date.now(), ...here };
  } catch {
    // Offline or signed out: the next fix will retry.
  }
});

let foregroundSub: Location.LocationSubscription | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let stopBack: (() => void) | null = null;

// Movement-based updates stop while the partner waits at the store, and automatic
// assignment only considers partners heard from in the last 10 minutes. Re-send the last
// known position every minute while the app is open (the background task does it when locked).
const HEARTBEAT_MS = 60_000;
const sendHeartbeat = async () => {
  const pos = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
  if (pos) await publish(pos).catch(() => undefined);
};

/** Why the partner cannot go online: notice not accepted, no permission yet, permission blocked (Settings only), location off, or no fix. */
export type LocationProblem = "consent" | "denied" | "blocked" | "off" | "no_fix";

export class LocationUnavailable extends Error {
  constructor(readonly problem: LocationProblem) {
    super(problem);
  }
}

const NOTICE_KEY = `ration-rider-location-notice-${RIDER_NOTICE_VERSION}`;
/** Has the rider accepted the location notice (this version) on this phone? */
export const hasLocationConsent = async (): Promise<boolean> => (await AsyncStorage.getItem(NOTICE_KEY).catch(() => null)) === "yes";
export const saveLocationConsent = async (): Promise<void> => {
  await AsyncStorage.setItem(NOTICE_KEY, "yes").catch(() => undefined);
};

/**
 * Said again right before the phone asks for location all the time: live delivery tracking (the one
 * feature declared to Google Play) uses the location even when the app is closed. "Not now" asks nothing.
 */
const backgroundNote = (): Promise<boolean> =>
  new Promise((resolve) =>
    Alert.alert(
      "Location is used even when the app is closed",
      "For live delivery tracking, RationMart Delivery shares your location while you are online, also when the app is closed or the phone is locked. Next, choose \"Allow all the time\".",
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: "Continue", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );

export const requestLocationPermissions = async (): Promise<{ foreground: boolean; background: boolean }> => {
  // Google Play: the prominent disclosure comes before any location permission is asked.
  if (!(await hasLocationConsent())) throw new LocationUnavailable("consent");
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== "granted") throw new LocationUnavailable(fg.canAskAgain ? "denied" : "blocked");
  // Asked once; after a refusal only the phone's Settings can change it, so do not keep asking.
  const bgNow = await Location.getBackgroundPermissionsAsync().catch(() => null);
  if (bgNow?.granted) return { foreground: true, background: true };
  if (bgNow && !bgNow.canAskAgain) return { foreground: true, background: false };
  // The note right before Android's "Allow all the time" step (0112, Google Play's background location rule).
  if (!(await backgroundNote())) return { foreground: true, background: false };
  const bg = await Location.requestBackgroundPermissionsAsync().catch(() => ({ status: "denied" as const }));
  return { foreground: true, background: bg.status === "granted" };
};

const within = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

const freshFix = async (): Promise<Location.LocationObject | null> => {
  const last = await Location.getLastKnownPositionAsync({ maxAge: 30_000 }).catch(() => null);
  return last ?? (await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null), 15_000));
};

/** A position to go online with: a fix from the last 30 seconds, else a fresh one (never waits more than 15 s). */
export const currentPosition = async (): Promise<{ lat: number; lng: number } | null> => {
  const pos = await freshFix();
  return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null;
};

/** Asks Android to switch location on when it is off (the system dialog); false when it stays off. */
const ensureLocationOn = async (): Promise<boolean> => {
  if (await Location.hasServicesEnabledAsync().catch(() => true)) return true;
  return Location.enableNetworkProviderAsync().then(
    () => true,
    () => false,
  );
};

/**
 * Starts sharing the partner's position. Throws LocationUnavailable when the notice is not
 * accepted, location access is refused or location is switched off. Returns whether sharing
 * continues with the app closed.
 */
export const startPublishing = async (onPosition?: (p: { lat: number; lng: number }) => void): Promise<{ background: boolean }> => {
  const perms = await requestLocationPermissions();
  if (!(await ensureLocationOn())) throw new LocationUnavailable("off");
  if (!foregroundSub) {
    foregroundSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 5_000, distanceInterval: 15 }, (loc) => {
      onPosition?.({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      void publish(loc).catch(() => undefined);
    });
  }
  if (!heartbeat) heartbeat = setInterval(() => void sendHeartbeat(), HEARTBEAT_MS);
  // When the internet comes back, the current position goes at once (not at the next move).
  stopBack ??= onNetworkBack(() => void sendPositionNow());
  if (perms.background) {
    const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
    if (!running) {
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        // Time-based too (distance 0), so a rider waiting with the phone locked still checks in.
        timeInterval: 30_000,
        distanceInterval: 0,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: { notificationTitle: "RationMart Delivery is online", notificationBody: "Live delivery tracking: sharing your location while you are online. Go offline to stop.", notificationColor: "#20543B" },
      });
    }
  }
  return { background: perms.background };
};

export const stopPublishing = async (): Promise<void> => {
  foregroundSub?.remove();
  foregroundSub = null;
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
  stopBack?.();
  stopBack = null;
  lastSent = null;
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (running) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
};

/**
 * The door rules (0073) check the rider's latest reported location on the server: send a fresh
 * position first. Answers it, or null when there is no fix (the server then decides with what it has).
 */
export const sendPositionNow = async (): Promise<{ lat: number; lng: number } | null> => {
  const pos = await freshFix().catch(() => null);
  if (!pos) return null;
  await publish(pos).catch(() => undefined);
  return { lat: pos.coords.latitude, lng: pos.coords.longitude };
};
