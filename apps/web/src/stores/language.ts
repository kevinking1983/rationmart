"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** Item names also shown in Telugu or Hindi (this device only). */
export type NameLang = "en" | "te" | "hi";

export const useNameLang = create<{ lang: NameLang; setLang: (lang: NameLang) => void }>()(
  persist((set) => ({ lang: "en", setLang: (lang) => set({ lang }) }), { name: "ration.name-lang", storage: createJSONStorage(() => localStorage) }),
);
