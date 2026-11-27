import { create } from "zustand";

import { riderApi } from "@/lib/api";
import { LocationUnavailable, currentPosition, startPublishing, stopPublishing, type LocationProblem } from "@/lib/location";
import { tapError } from "@/lib/taps";

const LOCATION_MESSAGE: Record<LocationProblem, string> = {
  consent: "Read how RationMart uses your location, then go online.",
  denied: "Allow location access to go online. Customers and the store see where you are while you deliver.",
  blocked: "Location access is turned off for RationMart Delivery. Open Settings, allow location, then go online again.",
  off: "Your phone's location is switched off. Turn it on to go online.",
  no_fix: "Could not find your position. Move near a window or outdoors and try again.",
};

interface RiderState {
  online: boolean;
  position: { lat: number; lng: number } | null;
  busy: boolean;
  error: string | null;
  /** Why going online failed for a location reason: "blocked" means only the phone's Settings can fix it. */
  problem: LocationProblem | null;
  /** Location is shared only while the app is open ("Allow all the time" was not given). */
  foregroundOnly: boolean;
  setOnline: (online: boolean) => Promise<void>;
  hydrate: (online: boolean) => void;
  /** Logging out: always stop sharing location, then tell the server (best effort). */
  goOfflineForLogout: () => Promise<void>;
}

export const useRider = create<RiderState>((set, get) => ({
  online: false,
  position: null,
  busy: false,
  error: null,
  problem: null,
  foregroundOnly: false,
  // The server remembers that the partner is online across app restarts; resume sharing
  // location in that case, or the customer map and automatic assignment go stale.
  hydrate: (online) => {
    if (online === get().online || get().busy) return;
    set({ online });
    if (online)
      void startPublishing((position) => set({ position })).then(
        ({ background }) => set({ foregroundOnly: !background }),
        (e: unknown) => {
          const problem = e instanceof LocationUnavailable ? e.problem : null;
          set({ problem, error: problem ? LOCATION_MESSAGE[problem] : "Could not share your location. Go offline and online again." });
        },
      );
    else void stopPublishing();
  },
  setOnline: async (online) => {
    set({ busy: true, error: null, problem: null });
    try {
      if (online) {
        const { background } = await startPublishing((position) => set({ position }));
        try {
          const position = await currentPosition();
          if (!position) throw new LocationUnavailable("no_fix");
          await riderApi.setOnline(true, position);
          set({ online: true, position, foregroundOnly: !background });
        } catch (e) {
          // Not online after all: stop sharing the position.
          await stopPublishing();
          throw e;
        }
      } else {
        // Tell the server first: if that fails the partner is still online and keeps sharing.
        await riderApi.setOnline(false);
        await stopPublishing();
        set({ online: false });
      }
    } catch (e) {
      const problem = e instanceof LocationUnavailable ? e.problem : null;
      set({ problem, error: problem ? LOCATION_MESSAGE[problem] : tapError(e) || "Something went wrong. Check your internet connection and try again." });
    } finally {
      set({ busy: false });
    }
  },
  goOfflineForLogout: async () => {
    await stopPublishing().catch(() => undefined);
    await riderApi.setOnline(false).catch(() => undefined);
    set({ online: false, position: null, error: null, problem: null });
  },
}));
