// Road routes for ride simulations, from the public OSRM router (OpenStreetMap roads). Testing only:
// before launch, point SIM_ROUTER_URL at our own router or a paid one. Falls back to a gentle curve.

const ROUTER = (process.env.SIM_ROUTER_URL || "https://router.project-osrm.org").replace(/\/$/, "");

/**
 * Driving path from a to b as [{lat, lng}], or null when the router cannot be reached.
 * With `vary`, picks one of the alternative routes now and then, so repeated runs differ.
 */
export const fetchRoute = async (a, b, { vary = false, rng = Math.random, timeoutMs = 8000 } = {}) => {
  const url = `${ROUTER}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson&alternatives=${vary ? "true" : "false"}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "RATION-test-simulator/1.0" } });
    if (!res.ok) return null;
    const data = await res.json();
    const routes = (data.routes ?? []).filter((r) => r.geometry?.coordinates?.length >= 2);
    if (!routes.length) return null;
    const route = vary && routes.length > 1 && rng() < 0.5 ? routes[1 + Math.floor(rng() * (routes.length - 1))] : routes[0];
    return route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};
