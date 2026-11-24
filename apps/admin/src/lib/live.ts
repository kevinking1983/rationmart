"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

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

/**
 * A short three-note chime, repeated every 2.5 s while `active`, made with the Web Audio API (no
 * audio files). Browsers keep audio muted until the person has clicked or typed on the page, so
 * the first click or key press anywhere also unmutes it.
 */
export function useAlertSound(active: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!active || typeof window.AudioContext === "undefined") return;
    const ctx = (ctxRef.current ??= new AudioContext());
    const chime = () => playChime(ctx);
    const unlock = () => void ctx.resume().catch(() => undefined);
    chime();
    const interval = setInterval(chime, 2500);
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      clearInterval(interval);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [active]);

  useEffect(
    () => () => {
      void ctxRef.current?.close();
      ctxRef.current = null;
    },
    [],
  );
}

/**
 * The same chime played once per call (alerts that ring once, 0095). The audio is set up on mount and
 * unmuted by the first click or key press, so a later alert can play even with the tab behind others.
 */
export function useChimeOnce(): () => void {
  const ctxRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (typeof window.AudioContext === "undefined") return;
    const ctx = (ctxRef.current ??= new AudioContext());
    const unlock = () => void ctx.resume().catch(() => undefined);
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      void ctx.close();
      ctxRef.current = null;
    };
  }, []);
  return useCallback(() => {
    if (ctxRef.current) playChime(ctxRef.current);
  }, []);
}
