"use client";

import { APP_DOWNLOAD_OFF, APP_DOWNLOAD_QR_PATH, appPopupBlocked, appPopupDue, createAppDownloadApi, visitorDevice, type VisitorDevice } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { create } from "zustand";

import { useLocationModal } from "@/components/location/LocationModal";
import { useLocation } from "@/stores/location";
import { analytics } from "@/lib/analytics";
import { useDialog } from "@/lib/dialog";
import { supabase } from "@/lib/supabase";

// "Get the app" (0095): Console > Settings > App download on the website switches it on and holds
// the link. Off (or not readable): nothing here shows.

const appDownloadApi = createAppDownloadApi(supabase);
const SHOWN_KEY = "ration.getAppShownAt";
// Also kept in memory: where storage is blocked it still opens only once per visit.
let shownThisVisit = false;

/** When the popup last opened by itself in this browser (null when never, or storage is blocked). */
const readShown = (): string | null => {
  try {
    return window.localStorage.getItem(SHOWN_KEY);
  } catch {
    return null;
  }
};
const markShown = () => {
  shownThisVisit = true;
  try {
    window.localStorage.setItem(SHOWN_KEY, String(Date.now()));
  } catch {
    // Private windows may refuse: the popup may then show again on the next visit, nothing worse.
  }
};

/** The setting, read once per visit (and again after five minutes). */
export const useAppDownload = () => {
  const q = useQuery({ queryKey: ["app-download"], queryFn: appDownloadApi.link, staleTime: 5 * 60_000 });
  return q.data ?? APP_DOWNLOAD_OFF;
};

/** The visitor's device; null on the server and in the first render, so the page hydrates cleanly. */
const noop = () => () => undefined;
const useDevice = (): VisitorDevice | null =>
  useSyncExternalStore(noop, () => visitorDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0), () => null);

/** How the popup opened: by itself, or from the top bar's button (the download clicks say which). */
type OpenedFrom = "popup" | "top_bar";
const useGetTheApp = create<{ openedFrom: OpenedFrom | null; open: (from: OpenedFrom) => void; close: () => void }>((set) => ({
  openedFrom: null,
  open: (from) => set({ openedFrom: from }),
  close: () => set({ openedFrom: null }),
}));

/** The top bar's "Get the app" button: on every page while the setting is on. */
export function GetTheAppButton() {
  const { on } = useAppDownload();
  const open = useGetTheApp((s) => s.open);
  if (!on) return null;
  return (
    <button
      type="button"
      onClick={() => open("top_bar")}
      className="relative flex cursor-pointer items-center gap-1.5 rounded-xl bg-card px-3 py-2 text-sm font-bold text-primary-ink ring-2 ring-gold hover:bg-cream"
    >
      <span className="absolute -right-1 -top-1 flex h-3 w-3" aria-hidden>
        <span className="absolute inline-flex h-full w-full rounded-full bg-gold opacity-75 motion-safe:animate-ping" />
        <span className="relative inline-flex h-3 w-3 rounded-full bg-gold" />
      </span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden className="hidden sm:block"><path d="M17 1H7a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3a2 2 0 0 0-2-2Zm0 18H7V5h10v14Zm-5 3a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z" /></svg>
      Get the app
    </button>
  );
}

/**
 * The big popup: once per visitor by itself (again after 7 days), and whenever the top bar's button
 * is pressed. A card at the bottom on phones, a box in the middle on computers. Never by itself on
 * checkout, payment or login pages, or over the location picker.
 */
export function GetTheAppPopup() {
  const { on, link } = useAppDownload();
  const device = useDevice();
  const pathname = usePathname();
  const locationOpen = useLocationModal((s) => s.isOpen);
  const { openedFrom, open, close } = useGetTheApp();
  // Honest while Opening soon (waitlist build): no "groceries in minutes" before a store opens.
  const soonOn = useLocation((s) => !!s.openingSoon?.on);

  // By itself: a moment after the page settles, when it is due and the page allows it.
  useEffect(() => {
    if (!on || !link || !device || openedFrom || locationOpen || shownThisVisit || appPopupBlocked(pathname) || !appPopupDue(readShown())) return;
    const t = setTimeout(() => {
      markShown();
      open("popup");
    }, 1500);
    return () => clearTimeout(t);
  }, [on, link, device, openedFrom, locationOpen, pathname, open]);

  // Moving to checkout or login closes the popup that opened by itself.
  useEffect(() => {
    if (openedFrom === "popup" && appPopupBlocked(pathname)) close();
  }, [openedFrom, pathname, close]);

  const shown = !!openedFrom && on && !!link && !!device;
  const box = useDialog(shown, close);
  if (!shown) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="get-the-app-title" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} tabIndex={-1} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-sheet bg-page p-6 outline-none sm:rounded-sheet">
        <div className="flex items-start gap-3">
          <Image src="/logo.png" alt="" width={56} height={56} className="h-14 w-14 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 id="get-the-app-title" className="text-xl font-extrabold">{device === "ios" ? "iPhone app coming soon" : "Get the RationMart app"}</h2>
            <p className="mt-1 text-sm text-muted">
              {device === "ios" ? "The RationMart app is on Android for now. Everything works here on the website too." : soonOn ? "Browse the whole shop, join the list and get offers first in the app." : "Groceries in minutes, your orders live on the map, and offers first in the app."}
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-2xl leading-none text-muted hover:bg-sunken hover:text-ink">×</button>
        </div>
        {device === "android" ? <AndroidDownload link={link!} from={openedFrom!} /> : device === "ios" ? (
          <button type="button" onClick={close} className="mt-5 w-full rounded-xl bg-primary px-4 py-3 text-center font-semibold text-white hover:bg-primary-dark">Explore on the website</button>
        ) : <QrDownload link={link!} />}
        {device === "ios" ? null : <button type="button" onClick={close} className="mt-3 w-full py-2 text-center text-sm font-semibold text-primary-ink hover:underline">Not now</button>}
      </div>
    </div>
  );
}

function AndroidDownload({ link, from }: { link: string; from: OpenedFrom }) {
  return (
    <>
      <a
        href={link}
        className="mt-5 block w-full rounded-xl bg-primary px-4 py-3 text-center font-semibold text-white hover:bg-primary-dark"
        onClick={() => {
          // Downloads counted for Reports > Usage (no personal details).
          analytics.track({ event: "app_download", payload: { from, device: "android" } });
          void analytics.flush();
        }}
      >
        Download the app
      </a>
      <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm text-muted">
        <li>Tap <b className="text-ink">Download the app</b> and open the file when it finishes.</li>
        <li>Android warns about apps from outside the Play Store; that is expected. Tap <b className="text-ink">Settings</b>, allow installing from your browser, and go back.</li>
        <li>Tap <b className="text-ink">Install</b>, then open RationMart.</li>
      </ol>
    </>
  );
}

/**
 * On a computer: a QR code, made in the browser (the qrcode package the download page uses). It points
 * to this website's short address (rationmart.in/get-app, 0101), which counts the scan and passes the
 * phone on to the download link, so scans are counted beside the phones' taps. Remade when the link changes.
 */
function QrDownload({ link }: { link: string }) {
  const [qr, setQr] = useState<{ link: string; svg: string } | null>(null);
  useEffect(() => {
    let live = true;
    import("qrcode")
      .then((m) => m.default.toString(`${window.location.origin}${APP_DOWNLOAD_QR_PATH}`, { type: "svg", margin: 1, width: 200, errorCorrectionLevel: "M" }))
      .then((svg) => { if (live) setQr({ link, svg }); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [link]);
  return (
    <figure className="mt-5 flex flex-col items-center gap-2">
      {qr?.link === link ? (
        // The SVG comes from the qrcode package, built from this website's own address.
        <div className="h-[200px] w-[200px] rounded-lg bg-white p-2" role="img" aria-label="QR code to download the RationMart app" dangerouslySetInnerHTML={{ __html: qr.svg }} />
      ) : <div className="h-[200px] w-[200px] animate-pulse rounded-lg bg-sunken" aria-hidden />}
      <figcaption className="text-center text-sm text-muted">Scan with your Android phone&apos;s camera to download the app. On an iPhone? The iPhone app is coming soon.</figcaption>
    </figure>
  );
}
