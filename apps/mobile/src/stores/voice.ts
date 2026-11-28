import AsyncStorage from "@react-native-async-storage/async-storage";
import { assistantLangFrom, offeredLang, type AssistantLang } from "@ration/api";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** The phone's own language (Hermes reports it through Intl). */
const deviceLocale = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return "en-IN";
  }
};

interface VoiceSettings {
  /** The assistant's language; null: the phone's language when the assistant has it, else English. */
  lang: AssistantLang | null;
  /** Listen for "Mira" while the app is open on screen. Off until the customer switches it on. */
  wake: boolean;
  /**
   * After an answer, listen again for the next item (hands free; the assistant's "keep listening for my
   * next item"). Off until the customer ticks it; tapping stop or leaving the screen ends it.
   */
  keepListening: boolean;
  /** Speak answers aloud (they are always shown on screen too). */
  speak: boolean;
  /** The one-line note on first use of the microphone was shown and accepted (DPDP: how speech becomes text). */
  micNoticeSeen: boolean;
  /** Languages the customer was told this phone has no voice for (told once). */
  toldNoVoice: AssistantLang[];
  setLang: (lang: AssistantLang | null) => void;
  setWake: (on: boolean) => void;
  setSpeak: (on: boolean) => void;
  setKeepListening: (on: boolean) => void;
  markToldNoVoice: (lang: AssistantLang) => void;
  setMicNoticeSeen: () => void;
}

/** The shopping assistant's settings (this phone only). */
export const useVoice = create<VoiceSettings>()(
  persist(
    (set, get) => ({
      lang: null,
      wake: false,
      speak: true,
      keepListening: false,
      toldNoVoice: [],
      micNoticeSeen: false,
      setMicNoticeSeen: () => set({ micNoticeSeen: true }),
      setLang: (lang) => set({ lang }),
      setWake: (wake) => set({ wake }),
      setSpeak: (speak) => set({ speak }),
      setKeepListening: (keepListening) => set({ keepListening }),
      markToldNoVoice: (lang) => set({ toldNoVoice: [...new Set([...get().toldNoVoice, lang])] }),
    }),
    { name: "ration.voice", storage: createJSONStorage(() => AsyncStorage) },
  ),
);

/** The language the assistant uses now. */
export const useAssistantLang = (): AssistantLang => {
  const lang = useVoice((s) => s.lang);
  // Only an offered language (English only for now), whatever was chosen before.
  return lang ? offeredLang(lang) : assistantLangFrom(deviceLocale());
};

/** The microphone is in use by a screen (the assistant, voice search): listening for "Mira" waits. */
export const useMicBusy = create<{ busy: number; take: () => () => void }>()((set, get) => ({
  busy: 0,
  take: () => {
    set({ busy: get().busy + 1 });
    let released = false;
    return () => {
      if (released) return;
      released = true;
      set({ busy: Math.max(0, get().busy - 1) });
    };
  },
}));
