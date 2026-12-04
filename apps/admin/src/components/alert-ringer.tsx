"use client";

import type { RingingAlert } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { controls } from "@/lib/api";
import { useChimeOnce } from "@/lib/live";

import { Button, fmtTime } from "./ui";

// Cold-wait, road-map, no-rider (checkout build, 0156) riders' Emergency (riders build, 0163) and failed-refund (money build, 0161) alerts ring in the Console (0095): while any Console page is open, a new one
// plays the new-order chime once and shows a browser pop-up (or, without permission, a banner here).
// Before, they showed only on the Dashboard's Alerts card, where nobody might be looking.

const RUNG_KEY = "ration.console.rungAlerts";
const ASKED_KEY = "ration.console.popupsAsked";

const readList = (key: string): string[] => {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: this tab still remembers (below); another tab may ring the same alert again.
  }
};

// Each alert rings once: remembered in this browser (shared by its tabs), and in memory.
const rungHere = new Set<string>();
const alreadyRung = (id: string) => rungHere.has(id) || readList(RUNG_KEY).includes(id);
const markRung = (ids: string[]) => {
  ids.forEach((id) => rungHere.add(id));
  write(RUNG_KEY, JSON.stringify([...readList(RUNG_KEY).filter((id) => !ids.includes(id)), ...ids].slice(-300)));
};

const notificationsSupported = () => typeof window !== "undefined" && "Notification" in window;

/** The words for an alert, the same as on the Dashboard's Alerts card. */
const describe = (a: RingingAlert): { title: string; body: string; href: string } => {
  const d = a.details as { order_id?: string; order_number?: string; since?: string; cold?: string; why?: string; slot_start?: string; minutes?: number; amount?: number };
  // riders build (0163, R54): a rider pressed Emergency; the red banner at the top has the details and Mark handled.
  if (a.kind === "sos") {
    const s = a.details as { rider?: string; order_number?: string | null };
    return {
      title: "Emergency from a rider",
      body: `${s.rider ?? "A rider"} pressed Emergency at ${d.since ? fmtTime(d.since) : "—"}${s.order_number ? ` · order #${s.order_number}` : ""}. Call them now, then mark it handled.`,
      href: d.order_id ? `/orders/${d.order_id}` : "/",
    };
  }
  // money build (0161): a refund the gateway could not make; settled on Support > Failed refunds.
  if (a.kind === "refund_failed") {
    return {
      title: "A refund failed",
      body: `${typeof d.amount === "number" ? formatInr(d.amount) : "A refund"} for order #${d.order_number ?? "—"} did not go through. Try it again or pay it by bank or UPI transfer.`,
      href: "/support/refunds",
    };
  }
  // checkout build (0156): the rider is tried again every minute; past the setting the Console is told.
  if (a.kind === "no_rider") {
    return {
      title: "No rider yet",
      body: `Order #${d.order_number ?? "—"} has waited for a rider since ${d.since ? fmtTime(d.since) : "—"}${a.store_code ? ` · ${a.store_code}` : ""}. It is tried again every minute; give it a rider by hand if one is free.`,
      href: d.order_id ? `/orders/${d.order_id}` : "/control-room",
    };
  }
  if (a.kind === "road_map") {
    return {
      title: `Road map engine is ${d.why === "down" ? "down" : "off"}: plan not released`,
      body: `${a.store_name ?? "Godown"}${d.slot_start ? `, slot ${fmtTime(d.slot_start)}` : ""}. Start the road map on the PC (road-map status); the plan is made again within 10 minutes.`,
      href: "/ops/two-day",
    };
  }
  return {
    title: "Cold items waiting",
    body: `Order #${d.order_number ?? "—"}: ${d.cold === "frozen" ? "frozen" : "chilled"} items packed since ${d.since ? fmtTime(d.since) : "—"}${a.store_code ? ` · ${a.store_code}` : ""}. Send it out first.`,
    href: d.order_id ? `/orders/${d.order_id}` : "/",
  };
};

export function ConsoleAlertRinger() {
  const router = useRouter();
  const ring = useChimeOnce();
  // Alerts shown on this page when the browser's pop-ups are not allowed (until closed here or seen).
  const [banner, setBanner] = useState<RingingAlert[]>([]);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() => (notificationsSupported() ? Notification.permission : "unsupported"));
  const [asked, setAsked] = useState(() => typeof window === "undefined" || readList(ASKED_KEY).length > 0);

  // New alerts ring as the answer arrives (once each): the chime, then a browser pop-up or the banner.
  const onAnswer = useRef<(open: RingingAlert[]) => void>(() => undefined);
  useEffect(() => {
    onAnswer.current = (open) => {
      // riders build (0163, R54): a rider's Emergency chimes at every check until an admin marks it handled.
      const emergency = open.some((a) => a.kind === "sos");
      const fresh = open.filter((a) => !alreadyRung(a.id));
      if (!fresh.length) {
        if (emergency) ring();
        return;
      }
      markRung(fresh.map((a) => a.id));
      ring();
      const toBanner: RingingAlert[] = [];
      if (notificationsSupported() && Notification.permission === "granted") {
        for (const a of fresh.slice(0, 3)) {
          const t = describe(a);
          try {
            const n = new Notification(t.title, { body: t.body, tag: `ration-alert-${a.id}`, icon: "/logo.png", requireInteraction: a.kind === "sos" }); // the trademark coin (Console has no /icon.png)
            n.onclick = () => {
              window.focus();
              router.push(t.href);
              n.close();
            };
          } catch {
            // Some browsers allow pop-ups only from a service worker: the banner takes over.
            toBanner.push(a);
          }
        }
        toBanner.push(...fresh.slice(3));
      } else {
        toBanner.push(...fresh);
      }
      // An Emergency already has its own red banner on every page (SosBanner, with Mark handled).
      const banners = toBanner.filter((a) => a.kind !== "sos");
      if (banners.length) setBanner((b) => [...b, ...banners.filter((a) => !b.some((x) => x.id === a.id))]);
    };
  }, [ring, router]);
  // Polled in the background too, so it rings while the Console tab is behind others.
  const alerts = useQuery({
    queryKey: ["console-alerts-ring"],
    queryFn: async () => {
      const open = await controls.alerts.toRing();
      onAnswer.current(open);
      return open;
    },
    refetchInterval: 20_000,
    refetchIntervalInBackground: true,
  });

  // Seen ones (closed or marked seen elsewhere) leave the banner.
  const shown = banner.filter((x) => (alerts.data ?? []).some((a) => a.id === x.id));

  const askPermission = async () => {
    write(ASKED_KEY, JSON.stringify(["asked"]));
    setAsked(true);
    if (!notificationsSupported()) return;
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      setPermission(Notification.permission);
    }
  };
  const noThanks = () => {
    write(ASKED_KEY, JSON.stringify(["declined"]));
    setAsked(true);
  };

  return (
    <>
      {permission === "default" && !asked ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-accent bg-accent-tint px-4 py-2 text-sm" role="region" aria-label="Alert pop-ups">
          <span className="min-w-0 flex-1">Get a pop-up and a sound when a rider presses Emergency, cold items wait for a rider, an order has no rider yet or the road map is off, even while this tab is behind others?</span>
          <Button size="sm" onClick={() => void askPermission()}>Turn on pop-ups</Button>
          <Button size="sm" variant="ghost" onClick={noThanks}>No thanks</Button>
        </div>
      ) : null}
      {shown.length ? (
        <div className="space-y-1 border-b-4 border-danger bg-danger-tint px-4 py-2 text-sm" role="alert">
          {shown.map((a) => {
            const t = describe(a);
            return (
              <div key={a.id} className="flex flex-wrap items-center gap-2">
                <b className="text-danger">{t.title}.</b>
                <span className="min-w-0 flex-1">{t.body}</span>
                <Link href={t.href} className="font-semibold text-primary">Open</Link>
                <Link href="/" className="font-semibold text-primary">Alerts</Link>
                <button type="button" className="px-2 text-lg leading-none text-muted hover:text-ink" aria-label="Close this alert here" onClick={() => setBanner((b) => b.filter((x) => x.id !== a.id))}>×</button>
              </div>
            );
          })}
          {permission === "denied" ? <p className="text-xs text-muted">Browser pop-ups are blocked for the Console; alerts show here instead. No sound? Press <b>Turn on sounds</b> at the top.</p> : null}
        </div>
      ) : null}
    </>
  );
}
