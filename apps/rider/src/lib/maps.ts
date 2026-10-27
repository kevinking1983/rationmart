import { distanceMetres } from "@ration/api";
import { Alert, Linking, Platform } from "react-native";

type Point = { lat: number; lng: number };

const coords = (p: Point) => `${p.lat},${p.lng}`;

/** Opens a link; a phone that cannot open it gets a message instead of a silent failure. */
export const openUrl = (url: string) => {
  Linking.openURL(url).catch(() => Alert.alert("Could not open", "No app on this phone can open this link."));
};

/** Directions to a point in the phone's maps app, or Google Maps in the browser when none opens. */
export const openInMaps = (p: Point, label: string) => {
  const url = Platform.select({ ios: `maps://?daddr=${coords(p)}&dirflg=d`, default: `geo:${coords(p)}?q=${coords(p)}(${encodeURIComponent(label)})` });
  Linking.openURL(url!).catch(() => openUrl(`https://www.google.com/maps/dir/?api=1&destination=${coords(p)}`));
};

/** Visit order from a start point: always drive to the closest stop not yet visited. */
export const nearestNeighbour = <T>(start: Point, stops: T[], at: (s: T) => Point): T[] => {
  const left = [...stops];
  const out: T[] = [];
  let here = start;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (distanceMetres(here, at(left[i])) < distanceMetres(here, at(left[best]))) best = i;
    const [next] = left.splice(best, 1);
    out.push(next);
    here = at(next);
  }
  return out;
};

/** Google Maps takes at most nine waypoints, so a directions link covers ten stops. */
export const MAX_ROUTE_STOPS = 10;

/** Without an origin Google Maps starts from the phone's location. */
export const googleRouteUrl = (origin: Point | null, stops: Point[]): string | null => {
  const s = stops.slice(0, MAX_ROUTE_STOPS);
  if (!s.length) return null;
  const params = [...(origin ? [`origin=${coords(origin)}`] : []), `destination=${coords(s[s.length - 1])}`, "travelmode=driving"];
  if (s.length > 1) params.push(`waypoints=${encodeURIComponent(s.slice(0, -1).map(coords).join("|"))}`);
  return `https://www.google.com/maps/dir/?api=1&${params.join("&")}`;
};
