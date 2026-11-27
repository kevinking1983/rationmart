"use client";

import type { AreaWaitlistView } from "@ration/api";
import { Map as MLMap, Marker, NavigationControl } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { fmtDate } from "@/components/ui";
import { mapStyle } from "@/lib/maplibre";

/** The sign-ups on a map: waiting in gold, told in grey; dark stores and godowns as squares. */
export function WaitlistMap({ view }: { view: AreaWaitlistView }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const [unavailable] = useState(() => typeof document !== "undefined" && !document.createElement("canvas").getContext("webgl2") && !document.createElement("canvas").getContext("webgl"));
  useEffect(() => {
    if (!box.current || map.current || unavailable) return;
    const first = view.signups[0] ?? view.stores[0];
    const m = new MLMap({ container: box.current, style: mapStyle(), center: first ? [first.lng, first.lat] : [78.4867, 17.385], zoom: 10, attributionControl: { compact: true } });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // Created once; the points are drawn by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach((x) => x.remove());
    const dot = (colour: string, title: string, square = false) => {
      const el = document.createElement("div");
      el.title = title;
      el.style.cssText = `width:${square ? 14 : 12}px;height:${square ? 14 : 12}px;border-radius:${square ? "3px" : "9999px"};background:${colour};border:2px solid var(--card);box-shadow:0 0 2px rgba(0,0,0,.5)`;
      return el;
    };
    markers.current = [
      ...view.stores.map((s) => new Marker({ element: dot("var(--primary-dark)", `${s.name} (${s.code}): ${s.waiting} waiting in its area`, true) }).setLngLat([s.lng, s.lat]).addTo(m)),
      ...view.signups.map((w) => new Marker({ element: dot(w.notified_at ? "var(--muted)" : "var(--gold)", `${w.area ?? "Signed up"} · ${fmtDate(w.created_at)}${w.notified_at ? ` · told (${w.notified_store ?? "a store"})` : " · waiting"}`) }).setLngLat([w.lng, w.lat]).addTo(m)),
    ];
  }, [view]);
  if (unavailable) return <p className="text-sm text-muted">The map needs WebGL, which this browser does not have. The list below has every sign-up.</p>;
  return <div ref={box} className="h-80 w-full overflow-hidden rounded-lg border border-line" />;
}

