/**
 * Maps provider abstraction. Ola Maps is primary (Indian address data, 100k free calls/month);
 * the device geocoder from expo-location is the zero-cost fallback used in development and
 * whenever no Ola key is configured. Keep every maps call behind this module so the provider
 * can be swapped without touching screens.
 *
 * Ola Maps endpoints follow https://maps.olakrutrim.com/docs (verify field names against the live
 * docs when the key is added; the response mapping below is defensive).
 */
import * as Location from "expo-location";
import { Platform } from "react-native";

import { env } from "./env";
import { askPermission } from "./permissions";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ResolvedAddress extends GeoPoint {
  /**
   * The map's area line ("Indiranagar, Bengaluru"), set only by the map lookups: the one part of a
   * location kept on the phone besides the city (point 20); never a house, street or name.
   */
  area?: string;
  /** Short line shown in headers, e.g. "Indiranagar, Bengaluru". */
  label: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
}

export interface PlaceSuggestion {
  id: string;
  title: string;
  subtitle: string;
}

const OLA_BASE = "https://api.olamaps.io";

/** fetch that gives up after `ms`: a slow maps service must not leave the screen spinning. */
const fetchWithTimeout = async (url: string | URL, init: RequestInit = {}, ms = 8000): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const olaFetch = async <T>(path: string, params: Record<string, string>): Promise<T> => {
  const url = new URL(path, OLA_BASE);
  Object.entries({ ...params, api_key: env.olaMapsApiKey }).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetchWithTimeout(url, { headers: { "X-Request-Id": `ration-${Date.now()}` } });
  if (!res.ok) throw new Error(`Maps request failed (${res.status})`);
  return (await res.json()) as T;
};

type OlaAddressComponent = { long_name?: string; short_name?: string; types?: string[] };
type OlaGeocodeResult = {
  formatted_address?: string;
  name?: string;
  address_components?: OlaAddressComponent[];
  geometry?: { location?: { lat: number; lng: number } };
};

const component = (parts: OlaAddressComponent[] | undefined, type: string) =>
  parts?.find((p) => p.types?.includes(type))?.long_name ?? "";

const fromOla = (r: OlaGeocodeResult, fallback: GeoPoint): ResolvedAddress => {
  const parts = r.address_components;
  const locality = component(parts, "sublocality") || component(parts, "neighborhood") || component(parts, "locality");
  const city = component(parts, "locality") || component(parts, "administrative_area_level_2");
  return {
    lat: r.geometry?.location?.lat ?? fallback.lat,
    lng: r.geometry?.location?.lng ?? fallback.lng,
    area: [locality, city].filter(Boolean).join(", "),
    label: [locality, city].filter(Boolean).join(", ") || r.name || "Selected location",
    line1: r.formatted_address ?? r.name ?? "",
    city,
    state: component(parts, "administrative_area_level_1"),
    pincode: component(parts, "postal_code"),
  };
};

const deviceReverseGeocode = async (point: GeoPoint): Promise<ResolvedAddress> => {
  const [a] = await Location.reverseGeocodeAsync({ latitude: point.lat, longitude: point.lng });
  const locality = a?.district || a?.subregion || a?.city || "";
  const city = a?.city || a?.subregion || "";
  return {
    ...point,
    area: [locality, city].filter((v, i, arr) => v && arr.indexOf(v) === i).join(", "),
    label: [locality, city].filter((v, i, arr) => v && arr.indexOf(v) === i).join(", ") || "Selected location",
    line1: [a?.name, a?.street, locality, city].filter(Boolean).join(", "),
    city,
    state: a?.region ?? "",
    pincode: a?.postalCode ?? "",
  };
};

// ---------------------------------------------------------------------------
// OpenStreetMap provider (open-source test stack): Nominatim + Photon.
// Public endpoints are rate limited (1 req/s) and for testing only.
// ---------------------------------------------------------------------------
const OSM_HEADERS = { "User-Agent": "RATION-dev/0.1 (testing)", Accept: "application/json" };

type NominatimResult = {
  lat: string;
  lon: string;
  display_name?: string;
  address?: Record<string, string>;
};

const fromNominatim = (r: NominatimResult): ResolvedAddress => {
  const a = r.address ?? {};
  const locality = a.suburb || a.neighbourhood || a.quarter || a.village || a.town || "";
  const city = a.city || a.town || a.county || a.state_district || "";
  return {
    lat: Number(r.lat),
    lng: Number(r.lon),
    area: [locality, city].filter((v, i, arr) => v && arr.indexOf(v) === i).join(", "),
    label: [locality, city].filter((v, i, arr) => v && arr.indexOf(v) === i).join(", ") || "Selected location",
    line1: r.display_name ?? "",
    city,
    state: a.state ?? "",
    pincode: a.postcode ?? "",
  };
};

const osm = {
  reverseGeocode: async (point: GeoPoint): Promise<ResolvedAddress> => {
    const url = `${env.nominatimUrl}/reverse?format=jsonv2&lat=${point.lat}&lon=${point.lng}&addressdetails=1`;
    const res = await fetchWithTimeout(url, { headers: OSM_HEADERS });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    return { ...fromNominatim((await res.json()) as NominatimResult), ...point };
  },
  autocomplete: async (query: string, near?: GeoPoint): Promise<PlaceSuggestion[]> => {
    const url = new URL(`${env.photonUrl}/api`);
    url.searchParams.set("q", query);
    url.searchParams.set("limit", "8");
    url.searchParams.set("lang", "en");
    url.searchParams.set("bbox", "68,6,98,36"); // India only: "MG Road" should not resolve abroad
    if (near) {
      url.searchParams.set("lat", String(near.lat));
      url.searchParams.set("lon", String(near.lng));
    }
    const res = await fetchWithTimeout(url, { headers: OSM_HEADERS });
    if (!res.ok) throw new Error(`Photon ${res.status}`);
    const data = (await res.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
    return (data.features ?? []).map((f) => {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const title = p.name || p.street || p.city || "Place";
      const subtitle = [p.district, p.city, p.state, p.postcode].filter((v, i, arr) => v && arr.indexOf(v) === i).join(", ");
      // Photon already returns coordinates, so the id carries them for placeDetails.
      return { id: `osm:${lat},${lng}:${title}`, title, subtitle };
    });
  },
  placeDetails: async (placeId: string): Promise<ResolvedAddress> => {
    const m = placeId.match(/^osm:([-\d.]+),([-\d.]+):(.*)$/);
    if (!m) throw new Error("Not an OSM place");
    const point = { lat: Number(m[1]), lng: Number(m[2]) };
    // The suggestion already has its coordinates: if the lookup fails, keep its name.
    return osm.reverseGeocode(point).catch(() => ({ ...pointOnly(point), label: m[3] || "Selected place" }));
  },
};

/**
 * When no geocoder can name the place (offline, rate limited, no device geocoder), the point is
 * still a valid delivery location: serviceability only needs the coordinates, and the user adds
 * the house details on the address form.
 */
const pointOnly = (point: GeoPoint): ResolvedAddress => ({
  ...point,
  label: "Pinned location",
  line1: `Near ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,
  city: "",
  state: "",
  pincode: "",
});

const reverseGeocodeAny = async (point: GeoPoint): Promise<ResolvedAddress> => {
  if (env.mapsProvider === "osm") return osm.reverseGeocode(point).catch(() => deviceReverseGeocode(point));
  if (env.mapsProvider === "device" || !env.olaMapsApiKey) return deviceReverseGeocode(point);
  try {
    const data = await olaFetch<{ results?: OlaGeocodeResult[] }>("/places/v1/reverse-geocode", {
      latlng: `${point.lat},${point.lng}`,
    });
    const first = data.results?.[0];
    return first ? fromOla(first, point) : deviceReverseGeocode(point);
  } catch {
    return deviceReverseGeocode(point);
  }
};

export const maps = {
  /** Never fails: falls back to the pinned coordinates when the place cannot be named. */
  reverseGeocode: (point: GeoPoint): Promise<ResolvedAddress> => reverseGeocodeAny(point).catch(() => pointOnly(point)),

  autocomplete: async (query: string, near?: GeoPoint): Promise<PlaceSuggestion[]> => {
    if (query.trim().length < 3) return [];
    if (env.mapsProvider === "osm") return osm.autocomplete(query.trim(), near);
    if (env.mapsProvider === "device" || !env.olaMapsApiKey) return [];
    const params: Record<string, string> = { input: query.trim() };
    if (near) params.location = `${near.lat},${near.lng}`;
    const data = await olaFetch<{
      predictions?: { place_id: string; description?: string; structured_formatting?: { main_text?: string; secondary_text?: string } }[];
    }>("/places/v1/autocomplete", params);
    return (data.predictions ?? []).map((p) => ({
      id: p.place_id,
      title: p.structured_formatting?.main_text ?? p.description ?? "",
      subtitle: p.structured_formatting?.secondary_text ?? "",
    }));
  },

  placeDetails: async (placeId: string): Promise<ResolvedAddress> => {
    if (placeId.startsWith("osm:")) return osm.placeDetails(placeId);
    const data = await olaFetch<{ result?: OlaGeocodeResult }>("/places/v1/details", { place_id: placeId });
    if (!data.result?.geometry?.location) throw new Error("Place has no coordinates");
    return fromOla(data.result, data.result.geometry.location);
  },
};

/** Why the phone's position could not be read, with a message fit to show the user. */
export class LocationError extends Error {
  constructor(
    /** later: "Not now" on the why screen; denied: can ask again; blocked: only Settings can allow it; off: location services are off; timeout: no fix in time. */
    readonly code: "later" | "denied" | "blocked" | "off" | "timeout",
    message: string,
  ) {
    super(message);
  }
}

/**
 * The most accurate reading the phone gives within `ms`: the first fix is often a rough one from
 * mobile towers or Wi-Fi, and GPS sharpens it over a few seconds. Stops early once a reading is
 * within `goodEnough` metres. Resolves null when no reading arrives at all.
 */
const bestFix = (ms: number, goodEnough: number): Promise<Location.LocationObject | null> =>
  new Promise((resolve) => {
    let best: Location.LocationObject | null = null;
    let watch: Location.LocationSubscription | null = null;
    let done = false;
    const accuracy = (p: Location.LocationObject) => p.coords.accuracy ?? Number.POSITIVE_INFINITY;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      watch?.remove();
      resolve(best);
    };
    const consider = (p: Location.LocationObject | null) => {
      if (!p || done) return;
      if (!best || accuracy(p) < accuracy(best)) best = p;
      if (accuracy(p) <= goodEnough) finish();
    };
    const timer = setTimeout(finish, ms);
    Location.watchPositionAsync({ accuracy: Location.Accuracy.Highest, timeInterval: 1000, distanceInterval: 0 }, consider).then(
      (w) => {
        watch = w;
        if (done) w.remove();
      },
      () => undefined,
    );
    // Some phones (and the emulator) answer a one-off request sooner than a watch.
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }).then(consider, () => undefined);
  });

/**
 * The phone's current position. Asks for permission, asks Android to switch location on when it
 * is off, then takes the most accurate fix it can get in a few seconds (a very recent cached one if
 * none arrives, e.g. deep indoors). Throws LocationError with a user-facing message; never hangs.
 */
export const getDevicePosition = async (): Promise<GeoPoint> => {
  // Asked kindly (lib/permissions.ts): why first, Android's popup after Allow, "Open settings" when blocked.
  const permission = await askPermission("location");
  if (permission === "later") throw new LocationError("later", "No problem. Search for your address above instead.");
  if (permission !== "granted") {
    throw permission === "blocked"
      ? new LocationError("blocked", "Location access is turned off for RationMart. Open Settings to allow it, or search for your address above.")
      : new LocationError("denied", "Allow location access to find your address, or search for it above.");
  }
  if (!(await Location.hasServicesEnabledAsync().catch(() => true))) {
    // Android shows the system "Turn on location" dialog; it throws if the user says no.
    const switchedOn = Platform.OS === "android" ? await Location.enableNetworkProviderAsync().then(() => true, () => false) : false;
    if (!switchedOn) throw new LocationError("off", "Your phone's location is switched off. Turn it on, or search for your address above.");
  }
  // Up to 12 seconds for a reading within 25 m (the right building); else the best one seen, else
  // a reading from the last two minutes (an older one may be from somewhere else entirely).
  const fresh = await bestFix(12_000, 25);
  const pos = fresh ?? (await Location.getLastKnownPositionAsync({ maxAge: 2 * 60_000 }).catch(() => null));
  if (!pos) throw new LocationError("timeout", "Could not find your position. Move near a window or outdoors and try again, or search for your address above.");
  return { lat: pos.coords.latitude, lng: pos.coords.longitude };
};

/** Where "Pick on the map" starts when the phone's position is not known: central Bengaluru. */
export const DEFAULT_MAP_START = { point: { lat: 12.9716, lng: 77.5946 }, zoom: 12 };

/**
 * A rough starting point for picking on the map, without asking for anything: the phone's last
 * known position if location access is already allowed, else null.
 */
export const getRoughPosition = async (): Promise<GeoPoint | null> => {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== "granted") return null;
    const pos = await Location.getLastKnownPositionAsync();
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null;
  } catch {
    return null;
  }
};
