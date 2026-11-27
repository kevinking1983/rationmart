import { requireOptionalNativeModule } from "expo";
import type { ExpoSpeechRecognitionNativeEventMap, ExpoSpeechRecognitionOptions } from "expo-speech-recognition";

import { askPermission, type PermissionAnswer } from "@/lib/permissions";

/**
 * Speech in and out for the rider assistant (the same as the customer app's, apps/mobile/src/lib/speech.ts).
 * Speech becomes text on the phone (Android or iOS speech recognition through
 * expo-speech-recognition; on the phone itself where it has the language, otherwise through the
 * phone's own speech service). Answers are spoken with expo-speech and always shown on screen too.
 *
 * Both need native code that only a new app build has. An older build (or an update sent over the
 * air to one) has neither module: then nothing here is offered and the rider uses the buttons.
 */

type Subscription = { remove: () => void };
interface Recognizer {
  start(options: ExpoSpeechRecognitionOptions): void;
  stop(): void;
  abort(): void;
  requestPermissionsAsync(): Promise<{ granted: boolean; canAskAgain: boolean }>;
  getPermissionsAsync(): Promise<{ granted: boolean; canAskAgain: boolean }>;
  supportsOnDeviceRecognition(): boolean;
  isRecognitionAvailable(): boolean;
  addListener<E extends keyof ExpoSpeechRecognitionNativeEventMap>(event: E, listener: (e: ExpoSpeechRecognitionNativeEventMap[E]) => void): Subscription;
}

const recognizer = requireOptionalNativeModule<Recognizer>("ExpoSpeechRecognition");
const hasVoiceModule = !!requireOptionalNativeModule("ExpoSpeech");

/** This build can listen. */
export const canListen = (): boolean => {
  try {
    return !!recognizer && recognizer.isRecognitionAvailable();
  } catch {
    return false;
  }
};

/**
 * Asks for the microphone (and, on iOS, speech recognition) kindly (lib/permissions.ts): the why
 * screen first, Android's popup only after Allow, "Open settings" when Android has blocked it.
 * note: an extra line under the why.
 */
export const askMicrophone = async (note?: string): Promise<PermissionAnswer> => {
  if (!recognizer) return "unavailable";
  const r = recognizer;
  return askPermission("microphone", { note, access: { check: () => r.getPermissionsAsync(), request: () => r.requestPermissionsAsync() } });
};

/** Whether the microphone is already allowed (never asks). */
export const microphoneAllowed = async (): Promise<boolean> => {
  if (!recognizer) return false;
  try {
    return (await recognizer.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
};

export type ListenError = "not-allowed" | "language-not-supported" | "no-speech" | "network" | "busy" | "other";

/**
 * Listens in the given language. onText gets what was heard so far (final: the phone is sure).
 * Returns a function that stops listening at once. continuous: keep listening (for the wake phrase "Mira").
 */
export const listen = (opts: {
  locale: string;
  continuous?: boolean;
  onText: (text: string, final: boolean) => void;
  onEnd: () => void;
  onError: (error: ListenError) => void;
}): (() => void) => {
  if (!recognizer) {
    opts.onError("other");
    return () => {};
  }
  const r = recognizer;
  let onDevice = (() => {
    try {
      return r.supportsOnDeviceRecognition();
    } catch {
      return false;
    }
  })();
  let stopped = false;
  const subs: Subscription[] = [];
  const begin = () =>
    r.start({
      lang: opts.locale,
      interimResults: true,
      continuous: !!opts.continuous,
      // On the phone itself where it can; some phones lack a language offline (then see the error handler).
      requiresOnDeviceRecognition: onDevice,
      addsPunctuation: false,
      contextualStrings: ["RationMart", "picked up", "delivered", "reached", "not answering", "next stop", "cash", "UPI"],
    });
  subs.push(
    r.addListener("result", (e) => {
      const text = e.results[0]?.transcript ?? "";
      if (text) opts.onText(text, e.isFinal);
    }),
    r.addListener("end", () => {
      if (!stopped) opts.onEnd();
    }),
    r.addListener("error", (e) => {
      if (stopped) return;
      // This phone cannot do the language on the phone itself: use its speech service instead.
      if (onDevice && (e.error === "language-not-supported" || e.error === "service-not-allowed")) {
        onDevice = false;
        try {
          begin();
          return;
        } catch {
          /* fall through */
        }
      }
      const known: Record<string, ListenError> = { "not-allowed": "not-allowed", "language-not-supported": "language-not-supported", "no-speech": "no-speech", "speech-timeout": "no-speech", network: "network", busy: "busy" };
      opts.onError(known[e.error] ?? "other");
    }),
  );
  try {
    begin();
  } catch {
    opts.onError("other");
  }
  return () => {
    if (stopped) return;
    stopped = true;
    subs.forEach((s) => s.remove());
    try {
      r.abort();
    } catch {
      /* already stopped */
    }
  };
};

// ---------------------------------------------------------------------------------------------
// Speaking
// ---------------------------------------------------------------------------------------------
type SpeechModule = typeof import("expo-speech");
let speechModule: Promise<SpeechModule | null> | null = null;
const loadSpeech = () => (speechModule ??= hasVoiceModule ? import("expo-speech").catch(() => null) : Promise.resolve(null));

/** Whether this phone has a voice for the language (otherwise answers are shown only). */
export const hasVoiceFor = async (locale: string): Promise<boolean> => {
  const Speech = await loadSpeech();
  if (!Speech) return false;
  try {
    const base = locale.slice(0, 2).toLowerCase();
    const voices = await Speech.getAvailableVoicesAsync();
    // Some phones list no voices until one is used; English is always there.
    if (!voices.length) return base === "en";
    return voices.some((v) => v.language.replace("_", "-").toLowerCase().startsWith(base));
  } catch {
    return false;
  }
};

/** Speaks the text in the language; resolves when done (or at once when speech is not possible). */
export const speak = async (text: string, locale: string): Promise<void> => {
  const Speech = await loadSpeech();
  if (!Speech || !text) return;
  await Speech.stop().catch(() => {});
  await new Promise<void>((resolve) => {
    Speech.speak(text, { language: locale, rate: 0.95, onDone: resolve, onStopped: resolve, onError: () => resolve() });
  });
};

export const stopSpeaking = async (): Promise<void> => {
  const Speech = await loadSpeech();
  await Speech?.stop().catch(() => {});
};
