"use client";

import { humanCheckMessage, humanCheckOn } from "@ration/api";
import { useState } from "react";

import { HumanCheck } from "@/components/auth/HumanCheck";
import { env } from "@/lib/env";
import { word } from "@ration/shared/src/words";

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
  }
}

/**
 * The "are you human?" check for an app's web view (point 61; mockup Login-Web-HumanCheck). Kept for
 * a later app version with a web view: today the check is on for the website and the Console only
 * (decided 28 Nov 2026) and neither app opens this page. The website is a host the Turnstile widget
 * allows; the page posts the token back to the app. It covers the whole screen so nothing else shows.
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
      <div className="flex max-w-sm flex-col items-center space-y-3 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-mint text-primary-ink" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4" /></svg>
        </span>
        <h1 className="text-heading font-black">{word("humanCheck.oneQuickCheck")}</h1>
        {!humanCheckOn(env.turnstileSiteKey) ? (
          <p className="text-body text-muted">{word("humanCheck.noCheckIsNeeded")}</p>
        ) : done ? (
          <p className="text-body text-muted">{word("humanCheck.doneGoingBackTo")}</p>
        ) : (
          <>
            <p className="text-body text-muted">{word("humanCheck.thisKeepsLoginCodes")}</p>
            <HumanCheck siteKey={env.turnstileSiteKey} onToken={onToken} className="flex min-h-[65px] justify-center" />
          </>
        )}
      </div>
    </div>
  );
}
