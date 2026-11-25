import { isAppDownloadLink, visitorDevice, type VisitorDevice } from "@ration/api";

/** The download link from app_download_link(), or null while it is off (or the answer is not one). */
export const readAppDownloadLink = (v: unknown): string | null => {
  const o = v && typeof v === "object" ? (v as { on?: unknown; link?: unknown }) : null;
  return o?.on === true && typeof o.link === "string" && isAppDownloadLink(o.link) ? o.link : null;
};

/** Where rationmart.in/get-app sends the phone: the download link, or the website while it is off or on an iPhone. */
export const appDownloadTarget = (link: string | null, userAgent: string): { location: string; device: VisitorDevice } => {
  const device = visitorDevice(userAgent);
  return { location: link && device !== "ios" ? link : "/", device };
};

/** Link previews (chat apps, search engines) open the address without a person scanning it. */
export const isLinkPreview = (userAgent: string): boolean =>
  !userAgent || /bot|crawler|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype/i.test(userAgent);
