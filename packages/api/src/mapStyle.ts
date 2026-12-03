/**
 * MapLibre style for the maps. In order:
 * - our own map (decided 30 Nov 2026): `styleUrl`, the style our own map server serves (map pictures
 *   made from the same OpenStreetMap data as the road map, scripts/system/maptiles.mjs; the runner
 *   gives it to the website, the Console and the apps as NEXT_PUBLIC_ / EXPO_PUBLIC_MAP_STYLE_URL).
 *   When it is set, no outside map service is asked.
 * - "ola": Ola Maps vector style, which needs the API key appended.
 * - "osm": OpenFreeMap vector tiles from OpenStreetMap data (free, no key; https://openfreemap.org),
 *   the fallback while our own map is not set up. With `tileUrl` (a raster tile server) that raster
 *   source is used instead.
 */
export type MapProvider = "osm" | "ola";

const OPEN_FREE_MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** Only an http(s) address counts as our own style (a mistyped value falls back instead of breaking every map). */
const ownStyle = (styleUrl?: string | null): string | null => {
  const s = (styleUrl ?? "").trim();
  return /^https?:\/\/\S+$/.test(s) ? s : null;
};

export const mapStyleFor = (provider: MapProvider, olaApiKey?: string, tileUrl?: string, styleUrl?: string | null): string | object => {
  const own = ownStyle(styleUrl);
  if (own) return own;
  if (provider === "ola" && olaApiKey) {
    return `https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json?api_key=${encodeURIComponent(olaApiKey)}`;
  }
  if (!tileUrl) return OPEN_FREE_MAP_STYLE;
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: [tileUrl],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors",
        maxzoom: 19,
      },
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }],
  };
};
