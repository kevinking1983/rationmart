"use client";

import { Map as MLMap, NavigationControl } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { env } from "@/lib/env";
import { mapStyle } from "@/lib/maplibre";

import { Button, Field } from "./ui";

export interface Point {
  lat: number;
  lng: number;
}

type Suggestion = { id: string; title: string; subtitle: string; point: Point };

const INDIA: Point = { lat: 22.5, lng: 79 };
// Closer than this and the pin is precise enough to find a shop entrance.
const MIN_ZOOM = 15;

// OpenStreetMap place search (Photon), limited to India.
async function searchPlaces(q: string, near: Point | null): Promise<Suggestion[]> {
  const url = new URL(`${env.photonUrl}/api`);
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "6");
  url.searchParams.set("lang", "en");
  url.searchParams.set("bbox", "68,6,98,36");
  if (near) {
    url.searchParams.set("lat", String(near.lat));
    url.searchParams.set("lon", String(near.lng));
  }
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const data = (await res.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
  return (data.features ?? []).map((f, i) => {
    const p = f.properties;
    const [lng, lat] = f.geometry.coordinates;
    return {
      id: `${i}:${lat},${lng}`,
      title: p.name || p.street || p.city || "Place",
      subtitle: [p.street, p.district, p.city, p.state, p.postcode].filter((v, j, arr) => v && arr.indexOf(v) === j).join(", "),
      point: { lat, lng },
    };
  });
}

/** Pop-up map with a fixed centre pin: search, click or drag until the pin sits on the entrance, then confirm. */
export function LocationPicker({ initial, onConfirm, onClose }: { initial: Point | null; onConfirm: (p: Point) => void; onClose: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const [view, setView] = useState({ point: initial ?? INDIA, zoom: initial ? 17 : 4 });
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [unavailable] = useState(() => !document.createElement("canvas").getContext("webgl2") && !document.createElement("canvas").getContext("webgl"));

  useEffect(() => {
    if (!container.current || map.current || unavailable) return;
    const m = new MLMap({ container: container.current, style: mapStyle(), center: [view.point.lng, view.point.lat], zoom: view.zoom, attributionControl: { compact: true } });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.on("moveend", () => {
      const c = m.getCenter();
      setView({ point: { lat: c.lat, lng: c.lng }, zoom: m.getZoom() });
    });
    // A click moves that spot under the pin (and zooms in when far out).
    m.on("click", (e) => m.easeTo({ center: e.lngLat, zoom: Math.max(m.getZoom(), MIN_ZOOM + 2) }));
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // Created once; later moves come from the map itself or flyTo below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (query.trim().length < 3) return;
    let cancelled = false;
    const t = setTimeout(() => {
      searchPlaces(query.trim(), view.zoom >= 10 ? view.point : null)
        .then((r) => !cancelled && setSuggestions(r))
        .catch(() => !cancelled && setMessage("Search is not responding; move the map by hand instead."));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // Searches as the text changes; the map position only biases the results.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const goTo = (p: Point, zoom: number) => map.current?.flyTo({ center: [p.lng, p.lat], zoom });

  const useMyLocation = () => {
    if (!navigator.geolocation) return setMessage("This browser cannot share its location.");
    setMessage("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMessage(null);
        goTo({ lat: pos.coords.latitude, lng: pos.coords.longitude }, 18);
      },
      () => setMessage("Location was blocked or unavailable. Allow location for this site, or search instead."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  const closeEnough = view.zoom >= MIN_ZOOM;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Pick the location on the map">
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 overflow-auto rounded-2xl bg-surface p-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Pick the location</h2>
          <Button type="button" size="sm" variant="secondary" onClick={onClose}>Close</Button>
        </div>
        {unavailable ? (
          <p className="text-sm text-muted">This browser cannot show maps. Close this and paste the location from Google Maps instead.</p>
        ) : (
          <>
            <div className="relative">
              <Field
                placeholder="Search an area, street or landmark"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (e.target.value.trim().length < 3) setSuggestions([]);
                }}
              />
              {suggestions.length ? (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
                  {suggestions.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-muted"
                        onClick={() => {
                          setSuggestions([]);
                          setQuery(s.title);
                          goTo(s.point, 17);
                        }}
                      >
                        <span className="font-medium">{s.title}</span>
                        <span className="block text-xs text-muted">{s.subtitle}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="relative overflow-hidden rounded-xl border border-border">
              <div ref={container} className="h-[55vh] min-h-72 w-full bg-surface-muted" data-testid="location-picker-map" />
              <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
                <div className="h-8 w-8 rotate-[-45deg] rounded-[50%_50%_50%_0] border-2 border-white bg-primary shadow-md" />
              </div>
            </div>
            <p className="text-xs text-muted">
              Click a spot or drag the map until the pin sits on the entrance. {closeEnough ? `${view.point.lat.toFixed(6)}, ${view.point.lng.toFixed(6)}` : "Zoom in closer to place it exactly."}
            </p>
            {message ? <p className="text-sm text-muted">{message}</p> : null}
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="secondary" onClick={useMyLocation}>Use my current location</Button>
              <Button type="button" disabled={!closeEnough} onClick={() => onConfirm({ lat: Number(view.point.lat.toFixed(6)), lng: Number(view.point.lng.toFixed(6)) })}>
                Confirm this location
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
