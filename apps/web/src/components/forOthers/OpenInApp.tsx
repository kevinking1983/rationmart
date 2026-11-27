"use client";

import { appSchemeUrl, visitorDevice } from "@ration/api";
import Image from "next/image";
import Link from "next/link";
import { useSyncExternalStore } from "react";

import { useAppDownload } from "@/components/layout/GetTheApp";

// forothers build (0120): a shared order (/track/<token>) or "Ask them for their location"
// (/where/<token>) opened in a browser. Both need the RationMart app (no SMS, no web view of the
// order), so this page only says so: open it in the app, or get the app first.

const noop = () => () => undefined;
const useIsIphone = () => useSyncExternalStore(noop, () => visitorDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0) === "ios", () => false);

export function OpenInApp({ path, title, body }: { path: string; title: string; body: string }) {
  const { on, link } = useAppDownload();
  const iphone = useIsIphone();
  return (
    <div className="mx-auto max-w-md space-y-5 py-10 text-center">
      <Image src="/logo-mark.png" alt="" width={64} height={64} className="mx-auto h-16 w-16" />
      <div>
        <h1 className="text-2xl font-extrabold">{title}</h1>
        <p className="mt-2 text-muted">{body}</p>
      </div>
      {iphone ? (
        <p className="rounded-card bg-surface-muted p-4 text-sm text-muted">The RationMart app is on Android for now; the iPhone app is coming soon.</p>
      ) : (
        <div className="space-y-3">
          {/* The app's own link: opens the same screen when the app is installed. */}
          <a href={appSchemeUrl("ration", path)} className="block w-full rounded-xl bg-primary px-4 py-3 font-semibold text-white hover:bg-primary-dark">
            Open in the RationMart app
          </a>
          <a href={on && link ? link : "/download"} className="block w-full rounded-xl bg-surface px-4 py-3 font-semibold text-primary ring-1 ring-border hover:bg-primary-tint">
            Don&apos;t have the app? Get it here
          </a>
          <p className="text-xs text-muted">After installing, log in and tap the link again.</p>
        </div>
      )}
      <p className="text-sm text-muted">
        Meanwhile, <Link href="/" className="font-semibold text-primary underline">look around RationMart</Link>: daily needs in minutes, monthly ration in two days.
      </p>
    </div>
  );
}
