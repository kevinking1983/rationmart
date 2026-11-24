"use client";

import { useEffect } from "react";

/** Registers the service worker that shows the offline page (public/sw.js); production builds only. */
export function InstallableSite() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Without it the website works as before; only the offline page is missing.
    });
  }, []);
  return null;
}
