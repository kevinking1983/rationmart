"use client";

import { appSchemeUrl, visitorDevice } from "@ration/api";
import Image from "next/image";
import Link from "next/link";
import { useSyncExternalStore } from "react";

import { useAppDownload } from "@/components/layout/GetTheApp";
import { useLocation } from "@/stores/location";

// forothers build (0120), restyled by w-account: a shared order (/track/<token>) opened in a browser: open
// it in the app, or get the app first. A shared order (livemap) shows its live map and status on the
// website too, with the same app buttons under it (AppButtons). "Ask them for their location"
// (/where/<token>) is answered on the website itself since the customer build (WhereAnswer).

const noop = () => () => undefined;
const useIsIphone = () => useSyncExternalStore(noop, () => visitorDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0) === "ios", () => false);

export function OpenInApp({ path, title, body, eyebrow }: { path: string; title: string; body: string; eyebrow?: string }) {
  // Honest while Opening soon (waitlist build).
  const soon = useLocation((s) => s.openingSoon);
  return (
    <div className="mx-auto max-w-md space-y-5 py-10 text-center">
      <div className="rounded-tile bg-primary-dark px-5 pb-6 pt-7 text-on-primary">
        <Image src="/logo.png" alt="" width={56} height={56} className="mx-auto h-14 w-14" />
        {eyebrow ? <p className="mt-3 text-small font-extrabold uppercase tracking-wide text-gold-on-green">{eyebrow}</p> : null}
        <h1 className="mt-1 text-title font-extrabold leading-tight">{title}</h1>
        <p className="mt-2 text-body text-on-primary-muted">{body}</p>
      </div>
      <AppButtons path={path} />
      <p className="text-body text-muted">
        Meanwhile, <Link href="/" className="font-bold text-primary-ink underline">look around RationMart</Link>{soon?.on ? `: ${soon.city}'s daily needs and monthly ration, opening soon.` : ": daily needs in minutes, monthly ration in two days."}
      </p>
    </div>
  );
}

/** "Open in the RationMart app" and "Get it here" (or the iPhone note); also under a shared order's live map (livemap). */
export function AppButtons({ path }: { path: string }) {
  const { on, link } = useAppDownload();
  const iphone = useIsIphone();
  return (
    <>
      {iphone ? (
        <p className="rounded-box bg-sunken p-4 text-body text-muted">The RationMart app is on Android for now; the iPhone app is coming soon.</p>
      ) : (
        <div className="space-y-3">
          {/* The app's own link: opens the same screen when the app is installed. */}
          <a href={appSchemeUrl("ration", path)} className="block w-full rounded-xl bg-primary px-4 py-3 font-extrabold text-on-primary hover:bg-primary-dark">
            Open in the RationMart app
          </a>
          <a href={on && link ? link : "/download"} className="block w-full rounded-xl border-[1.5px] border-primary-ink bg-card px-4 py-3 font-extrabold text-primary-ink hover:bg-mint">
            Don&apos;t have the app? Get it here
          </a>
          <p className="text-caption text-muted">After installing, log in and tap the link again.</p>
        </div>
      )}
    </>
  );
}
