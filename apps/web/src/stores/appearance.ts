"use client";

import { resolveScheme, type AppearanceMode, type ColorScheme } from "@ration/shared";
import { useEffect, useSyncExternalStore } from "react";

import { APPEARANCE_KEY, EASY_KEY, isAppearanceMode } from "@/lib/appearance";

// The visitor's Light / Dark / Auto and Easy mode, read from this browser's storage. Every page
// reads them through useAppearance(); <AppearanceSync /> (providers.tsx) keeps <html data-theme>
// in step when the choice or, with Auto, the browser's own setting changes.

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  // Another tab changed it: follow.
  const onStorage = (e: StorageEvent) => {
    if (e.key === APPEARANCE_KEY || e.key === EASY_KEY) fn();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
};
const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked (a private window): the choice lasts until the page is closed.
  }
  listeners.forEach((fn) => fn());
};

let memoryMode: AppearanceMode | null = null;
let memoryEasy: boolean | null = null;
const getMode = (): AppearanceMode => {
  const saved = read(APPEARANCE_KEY);
  return isAppearanceMode(saved) ? saved : (memoryMode ?? "auto");
};
const getEasy = (): boolean => {
  const saved = read(EASY_KEY);
  return saved === null ? (memoryEasy ?? false) : saved === "1";
};

const DARK_QUERY = "(prefers-color-scheme: dark)";
const subscribeSystem = (fn: () => void) => {
  const mq = window.matchMedia(DARK_QUERY);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
};
const getSystem = (): ColorScheme => (window.matchMedia(DARK_QUERY).matches ? "dark" : "light");

export interface Appearance {
  /** What the visitor chose: Light, Dark or Auto (Auto follows the browser). */
  mode: AppearanceMode;
  /** What is drawn now. */
  scheme: ColorScheme;
  dark: boolean;
  /** Bigger text and fewer buttons (pages decide which rows to hide). */
  easyMode: boolean;
  setMode: (mode: AppearanceMode) => void;
  setEasyMode: (on: boolean) => void;
}

const setMode = (mode: AppearanceMode) => {
  memoryMode = mode;
  write(APPEARANCE_KEY, mode);
};
const setEasyMode = (on: boolean) => {
  memoryEasy = on;
  write(EASY_KEY, on ? "1" : "0");
};

/** Light / Dark / Auto and Easy mode. The server and the first render say Auto and light (no hydration mismatch). */
export function useAppearance(): Appearance {
  const mode = useSyncExternalStore(subscribe, getMode, () => "auto" as const);
  const easyMode = useSyncExternalStore(subscribe, getEasy, () => false);
  const system = useSyncExternalStore(subscribeSystem, getSystem, () => "light" as const);
  const scheme = resolveScheme(mode, system);
  return { mode, scheme, dark: scheme === "dark", easyMode, setMode, setEasyMode };
}

/** Keeps <html data-theme> and data-easy in step after the first paint (the inline script did the first). */
export function AppearanceSync() {
  const { scheme, easyMode } = useAppearance();
  useEffect(() => {
    // Read afresh, not from the render: while hydrating, the render still holds the server's "light".
    const html = document.documentElement;
    html.setAttribute("data-theme", resolveScheme(getMode(), getSystem()));
    if (getEasy()) html.setAttribute("data-easy", "1");
    else html.removeAttribute("data-easy");
  }, [scheme, easyMode]);
  return null;
}
