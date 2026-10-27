/**
 * MapLibre style for the chosen maps provider. Both work without a paid plan:
 * - "osm": OpenFreeMap vector tiles from OpenStreetMap data (free, no key; https://openfreemap.org).
 *   Vector tiles stay sharp on phone screens and at street zoom. With `tileUrl` (e.g. a self-hosted
 *   raster tile server) that raster source is used instead.
 * - "ola": Ola Maps vector style, which needs the API key appended.
 */
export type MapProvider = "osm" | "ola";

const OPEN_FREE_MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

export const mapStyleFor = (provider: MapProvider, olaApiKey?: string, tileUrl?: string): string | object => {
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
