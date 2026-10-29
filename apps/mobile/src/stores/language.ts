import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** Item names also shown in Telugu or Hindi (this phone only). */
export type NameLang = "en" | "te" | "hi";

export const NAME_LANG_LABEL: Record<NameLang, string> = { en: "English only", te: "తెలుగు (Telugu)", hi: "हिन्दी (Hindi)" };

export const useNameLang = create<{ lang: NameLang; setLang: (lang: NameLang) => void }>()(
  persist((set) => ({ lang: "en", setLang: (lang) => set({ lang }) }), { name: "ration.name-lang", storage: createJSONStorage(() => AsyncStorage) }),
);
