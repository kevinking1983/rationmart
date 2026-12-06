"use client";

// reports build (0192, point 157): the map of Stores > Where people want us, on the Console's MapLibre map (as the
// Stores and waitlist maps). Loaded only in the browser (next/dynamic, ssr off).
import { busyShare, heatPoints, type ExpansionMap } from "@ration/api";
import { LngLatBounds, Map as MLMap, Marker, NavigationControl, type GeoJSONSource } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { mapStyle } from "@/lib/maplibre";

/** A theme colour for the map's layers (they need a colour, not a CSS variable). */
const colour = (name: string, fallback: string) => {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
};

const empty = { type: "FeatureCollection" as const, features: [] };

const areas = (m: ExpansionMap) => ({
  type: "FeatureCollection" as const,
  features: m.stores
    .filter((s) => s.area)
    .map((s) => ({ type: "Feature" as const, properties: { busy: busyShare(m.stores, s) }, geometry: s.area as never })),
});

const spots = (m: ExpansionMap) => ({
  type: "FeatureCollection" as const,
  features: m.waitlist.map((w) => ({ type: "Feature" as const, properties: { told: w.told ? 1 : 0 }, geometry: { type: "Point" as const, coordinates: [w.lng, w.lat] } })),
});

/**
 * The cells where a check found no store as a heat map (the more days, the hotter), the households' waitlist spots
 * (gold; told ones grey), and each dark store's and godown's area shaded by today's orders (darker: busier).
 */
export function ExpansionMapView({ map: data, section, show }: { map: ExpansionMap; section: "all" | "ten_min" | "two_day"; show: { areas: boolean; waitlist: boolean } }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  const [unavailable] = useState(() => typeof document !== "undefined" && !document.createElement("canvas").getContext("webgl2") && !document.createElement("canvas").getContext("webgl"));

  useEffect(() => {
    if (!box.current || map.current || unavailable) return;
    const first = data.stores[0] ?? data.cells[0];
    const m = new MLMap({ container: box.current, style: mapStyle(), center: first ? [first.lng, first.lat] : [78.4867, 17.385], zoom: 10, attributionControl: { compact: true } });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => {
      const primary = colour("--primary", "#20543b");
      m.addSource("areas", { type: "geojson", data: empty });
      m.addLayer({ id: "areas-fill", type: "fill", source: "areas", paint: { "fill-color": primary, "fill-opacity": ["interpolate", ["linear"], ["get", "busy"], 0, 0.06, 1, 0.4] } });
      m.addLayer({ id: "areas-line", type: "line", source: "areas", paint: { "line-color": primary, "line-width": 1.5, "line-opacity": 0.7 } });
      m.addSource("cells", { type: "geojson", data: empty });
      m.addLayer({
        id: "cells-heat", type: "heatmap", source: "cells",
        paint: {
          "heatmap-weight": ["interpolate", ["linear"], ["get", "w"], 0, 0, 10, 1],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 9, 12, 13, 30, 16, 60],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 9, 1, 15, 2],
          "heatmap-opacity": 0.8,
        },
      });
      m.addSource("waitlist", { type: "geojson", data: empty });
      m.addLayer({
        id: "waitlist-dots", type: "circle", source: "waitlist",
        paint: { "circle-radius": 5, "circle-color": ["case", ["==", ["get", "told"], 1], colour("--muted", "#5f6b60"), colour("--gold", "#d9a441")], "circle-stroke-width": 1.5, "circle-stroke-color": "#ffffff" },
      });
      setReady(true);
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // Created once; the data is drawn by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource("cells") as GeoJSONSource | undefined)?.setData(heatPoints(data.cells, section));
    (m.getSource("areas") as GeoJSONSource | undefined)?.setData(show.areas ? areas(data) : empty);
    (m.getSource("waitlist") as GeoJSONSource | undefined)?.setData(show.waitlist ? spots(data) : empty);
    markers.current.forEach((x) => x.remove());
    markers.current = show.areas
      ? data.stores.map((s) => {
          const el = document.createElement("div");
          el.textContent = String(s.orders_today);
          el.title = `${s.name} (${s.code}): ${s.orders_today} orders today`;
          el.style.cssText = `background:var(--primary-dark);color:var(--on-primary);border-radius:${s.kind === "godown" ? "4px" : "9999px"};min-width:22px;height:22px;padding:0 5px;font:700 11px/22px sans-serif;text-align:center;border:2px solid var(--card)`;
          return new Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(m);
        })
      : [];
    // Fit once to what there is to see.
    if (!fitted.current) {
      const pts: [number, number][] = [...data.stores.map((s) => [s.lng, s.lat] as [number, number]), ...data.cells.slice(0, 500).map((c) => [c.lng, c.lat] as [number, number]), ...data.waitlist.map((w) => [w.lng, w.lat] as [number, number])];
      if (pts.length > 1) {
        const b = new LngLatBounds(pts[0], pts[0]);
        pts.forEach((p) => b.extend(p));
        m.fitBounds(b, { padding: 40, maxZoom: 14, duration: 0 });
        fitted.current = true;
      }
    }
  }, [data, section, show.areas, show.waitlist, ready]);

  if (unavailable) return <p className="text-sm text-muted">This browser cannot show maps. The busiest cells and the stores are listed below.</p>;
  return <div ref={box} className="h-[28rem] w-full overflow-hidden rounded-box border border-line" />;
}
