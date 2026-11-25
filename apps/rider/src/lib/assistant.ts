import AsyncStorage from "@react-native-async-storage/async-storage";
import { assistantLangFrom, isOfferedLang, type AssistantLang } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { create } from "zustand";

import { aiApi } from "@/lib/api";

const LANG_KEY = "ration-rider-assistant-lang";

/** The rider's language for the assistant (spoken sentences and listening), remembered on the phone. */
export const useOpsLang = create<{ lang: AssistantLang; loaded: boolean; load: () => Promise<void>; setLang: (l: AssistantLang) => void }>((set, get) => ({
  lang: assistantLangFrom(safeLocale()),
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await AsyncStorage.getItem(LANG_KEY).catch(() => null);
    // Only an offered language (English only for now), whatever was chosen before.
    set({ loaded: true, ...(isOfferedLang(saved) ? { lang: saved } : {}) });
  },
  setLang: (lang) => {
    set({ lang });
    void AsyncStorage.setItem(LANG_KEY, lang).catch(() => undefined);
  },
}));

function safeLocale(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale ?? null;
  } catch {
    return null;
  }
}

/** Whether the rider assistant (AI feature rider_assistant) is switched on for riders. */
export const useRiderAssistantOn = (): boolean => {
  const modes = useQuery({ queryKey: ["ai-modes"], queryFn: aiApi.modes, staleTime: 5 * 60_000 });
  return modes.data?.rider_assistant === "on";
};
