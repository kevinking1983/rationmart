import AsyncStorage from "@react-native-async-storage/async-storage";
import { rememberSearch } from "@ration/api";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** The customer's last few searches (this phone only), newest first. */
export const useRecentSearches = create<{ list: string[]; add: (q: string) => void; clear: () => void }>()(
  persist(
    (set, get) => ({
      list: [],
      add: (q) => set({ list: rememberSearch(get().list, q) }),
      clear: () => set({ list: [] }),
    }),
    { name: "ration.recent-searches", storage: createJSONStorage(() => AsyncStorage) },
  ),
);
