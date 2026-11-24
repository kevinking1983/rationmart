/**
 * Product photos the website resizes and serves as AVIF or WebP at the size each screen needs
 * (next/image): RATION's own photo store (the API's address) and the open photo libraries the
 * catalogue's photos come from. Any other address, and a photo store on this computer (127.0.0.1,
 * which the image server must not fetch from), shows the photo as it is.
 */
export const PHOTO_LIBRARY_HOSTS = [
  "thumb.wikimedia.org",
  "upload.wikimedia.org",
  "images.openfoodfacts.org",
  "images.openbeautyfacts.org",
  "images.openproductsfacts.org",
  "live.staticflickr.com",
];

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

const isLocal = (host: string) => host === "localhost" || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || host.endsWith(".local");

/** The hosts next.config allows the image server to fetch (the API's host when it is public). */
export const optimizedHosts = (apiUrl: string | undefined): string[] => {
  const api = apiUrl ? hostOf(apiUrl) : null;
  return [...PHOTO_LIBRARY_HOSTS, ...(api && !isLocal(api) ? [api] : [])];
};

/** Whether next/image may resize this photo (else it is shown as it is). */
export const canOptimize = (src: string, apiUrl: string | undefined): boolean => {
  const host = hostOf(src);
  return !!host && /^https:/.test(src) && !isLocal(host) && optimizedHosts(apiUrl).includes(host);
};
