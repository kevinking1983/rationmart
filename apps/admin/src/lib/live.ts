"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

// One shared 1-second clock for countdowns, so render stays pure and every timer ticks together.
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const tick = () => {
  now = Date.now();
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  timer ??= setInterval(tick, 1000);
  tick();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
};

/** Current time in ms, updated every second while mounted. */
export const useNow = () => useSyncExternalStore(subscribe, () => now, () => 0);

/** "4:05 left", "1 h 20 min left" or "Overdue". */
export const countdown = (until: string, at: number) => {
  const s = Math.floor((new Date(until).getTime() - at) / 1000);
  if (s <= 0) return "Overdue";
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min left`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} left`;
};

/** The Console's three-note chime (Web Audio, no audio files), once, if the browser lets it play. */
export const playChime = (ctx: AudioContext) => {
  if (ctx.state === "suspended") ctx.resume().catch(() => undefined);
  if (ctx.state !== "running") return;
  const t = ctx.currentTime;
  [880, 660, 990].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = t + i * 0.18;
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.17);
  });
};

// ---------------------------------------------------------------------------------------------
// Sounds (0101, "Turn on sounds"): browsers keep a page silent until it has been clicked or typed on
// once, so a Console opened and left alone would stay silent for new orders and alerts (the pop-ups
// still show). One audio context serves the whole Console: the top bar's "Turn on sounds" button
// (or any click or key press) unmutes it once, and every chime after that plays, on any page.
// ---------------------------------------------------------------------------------------------
let audioCtx: AudioContext | null = null;
const soundListeners = new Set<() => void>();
const soundChanged = () => soundListeners.forEach((l) => l());
const unlockSound = () => {
  const ctx = consoleAudio();
  if (ctx && ctx.state !== "running") ctx.resume().then(soundChanged, () => undefined);
};

/** The Console's one audio context (null where the browser has no Web Audio). */
export const consoleAudio = (): AudioContext | null => {
  if (typeof window === "undefined" || typeof window.AudioContext === "undefined") return null;
  if (!audioCtx || audioCtx.state === "closed") {
    audioCtx = new AudioContext();
    audioCtx.onstatechange = soundChanged;
    // The first click or key press anywhere unmutes it too (listeners stay: a browser may suspend it again).
    window.addEventListener("pointerdown", unlockSound);
    window.addEventListener("keydown", unlockSound);
  }
  return audioCtx;
};

export type SoundState = "off" | "on" | "unsupported";
const readSound = (): SoundState => {
  if (typeof window === "undefined" || typeof window.AudioContext === "undefined") return "unsupported";
  return audioCtx?.state === "running" ? "on" : "off";
};
const subscribeSound = (listener: () => void) => {
  soundListeners.add(listener);
  // Made on first use, after the page has loaded; a browser that allows sound starts it running.
  if (!audioCtx) queueMicrotask(() => {
    consoleAudio();
    soundChanged();
  });
  return () => void soundListeners.delete(listener);
};

/** Whether the Console can play sounds now ("off" until the page has been clicked once). */
export const useSoundState = (): SoundState => useSyncExternalStore(subscribeSound, readSound, () => "off");

/** From a click: unmute the Console and play the chime once, so the person hears that it works. */
export const turnOnSounds = async () => {
  const ctx = consoleAudio();
  if (!ctx) return;
  try {
    await ctx.resume();
  } catch {
    // Refused: the button stays, and the next click tries again.
  }
  playChime(ctx);
  soundChanged();
};

/**
 * A short three-note chime, repeated every 2.5 s while `active`, made with the Web Audio API (no
 * audio files). Silent until sounds are on (the top bar's "Turn on sounds", or any click or key press).
 */
export function useAlertSound(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const ctx = consoleAudio();
    if (!ctx) return;
    const chime = () => playChime(ctx);
    chime();
    const interval = setInterval(chime, 2500);
    return () => clearInterval(interval);
  }, [active]);
}

/**
 * The same chime played once per call (alerts that ring once, 0095). Plays once sounds are on, even
 * with the tab behind others.
 */
export function useChimeOnce(): () => void {
  useEffect(() => {
    // Set up on mount, so the first click anywhere unmutes it before an alert comes.
    consoleAudio();
  }, []);
  return useCallback(() => {
    const ctx = consoleAudio();
    if (ctx) playChime(ctx);
  }, []);
}
