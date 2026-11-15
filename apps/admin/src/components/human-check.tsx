"use client";

import { TURNSTILE_SCRIPT_URL, humanCheckOn } from "@ration/api";
import { useEffect, useRef } from "react";

/**
 * "Are you human?" (Cloudflare Turnstile) before a login code is sent (point 61), as on the website. Draws nothing
 * and gives no token when the build has no site key: login works as before. A token is good for
 * one request, so the page changes resetKey after each request and the widget runs again.
 */
type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<void> | null = null;
const loadScript = (): Promise<void> =>
  (loading ??= new Promise<void>((resolve, reject) => {
    if (window.turnstile) return resolve();
    const s = document.createElement("script");
    s.src = TURNSTILE_SCRIPT_URL;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("The check could not load"));
    };
    document.head.appendChild(s);
  }));

export function HumanCheck({ siteKey, onToken, resetKey = 0, className = "" }: { siteKey: string; onToken: (token: string | null) => void; resetKey?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  useEffect(() => {
    callback.current = onToken;
  }, [onToken]);
  useEffect(() => {
    if (!humanCheckOn(siteKey) || !box.current) return;
    let id: string | null = null;
    let gone = false;
    callback.current(null);
    loadScript()
      .then(() => {
        if (gone || !box.current || !window.turnstile) return;
        id = window.turnstile.render(box.current, {
          sitekey: siteKey,
          action: "login",
          callback: (token: string) => callback.current(token),
          "expired-callback": () => callback.current(null),
          "error-callback": () => callback.current(null),
        });
      })
      .catch(() => callback.current(null));
    return () => {
      gone = true;
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [siteKey, resetKey]);
  if (!humanCheckOn(siteKey)) return null;
  return <div ref={box} className={className} />;
}
