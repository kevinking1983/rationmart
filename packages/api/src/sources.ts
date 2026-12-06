// sources build (0190; next-level review points 151 and 152): where each customer came from and one welcome offer per
// home. Built on what exists: invite links carry the code (0166), profiles keep referred_by, Console > Coupons.
//   - An admin makes a labelled link for each poster, leaflet or message: <website>/from/<label> (and its QR code, drawn
//     by the website). The website keeps the label in the tab's session storage (no cookie); the app gets it through
//     the link. Once logged in, the app or website hands it to the account (noteArrival), where it waits for the first
//     order. At the first order the server saves where the account came from, once.
//   - An optional one-tap "How did you hear about us?" on the first order's page.
//   - Reports > Where customers came from (with Console 2's real-figures filter).
//   - Point 152, kept Off: one welcome offer per home (Settings), and Console > Coupons' list of refusals.
// Fixed rules and plain figures; nothing here is AI. Only the label is kept: no trackers, nothing sent elsewhere.
import type { Client } from "./client";
import { errorMessage } from "./errors";

// ---------------------------------------------------------------------------------------------
// The links and their labels
// ---------------------------------------------------------------------------------------------
/** A link's label: small letters, digits and dashes, 2 to 40 characters (the database checks the same). */
export const SOURCE_LABEL_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;

/** A label as typed or as a link carried it: small letters, spaces as dashes; "" when it cannot be one. */
export const cleanSourceLabel = (raw: string | null | undefined): string => {
  const v = (raw ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return SOURCE_LABEL_RE.test(v) ? v : "";
};

/** The address a poster, leaflet or message carries: https://rationmart.in/from/poster-kukatpally. */
export const sourceLinkUrl = (siteUrl: string, label: string): string => `${siteUrl.replace(/\/+$/, "")}/from/${encodeURIComponent(label)}`;

/** The QR code of a link, drawn by the website (an SVG picture of sourceLinkUrl). */
export const sourceQrUrl = (siteUrl: string, label: string): string => `${sourceLinkUrl(siteUrl, label)}/qr`;

/** The label in a /from/<label> address (a website path or a full link), or "". */
export const sourceLabelFromPath = (path: string | null | undefined): string => {
  const m = /^(?:https?:\/\/[^/]+|[a-z][a-z0-9+.-]*:\/\/)?\/?from\/([^/?#]+)\/?(?:[?#].*)?$/i.exec((path ?? "").trim());
  if (!m) return "";
  try {
    return cleanSourceLabel(decodeURIComponent(m[1]));
  } catch {
    return "";
  }
};

/** The app the account is using: the Play Store build, another Android build, an iPhone, or the website. */
export type SourceApp = "web" | "play" | "android" | "ios";

/** The app's own name for itself: the Play Store build's update channel is "play" (eas.json). */
export const sourceAppOf = (platform: string, updateChannel: string | null | undefined): SourceApp =>
  platform === "ios" ? "ios" : platform === "android" ? (updateChannel === "play" ? "play" : "android") : "web";

export interface ArrivalNote {
  /** The label is one of the admins' links. */
  known: boolean;
  /** The account holds this label now (it was the first). */
  kept: boolean;
  /** The account has its first order: nothing is kept any more. */
  ordered: boolean;
}

/** Whether the device may forget the label: the account holds it, it is not a link, or the account has ordered. */
export const arrivalDone = (n: ArrivalNote): boolean => n.kept || !n.known || n.ordered;

// ---------------------------------------------------------------------------------------------
// How did you hear about us?
// ---------------------------------------------------------------------------------------------
export type HeardAnswer = "friend" | "poster" | "whatsapp" | "google" | "other";
/** The one-tap choices, in order (each screen shows them with its words: sources.heard*). */
export const HEARD_ANSWERS: readonly HeardAnswer[] = ["friend", "poster", "whatsapp", "google", "other"];

// ---------------------------------------------------------------------------------------------
// The Console: links, the report, the welcome rule and its refusals
// ---------------------------------------------------------------------------------------------
export type SourceLinkKind = "poster" | "leaflet" | "message" | "other";
export const SOURCE_LINK_KINDS: readonly { kind: SourceLinkKind; label: string }[] = [
  { kind: "poster", label: "Poster" },
  { kind: "leaflet", label: "Leaflet" },
  { kind: "message", label: "Message" },
  { kind: "other", label: "Other" },
];

export interface SourceLink {
  label: string;
  title: string;
  kind: SourceLinkKind;
  created_at: string;
  created_by_name: string | null;
  archived_at: string | null;
  /** Customers counted under it (they ordered). */
  customers: number;
  /** Accounts holding it, no order yet. */
  waiting: number;
}

export interface SourceLinks {
  /** Console > Company's website (the links' address); null until it is set. */
  website: string | null;
  links: SourceLink[];
}

export type CustomerSource = "link" | "friend" | "coupon" | "play_store" | "unknown";

/** How the report names each source. */
export const SOURCE_NAME: Record<CustomerSource, string> = {
  link: "A link",
  friend: "A friend's invite",
  coupon: "A coupon",
  play_store: "Play Store",
  unknown: "Don't know",
};

export const HEARD_NAME: Record<HeardAnswer | "skipped" | "none", string> = {
  friend: "Friend",
  poster: "Poster",
  whatsapp: "WhatsApp",
  google: "Google",
  other: "Other",
  skipped: "Skipped",
  none: "Not answered",
};

export interface CustomerSourceRow {
  source: CustomerSource;
  /** The link's label (source link). */
  detail: string | null;
  title: string | null;
  kind: SourceLinkKind | null;
  new_customers: number;
  /** New customers each week, the report's weeks in order. */
  weeks: number[];
  first_order_total: number;
  first_order_avg: number;
  /** Ordered again within 30 days of the first order. */
  came_back: number;
  /** First order under 30 days ago and not back yet. */
  still_inside: number;
}

export interface CouponSourceRow {
  code: string;
  title: string;
  first_order_only: boolean;
  /** Orders that used it. */
  used: number;
  customers: number;
  /** Used on the customer's first order. */
  new_customers: number;
  /** Paise. */
  discount: number;
  /** Customers who ordered again within 30 days after using it. */
  came_back: number;
}

export interface CustomerSourcesReport {
  /** The Mondays of the weeks, oldest first. */
  weeks: string[];
  this_week: string;
  /** Console 2's lists were applied. */
  lists: boolean;
  sources: CustomerSourceRow[];
  totals: { new_customers: number; first_order_total: number; first_order_avg: number | null; came_back: number; still_inside: number; weeks: number[] | null };
  heard: { answer: HeardAnswer | "skipped" | "none"; customers: number }[];
  coupons: CouponSourceRow[];
  /** Accounts holding a link's label that have not ordered yet. */
  waiting: number;
}

export interface WelcomeRules {
  per_home_on: boolean;
  home_metres: number;
  updated_at: string;
  updated_by_name: string | null;
}

export interface WelcomeRefusal {
  id: number;
  kind: "coupon" | "referral";
  coupon_code: string | null;
  order_id: string | null;
  order_number: string | null;
  why: "home_used" | "inviter_home";
  home: string | null;
  refused_at: string;
  user_id: string;
  user_name: string | null;
  other_user_id: string | null;
  other_name: string | null;
  allowed_at: string | null;
  allow_reason: string | null;
  allowed_by_name: string | null;
}

export interface WelcomeRefusals {
  on: boolean;
  refusals: WelcomeRefusal[];
}

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const createSourcesApi = (client: Client) => ({
  /** Logged in: the label a link brought (or null) and the app in use, kept by the account until its first order. */
  noteArrival: (label: string | null, app: SourceApp): Promise<ArrivalNote> => call(client, "note_my_arrival", { p_label: label, p_app: app }),
  /** Whether the order's page asks "How did you hear about us?" (after the first order, until answered or skipped). */
  heardAsk: (orderId: string): Promise<boolean> => call(client, "how_heard_ask", { p_order_id: orderId }),
  heardAnswer: (answer: HeardAnswer | "skipped"): Promise<boolean> => call(client, "how_heard_answer", { p_answer: answer }),
  links: (): Promise<SourceLinks> => call(client, "admin_source_links"),
  /** A new link, or a new title or kind for one (the label never changes). */
  saveLink: (label: string, title: string, kind: SourceLinkKind): Promise<SourceLinks> => call(client, "admin_save_source_link", { p_label: label, p_title: title, p_kind: kind }),
  archiveLink: (label: string, archived: boolean): Promise<SourceLinks> => call(client, "admin_archive_source_link", { p_label: label, p_archived: archived }),
  /** Reports > Where customers came from, the last `weeks` India weeks (1 to 26). */
  report: (weeks: number): Promise<CustomerSourcesReport> => call(client, "admin_customer_sources", { p_weeks: weeks }),
  welcomeRules: (): Promise<WelcomeRules> => call(client, "admin_welcome_rules"),
  setWelcomeRules: (rules: Partial<Pick<WelcomeRules, "per_home_on" | "home_metres">>): Promise<WelcomeRules> => call(client, "admin_set_welcome_rules", { p_rules: rules }),
  refusals: (): Promise<WelcomeRefusals> => call(client, "admin_welcome_refusals", { p_limit: 100 }),
  /** Allows one by hand, with a reason, logged under the admin (a refused referral reward is paid then). */
  allow: (id: number, reason: string): Promise<WelcomeRefusals> => call(client, "admin_welcome_allow", { p_id: id, p_reason: reason }),
});

export const describeSourcesError = (e: unknown): string | null => {
  const map: Record<string, string> = {
    FORBIDDEN: "Only admins can see this.",
    BAD_LABEL: "A label is 2 to 40 small letters, digits or dashes, like poster-kukatpally.",
    BAD_LINK: "Give the link a title (what it is for) and a kind.",
    BAD_RULES: "The same spot is 5 to 200 metres.",
    REASON_REQUIRED: "Say why you allow it (a few words).",
    ALREADY_ALLOWED: "This one is already allowed.",
    NOT_FOUND: "Not found. Load the page again.",
  };
  return map[errorMessage(e).split(":")[0]] ?? null;
};
