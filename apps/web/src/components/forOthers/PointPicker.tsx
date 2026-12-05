"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { TextField } from "@/components/ui";
import { DEFAULT_MAP_START, maps, type GeoPoint, type PlaceSuggestion, type ResolvedAddress } from "@/lib/maps";
import { word } from "@ration/shared/src/words";

const PinMap = dynamic(() => import("@/components/location/PinMap").then((m) => m.PinMap), { ssr: false });

/**
 * "Search or pin on map" for someone else's address (w-account build): search a place, then drag the
 * pin to the door. Never touches the customer's own delivery point; the checkout uses the result
 * only when they tap "Deliver to <name>".
 */
export function PointPicker({ value, onChange, start, searchLabel = word("forOthers.searchTheirAreaOr") }: { value: ResolvedAddress | null; onChange: (p: ResolvedAddress) => void; start?: GeoPoint | null; searchLabel?: string }) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  // Zoomed in on a known place; the whole city when there is nothing to start from. Set once (the map keeps its own zoom after).
  const [zoom] = useState<number>(value || start ? 16 : DEFAULT_MAP_START.zoom);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });

  useEffect(() => {
    if (query.trim().length < 3) return;
    let cancelled = false;
    const t = setTimeout(() => {
      maps.autocomplete(query, value ?? start ?? undefined).then((r) => !cancelled && setSuggestions(r)).catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, value, start]);

  // The pin moved: look the point up again (debounced, the geocoder is rate limited); if the lookup
  // fails keep the old words with the new point, which is what the rider needs.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moved = (p: GeoPoint) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const r = await maps.reverseGeocode(p).catch(() => null);
      const prev = latest.current;
      onChange(r ?? { label: prev?.label ?? word("forOthers.selectedPlace"), line1: prev?.line1 ?? "", city: prev?.city ?? "", state: prev?.state ?? "", pincode: prev?.pincode ?? "", ...p });
    }, 400);
  };

  const center = value ?? start ?? DEFAULT_MAP_START.point;
  return (
    <div className="space-y-2">
      <TextField placeholder={`${searchLabel}…`} aria-label={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} />
      {suggestions.length > 0 && query.trim().length >= 3 ? (
        <ul className="divide-y divide-line-soft rounded-box border border-line bg-card">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button type="button" className="w-full cursor-pointer px-3 py-2 text-left hover:bg-sunken"
                onClick={() => maps.placeDetails(s.id).then((r) => { onChange(r); setQuery(""); setSuggestions([]); }).catch(() => undefined)}>
                <span className="block font-semibold">{s.title}</span>
                <span className="block truncate text-caption text-muted">{s.subtitle}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <PinMap center={{ lat: center.lat, lng: center.lng }} onMove={moved} zoom={zoom} />
    </div>
  );
}
