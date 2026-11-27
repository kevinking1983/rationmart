"use client";

import type { PlanRoute, TwoDayPlanView } from "@ration/api";
import { LngLatBounds, Map as MLMap, Marker, NavigationControl, type GeoJSONSource } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { mapStyle } from "@/lib/maplibre";

import { ROUTE_COLOURS } from "./route-colours";

const lines = (plan: TwoDayPlanView) => ({
  type: "FeatureCollection" as const,
  features: plan.routes.map((r: PlanRoute, k) => ({
    type: "Feature" as const,
    properties: { colour: ROUTE_COLOURS[k % ROUTE_COLOURS.length] },
    geometry: { type: "LineString" as const, coordinates: [[plan.store.lng, plan.store.lat], ...r.stops.map((s) => [s.lng, s.lat])] },
  })),
});

/** The godown, each rider's route as a line in stop order with numbered stops, and orders on no route in grey. */
export function PlanMap({ plan }: { plan: TwoDayPlanView }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const [ready, setReady] = useState(false);
  const [unavailable] = useState(() => typeof document !== "undefined" && !document.createElement("canvas").getContext("webgl2") && !document.createElement("canvas").getContext("webgl"));

  useEffect(() => {
    if (!container.current || map.current || unavailable) return;
    const m = new MLMap({ container: container.current, style: mapStyle(), center: [plan.store.lng, plan.store.lat], zoom: 11, attributionControl: { compact: true } });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => {
      m.addSource("routes", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "routes", type: "line", source: "routes", paint: { "line-color": ["get", "colour"], "line-width": 3, "line-opacity": 0.8 } });
      setReady(true);
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // Created once; the plan is drawn by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource("routes") as GeoJSONSource | undefined)?.setData(lines(plan));
    markers.current.forEach((x) => x.remove());
    const dot = (text: string, colour: string, title: string) => {
      const el = document.createElement("div");
      el.textContent = text;
      el.title = title;
      el.style.cssText = `background:${colour};color:var(--on-primary);border-radius:9999px;min-width:20px;height:20px;padding:0 4px;font:600 11px/20px sans-serif;text-align:center;border:1px solid var(--card)`;
      return el;
    };
    const godown = new Marker({ element: dot("G", "var(--primary-dark)", plan.store.name) }).setLngLat([plan.store.lng, plan.store.lat]).addTo(m);
    const stops = plan.routes.flatMap((r, k) =>
      r.stops.map((s) => new Marker({ element: dot(String(s.seq), ROUTE_COLOURS[k % ROUTE_COLOURS.length], `${r.name ?? "Rider"}: stop ${s.seq}, #${s.order_number}`) }).setLngLat([s.lng, s.lat]).addTo(m)),
    );
    const loose = plan.unplanned.filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lng))
      .map((o) => new Marker({ element: dot("?", "var(--muted)", `#${o.order_number}: on no route`) }).setLngLat([o.lng, o.lat]).addTo(m));
    markers.current = [godown, ...stops, ...loose];
    const bounds = new LngLatBounds([plan.store.lng, plan.store.lat], [plan.store.lng, plan.store.lat]);
    markers.current.forEach((x) => bounds.extend(x.getLngLat()));
    if (markers.current.length > 1) m.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 0 });
  }, [plan, ready]);

  if (unavailable) return <p className="text-sm text-muted">This browser cannot show maps. The routes are listed below.</p>;
  return <div ref={container} className="h-96 w-full overflow-hidden rounded-box border border-line" />;
}
