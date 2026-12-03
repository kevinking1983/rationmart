import AsyncStorage from "@react-native-async-storage/async-storage";
import { createScreenTimer, type TimedScreen } from "@ration/api";
import Constants from "expo-constants";

import { analytics } from "./analytics";

/**
 * The app's screen timings (speed build, 0152; next-level review point 19): Home ready, opened again,
 * search results, add to cart and checkout to payment. Only the screen, the milliseconds and the app
 * version go into the usage events (no user id is kept on a timing, nothing personal). The app has no
 * network-state library, so the network type is left out. Reports > Speed shows the slowest 5%.
 *
 * The app's start is when its code starts (this file loads with the first screen): the moments before
 * that, while the phone loads the app itself, are not counted.
 */
const STARTED = Date.now();

export const appTimer = createScreenTimer(analytics, { version: Constants.expoConfig?.version ?? null, now: () => Date.now() });

/** Records the time from t0 (Date.now()) to the next drawn frame: what the customer sees. */
export const recordAtPaint = (screen: TimedScreen, t0: number) => {
  requestAnimationFrame(() => setTimeout(() => appTimer.record(screen, Date.now() - t0), 0));
};

// Whether this phone has opened the app before (a flag, nothing personal): the first opening is
// "Home ready", every later one "opened a second time".
const OPENED_KEY = "ration.speed.opened";
const openedBefore: Promise<boolean> = AsyncStorage.getItem(OPENED_KEY).then((v) => v === "1").catch(() => false);

let homeDone = false;
/** Home shows the store (its rows answered): once per start of the app. */
export const homeReady = () => {
  if (homeDone) return;
  homeDone = true;
  const ms = Date.now() - STARTED;
  void openedBefore.then((before) => {
    appTimer.record(before ? "reopen" : "home", ms);
    if (!before) void AsyncStorage.setItem(OPENED_KEY, "1").catch(() => undefined);
  });
};
