import AsyncStorage from "@react-native-async-storage/async-storage";
import { storedPackageUsable, type HomeStorePackage } from "@ration/api";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/**
 * The STORE's Home package kept on the phone (home build, 0148), so Home opens at once and then
 * refreshes. Normal storage is allowed: it holds the catalogue, prices and rows every customer of
 * the store sees, nothing personal (point 20: no phone, address, order or the personal parts of
 * Home). A package older than 24 hours is never used and is dropped; at most two sources are kept.
 * The customer's own package is never stored: it lives in memory only (react-query).
 */
type Saved = { pkg: HomeStorePackage; savedAt: number };

const KEEP = 2;

const fresh = (saved: Record<string, Saved>, now = Date.now()): Record<string, Saved> =>
  Object.fromEntries(
    Object.entries(saved)
      // b2bhome build (0154): a Business shop's package is gated (login and GSTIN), so it is never kept.
      .filter(([, v]) => v && v.pkg?.kind === "store" && (v.pkg as { section?: string }).section !== "b2b" && storedPackageUsable(v.savedAt, now))
      .sort(([, a], [, b]) => b.savedAt - a.savedAt)
      .slice(0, KEEP),
  );

export const useHomePackages = create<{ saved: Record<string, Saved>; keep: (pkg: HomeStorePackage) => void; forget: () => void }>()(
  persist(
    (set, get) => ({
      saved: {},
      keep: (pkg) => {
        if (pkg.kind !== "store" || (pkg as { section?: string }).section === "b2b") return;
        set({ saved: fresh({ ...get().saved, [pkg.source]: { pkg, savedAt: Date.now() } }) });
      },
      forget: () => set({ saved: {} }),
    }),
    {
      name: "ration.home-store-package",
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ saved: fresh(s.saved) }),
      merge: (stored, current) => ({ ...current, saved: fresh((stored as { saved?: Record<string, Saved> } | undefined)?.saved ?? {}) }),
    },
  ),
);

/** The kept package of a source, while it is under 24 hours old. */
export const keptStorePackage = (source: string | null | undefined): HomeStorePackage | undefined => {
  if (!source) return undefined;
  const v = useHomePackages.getState().saved[source];
  return v && storedPackageUsable(v.savedAt) ? v.pkg : undefined;
};
