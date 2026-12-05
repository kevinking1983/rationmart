import type { Metadata } from "next";
import { word } from "@ration/shared/src/words";

export const metadata: Metadata = { title: word("offline.youAreOffline"), robots: { index: false } };

/** Shown by the installed website (the service worker, public/sw.js) when a page cannot load without the internet. */
export default function OfflinePage() {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center">
      <p className="text-4xl" aria-hidden>📶</p>
      <h1 className="text-title font-black">{word("offline.youAreOffline")}</h1>
      <p className="max-w-sm text-muted">{word("offline.rationmartNeedsTheInternet")}</p>
      {/* A plain link: it works even when the page's scripts could not load (offline). */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="rounded-xl bg-primary px-4 py-2 font-extrabold text-on-primary hover:bg-primary-dark">{word("common.tryAgain")}</a>
    </div>
  );
}
