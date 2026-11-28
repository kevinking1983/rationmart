"use client";

import { assistantLangFrom, offeredLang, type AssistantLang } from "@ration/api";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface VoiceSettings {
  /** The assistant's language; null: the browser's language when the assistant has it, else English. */
  lang: AssistantLang | null;
  /** The wake phrase "Mira" while this page is open and visible. Off until the customer switches it on. */
  wake: boolean;
  /** Speak answers aloud (they are always shown on screen too). */
  speak: boolean;
  /** The one-line note on first use of the microphone was shown and accepted (DPDP: how speech becomes text). */
  micNoticeSeen: boolean;
  /** Languages the customer was told this browser has no voice for (told once). */
  toldNoVoice: AssistantLang[];
  setLang: (lang: AssistantLang | null) => void;
  setWake: (on: boolean) => void;
  setSpeak: (on: boolean) => void;
  markToldNoVoice: (lang: AssistantLang) => void;
  setMicNoticeSeen: () => void;
}

/** The shopping assistant's settings (this browser only). */
export const useVoice = create<VoiceSettings>()(
  persist(
    (set, get) => ({
      lang: null,
      wake: false,
      speak: true,
      toldNoVoice: [],
      micNoticeSeen: false,
      setMicNoticeSeen: () => set({ micNoticeSeen: true }),
      setLang: (lang) => set({ lang }),
      setWake: (wake) => set({ wake }),
      setSpeak: (speak) => set({ speak }),
      markToldNoVoice: (lang) => set({ toldNoVoice: [...new Set([...get().toldNoVoice, lang])] }),
    }),
    { name: "ration.voice", storage: createJSONStorage(() => localStorage) },
  ),
);

/** The language the assistant uses now. */
export const useAssistantLang = (): AssistantLang => {
  const lang = useVoice((s) => s.lang);
  // Only an offered language (English only for now), whatever was chosen before.
  return lang ? offeredLang(lang) : assistantLangFrom(typeof navigator === "undefined" ? "en-IN" : navigator.language);
};

/** The microphone is in use by the assistant or voice search: listening for "Mira" waits. */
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

/**
 * Switches listening for "Mira" on: asks for the microphone first (so it never asks out of the blue)
 * and counts as seeing the first-use note (the switch says how speech becomes text). Returns why it
 * could not, or null.
 */
export async function switchWakeOn(canListenNow: boolean): Promise<string | null> {
  if (!canListenNow) return "This browser cannot listen. Chrome and Edge can.";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    useVoice.getState().setMicNoticeSeen();
    useVoice.getState().setWake(true);
    return null;
  } catch {
    return "Allow the microphone for this site in your browser to use “Mira”.";
  }
}
