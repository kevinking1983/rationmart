/**
 * Speech in and out in the browser (the website's shopping assistant and the Business Console's
 * assistant): the browser's Web Speech API
 * (SpeechRecognition to listen, speechSynthesis to speak). Browsers without it (Firefox, some
 * phones) get typing only. Chrome and Edge send the audio to their own speech service to turn it
 * into text; the help page says so.
 */

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
type RecognitionCtor = new () => Recognition;

const ctor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/** This browser can listen. */
export const canListen = (): boolean => !!ctor();

export type ListenError = "not-allowed" | "language-not-supported" | "no-speech" | "network" | "other";

/** Listens in the language; returns a function that stops at once. Same shape as the app's. */
export const listen = (opts: {
  locale: string;
  continuous?: boolean;
  onText: (text: string, final: boolean) => void;
  onEnd: () => void;
  onError: (error: ListenError) => void;
}): (() => void) => {
  const C = ctor();
  if (!C) {
    opts.onError("other");
    return () => {};
  }
  const r = new C();
  let stopped = false;
  r.lang = opts.locale;
  r.continuous = !!opts.continuous;
  r.interimResults = true;
  r.maxAlternatives = 1;
  r.onresult = (e) => {
    let text = "";
    let final = true;
    // Continuous listening keeps every phrase; the latest one is what matters.
    const from = opts.continuous ? e.resultIndex : 0;
    for (let i = from; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      final &&= e.results[i].isFinal;
    }
    if (text.trim()) opts.onText(text.trim(), final);
  };
  r.onend = () => {
    if (!stopped) opts.onEnd();
  };
  r.onerror = (e) => {
    if (stopped || e.error === "aborted") return;
    const known: Record<string, ListenError> = { "not-allowed": "not-allowed", "service-not-allowed": "not-allowed", "language-not-supported": "language-not-supported", "no-speech": "no-speech", network: "network" };
    opts.onError(known[e.error] ?? "other");
  };
  try {
    r.start();
  } catch {
    opts.onError("other");
  }
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      r.abort();
    } catch {
      /* already stopped */
    }
  };
};

const voices = (): Promise<SpeechSynthesisVoice[]> =>
  new Promise((resolve) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return resolve([]);
    const now = window.speechSynthesis.getVoices();
    if (now.length) return resolve(now);
    // Chrome loads its voices a moment later.
    const done = () => resolve(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1200);
  });

const voiceFor = async (locale: string): Promise<SpeechSynthesisVoice | null> => {
  const base = locale.slice(0, 2).toLowerCase();
  const all = await voices();
  return all.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ?? all.find((v) => v.lang.toLowerCase().startsWith(base)) ?? null;
};

/** Whether this browser has a voice for the language (otherwise answers are shown only). */
export const hasVoiceFor = async (locale: string): Promise<boolean> => !!(await voiceFor(locale));

/** Speaks the text; resolves when done (at once when the browser cannot). */
export const speak = async (text: string, locale: string): Promise<void> => {
  if (typeof window === "undefined" || !window.speechSynthesis || !text) return;
  const voice = await voiceFor(locale);
  if (!voice) return;
  window.speechSynthesis.cancel();
  await new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.95;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
    // Some browsers never fire onend for long text.
    setTimeout(resolve, Math.min(30_000, 1500 + text.length * 90));
  });
};

export const stopSpeaking = () => {
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
};
