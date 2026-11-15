/**
 * Live location publishing. While the partner is online, positions go to rider_locations
 * every few seconds: a foreground watcher while the app is open, and a background task
 * (expo-task-manager) so customers keep seeing the rider when the phone is in a pocket.
 */
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";

import { trackingApi } from "@/lib/api";

export const LOCATION_TASK = "ration-rider-location";

TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { locations } = data as { locations: Location.LocationObject[] };
  const last = locations[locations.length - 1];
  if (!last) return;
  try {
    await trackingApi.publishPosition(last.coords.latitude, last.coords.longitude, last.coords.heading ?? null);
  } catch {
    // Offline or signed out: the next fix will retry.
  }
});

let foregroundSub: Location.LocationSubscription | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;

// Movement-based updates stop while the partner waits at the store, and automatic
// assignment only considers partners heard from in the last 10 minutes. Re-send the last
// known position every minute while the app is open.
const HEARTBEAT_MS = 60_000;
const sendHeartbeat = async () => {
  const pos = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
  if (pos) await trackingApi.publishPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.heading ?? null).catch(() => undefined);
};

/** Why the partner cannot go online: no permission yet, permission blocked (Settings only), location off, or no fix. */
export type LocationProblem = "denied" | "blocked" | "off" | "no_fix";

export class LocationUnavailable extends Error {
  constructor(readonly problem: LocationProblem) {
    super(problem);
  }
}

export const requestLocationPermissions = async (): Promise<{ foreground: boolean; background: boolean }> => {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== "granted") throw new LocationUnavailable(fg.canAskAgain ? "denied" : "blocked");
  // Asked once; after a refusal only the phone's Settings can change it, so do not keep asking.
  const bgNow = await Location.getBackgroundPermissionsAsync().catch(() => null);
  if (bgNow?.granted) return { foreground: true, background: true };
  if (bgNow && !bgNow.canAskAgain) return { foreground: true, background: false };
  const bg = await Location.requestBackgroundPermissionsAsync().catch(() => ({ status: "denied" as const }));
  return { foreground: true, background: bg.status === "granted" };
};

const within = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

/** A position to go online with: a fix from the last 30 seconds, else a fresh one (never waits more than 15 s). */
export const currentPosition = async (): Promise<{ lat: number; lng: number } | null> => {
  const last = await Location.getLastKnownPositionAsync({ maxAge: 30_000 }).catch(() => null);
  const pos = last ?? (await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null), 15_000));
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
 * Starts sharing the partner's position. Throws LocationUnavailable when location access is
 * refused or location is switched off. Returns whether sharing continues with the app closed.
 */
export const startPublishing = async (onPosition?: (p: { lat: number; lng: number }) => void): Promise<{ background: boolean }> => {
  const perms = await requestLocationPermissions();
  if (!(await ensureLocationOn())) throw new LocationUnavailable("off");
  if (!foregroundSub) {
    foregroundSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 5_000, distanceInterval: 15 }, (loc) => {
      onPosition?.({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      void trackingApi.publishPosition(loc.coords.latitude, loc.coords.longitude, loc.coords.heading ?? null).catch(() => undefined);
    });
  }
  if (!heartbeat) heartbeat = setInterval(() => void sendHeartbeat(), HEARTBEAT_MS);
  if (perms.background) {
    const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
    if (!running) {
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: 10_000,
        distanceInterval: 25,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: { notificationTitle: "RATION Delivery is online", notificationBody: "Sharing your location with customers while you deliver.", notificationColor: "#20543B" },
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
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (running) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
};

/**
 * The door rules (0073) check the rider's latest reported location on the server: send a fresh
 * position first. Answers it, or null when there is no fix (the server then decides with what it has).
 */
export const sendPositionNow = async (): Promise<{ lat: number; lng: number } | null> => {
  const pos = await currentPosition().catch(() => null);
  if (pos) await trackingApi.publishPosition(pos.lat, pos.lng, null).catch(() => undefined);
  return pos;
};
