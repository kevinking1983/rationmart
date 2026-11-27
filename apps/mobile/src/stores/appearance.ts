import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import type { AppearanceMode } from "@ration/shared";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface AppearanceSettings {
  /** Light, Dark, or Auto: follow the phone (Account > Settings > Appearance). */
  mode: AppearanceMode;
  /** Bigger text and touch targets, fewer buttons (for parents and anyone who wants it). */
  easyMode: boolean;
  setMode: (mode: AppearanceMode) => void;
  setEasyMode: (on: boolean) => void;
}

/** How the app looks on this phone (kept on the phone only, like the assistant's settings). */
export const useAppearanceStore = create<AppearanceSettings>()(
  persist(
    (set) => ({
      mode: "auto",
      easyMode: false,
      setMode: (mode) => set({ mode }),
      setEasyMode: (easyMode) => set({ easyMode }),
    }),
    { name: "ration.appearance", storage: createJSONStorage(() => AsyncStorage) },
  ),
);

/** The saved appearance has been read from the phone (the root layout keeps the splash up until then, so dark never flashes light). */
export const useAppearanceReady = (): boolean =>
  useSyncExternalStore(
    (fn) => useAppearanceStore.persist.onFinishHydration(fn),
    () => useAppearanceStore.persist.hasHydrated(),
  );
