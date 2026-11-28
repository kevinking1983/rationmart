"use client";

import { humanCheckMessage, humanCheckOn } from "@ration/api";
import { useState } from "react";

import { HumanCheck } from "@/components/auth/HumanCheck";
import { env } from "@/lib/env";

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
  }
}

/**
 * The "are you human?" check for the apps (point 61): the customer and delivery apps open this page
 * in a web view (the website is a host the Turnstile widget allows) and get the token it posts
 * back, for their login-code request. It covers the whole screen so nothing else shows.
 */
export default function HumanCheckPage() {
  const [done, setDone] = useState(false);
  const onToken = (token: string | null) => {
    if (!token) return;
    window.ReactNativeWebView?.postMessage(humanCheckMessage(token));
    setDone(true);
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-card p-4">
      <div className="max-w-sm space-y-3 text-center">
        <h1 className="text-heading font-black">One quick check</h1>
        {!humanCheckOn(env.turnstileSiteKey) ? (
          <p className="text-body text-muted">No check is needed right now.</p>
        ) : done ? (
          <p className="text-body text-muted">Done. Going back to the app…</p>
        ) : (
          <>
            <p className="text-body text-muted">This keeps login codes for real people.</p>
            <HumanCheck siteKey={env.turnstileSiteKey} onToken={onToken} className="flex min-h-[65px] justify-center" />
          </>
        )}
      </div>
    </div>
  );
}
