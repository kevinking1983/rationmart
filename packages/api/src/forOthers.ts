/**
 * Orders for family or someone else (0120, forothers build; mockup screens 6 and 11). docs/for-others.md
 * explains the whole flow for the apps.
 *
 * * Who it is for: addresses have a kind (mine, family, someone_else) and a for_name; an order's
 *   for_whom follows the address it is placed with. A one-time address for someone else (saved:
 *   false) lives only on the order it is placed with.
 * * "Is this order for someone else?": addressIsNew, a fixed rule on the distance from the customer's
 *   own saved addresses (Console > Settings > Order for someone else), not AI.
 * * Sharing an order and asking for a location: no SMS. The customer shares a private link through
 *   WhatsApp or any app (React Native's Share); the receiver opens it in the RationMart app (logged in).
 * * The rider: who receives it, and the person who ordered only for family or someone-else orders,
 *   only while the delivery is open.
 */
import type { Client } from "./client";
import { errorMessage } from "./errors";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type AddressKind = "mine" | "family" | "someone_else";
export type ForWhom = "me" | "family" | "someone_else";

/** Checkout's three choices (mockup screen 6), in the order shown. */
export const FOR_WHOM_CHOICES: { value: ForWhom; title: string; hint: string }[] = [
  { value: "me", title: "Me", hint: "Your saved address" },
  { value: "family", title: "My family", hint: "Their saved address" },
  { value: "someone_else", title: "Someone else", hint: "A friend, a neighbour, a colleague" },
];

/** An address's kind gives the order's for_whom (the database does the same when the order is saved). */
export const forWhomOfKind = (kind: AddressKind | null | undefined): ForWhom => (kind === "family" ? "family" : kind === "someone_else" ? "someone_else" : "me");

/** "Ravi" from "Ravi Kumar"; null for an empty name. */
export const firstName = (name: string | null | undefined): string | null => {
  const f = (name ?? "").trim().split(/\s+/)[0];
  return f ? f : null;
};

// ---------------------------------------------------------------------------------------------
// Links (https://rationmart.in/track/<token>, /where/<token>): the app opens them (appPathFor);
// the website shows "Open this in the RationMart app".
// ---------------------------------------------------------------------------------------------
export const SHARE_TOKEN = /^[0-9a-f]{32}$/;
export const TRACK_PATH = "/track/";
export const WHERE_PATH = "/where/";

const site = (siteUrl: string) => siteUrl.replace(/\/$/, "");
/** The link the customer shares so someone can follow the order. */
export const orderShareUrl = (siteUrl: string, token: string): string => `${site(siteUrl)}${TRACK_PATH}${token}`;
/** The link the customer sends to ask the receiver where the order should go. */
export const locationRequestUrl = (siteUrl: string, token: string): string => `${site(siteUrl)}${WHERE_PATH}${token}`;
/** The same pages in the installed app through its own scheme (ration://track/<token>), for the website's "Open in the app". */
export const appSchemeUrl = (scheme: string, path: string): string => `${scheme}://${path.replace(/^\//, "")}`;

/** The message in the phone's share sheet: warm, with the link last so chat apps preview it. */
export const orderShareMessage = (url: string, receiverName?: string | null): string => {
  const first = firstName(receiverName);
  return `${first ? `Hi ${first}, ` : ""}I've sent you a few things from RationMart. You can follow the delivery here (it opens in the RationMart app): ${url}`;
};
export const locationRequestMessage = (url: string, receiverName?: string | null): string => {
  const first = firstName(receiverName);
  // customer build (r1): the website answers it too now, so the link no longer needs the app.
  return `${first ? `Hi ${first}, ` : ""}I'd like to send you something from RationMart. Could you tap this and show where it should go? ${url}`;
};

// ---------------------------------------------------------------------------------------------
// What the database returns
// ---------------------------------------------------------------------------------------------
export interface FamilyAddress {
  id: string;
  /** "Amma & Nanna" (or the receiver's name when no family name was given). */
  for_name: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
}

/**
 * The customer's own order page: sharing is on (null: off). Links are kept as a hash (0127), so
 * the token cannot be read back: each share.create makes a new link (earlier ones keep working).
 */
export interface MyOrderShare {
  /** When the newest link was made. */
  created_at: string;
  /** How many links work now. */
  links: number;
  /** When the link stops by itself (a set time after delivery); null while the order is open. */
  closes_at: string | null;
  working: boolean;
}

/** What someone with the shared link sees: the order's progress, nothing priced or personal. */
export interface SharedOrder {
  status: string;
  channel: string;
  for_whom: ForWhom;
  placed_at: string;
  promised_at: string | null;
  slot_start: string | null;
  slot_end: string | null;
  delivered_at: string | null;
  /** Each step once, when it first happened, oldest first. */
  timeline: { status: string; at: string }[];
  store_name: string | null;
  rider_first_name: string | null;
  /** Lines and units in the order. */
  items: number;
  units: number;
  /** City and pincode only. */
  area: string | null;
  receiver_first_name: string | null;
  from_first_name: string | null;
  closes_at: string | null;
  /** The customer opened their own link: show their full order (order_id) instead. */
  is_mine: boolean;
  order_id: string | null;
}

export type LocationRequestStatus = "waiting" | "answered" | "expired" | "cancelled";

/** create_location_request: the token for the link, and until when it works. */
export interface NewLocationRequest {
  id: string;
  token: string;
  expires_at: string;
}

/** The requester's checkout (poll it while waiting): the point and, when shared, the phone. */
export interface MyLocationRequest {
  id: string;
  token: string;
  receiver_name: string;
  status: LocationRequestStatus;
  created_at: string;
  expires_at: string;
  answered_at?: string;
  lat?: number;
  lng?: number;
  line1?: string;
  landmark?: string | null;
  area?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  /** The receiver's number, only when they ticked "Share my phone number". */
  phone?: string | null;
  /** leftovers build (0185): the floor (0 ground) and whether there is a lift, for heavy items. */
  floor?: number | null;
  lift?: boolean | null;
}

/** The receiver's screen: "<from_first_name> wants to send you something. Where should it go?" */
export interface LocationRequestForReceiver {
  from_first_name: string;
  receiver_name: string;
  status: LocationRequestStatus;
  expires_at: string;
  /** The requester opened their own link (they cannot answer it). */
  is_mine: boolean;
  answered_by_me: boolean;
  /** Someone else answered first. */
  answered_by_other: boolean;
  /** The receiver's own earlier answer, to change while the link works. */
  lat?: number;
  lng?: number;
  line1?: string;
  landmark?: string | null;
  share_phone?: boolean;
  /** leftovers build (0185). */
  floor?: number | null;
  lift?: boolean | null;
}

export interface LocationAnswer {
  lat: number;
  lng: number;
  /** House, flat, building. */
  line1: string;
  landmark?: string | null;
  /** "Share my phone number with <first name> for this delivery". */
  sharePhone: boolean;
  /** From the phone's own lookup of the point (maps.reverseGeocode), so the requester's address is complete. */
  area?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  /** leftovers build (0185): the floor (0 ground) and, above it, whether there is a lift. Optional. */
  floor?: number | null;
  lift?: boolean | null;
}

/** The rider's order: who receives it and, for family or someone else, who ordered it. */
export interface RiderOrderContacts {
  for_whom: ForWhom;
  for_name: string | null;
  receiver_name: string | null;
  /** Null once the order is delivered or cancelled. */
  receiver_phone: string | null;
  /** Only for family or someone-else orders. */
  orderer_first_name: string | null;
  /** Only for family or someone-else orders, and only while the delivery is open. */
  orderer_phone: string | null;
  /** The receiver shared the point themselves ("Ask them for their location"). */
  location_shared: boolean;
}

export interface ForOthersSettings {
  new_address_m: number;
  share_hours: number;
  location_request_hours: number;
  updated_at: string;
  updated_by_name: string | null;
}

const MESSAGES: Record<string, string> = {
  NOT_AUTHENTICATED: "Please log in to the RationMart app to open this.",
  ORDER_NOT_FOUND: "We couldn't find this order.",
  ORDER_CLOSED: "This order is finished, so it can't be shared now.",
  SHARE_NOT_FOUND: "This link doesn't look right. Ask for it to be shared again.",
  SHARE_OFF: "Sharing for this order was turned off.",
  SHARE_EXPIRED: "This order was delivered a while ago, so the link has stopped working.",
  REQUEST_NOT_FOUND: "This link doesn't look right. Ask for it to be sent again.",
  REQUEST_EXPIRED: "This link has expired. Ask for a new one.",
  REQUEST_CANCELLED: "This request was cancelled.",
  ALREADY_ANSWERED: "Someone has already shared a location for this.",
  OWN_REQUEST: "This is your own request. Send the link to the person you're ordering for.",
  TOO_MANY_REQUESTS: "You've sent a lot of location requests today. Please try again tomorrow.",
  LOCATION_REQUEST_NOT_ANSWERED: "They haven't shared their location yet.",
  NOT_FOR_SOMEONE_ELSE: "This order is for the customer themselves.",
  BAD_REQUEST: "Please check the details and try again.",
  FORBIDDEN: "You can't do this.",
};
/** A plain sentence for any error from these functions. */
export const describeForOthersError = (e: unknown): string => {
  const m = errorMessage(e);
  return MESSAGES[m.split(":")[0]] ?? m;
};

export const createForOthersApi = (client: Client) => ({
  /** "Is this order for someone else?": the point is far from every saved address of the customer's own. */
  addressIsNew: (lat: number, lng: number) => call<boolean>(client, "address_is_new", { p_lat: lat, p_lng: lng }),
  /** Account > For your family, and checkout's "My family". */
  familyAddresses: async () => (await call<FamilyAddress[] | null>(client, "my_family_addresses")) ?? [],

  share: {
    /** A new link (sharing turns on; earlier links keep working): the token for orderShareUrl. */
    create: (orderId: string) => call<string>(client, "create_order_share", { p_order_id: orderId }),
    /** The customer's order page: null while sharing is off. */
    mine: (orderId: string) => call<MyOrderShare | null>(client, "my_order_share", { p_order_id: orderId }),
    /** "Stop sharing": every link stops at once. */
    stop: (orderId: string) => call<void>(client, "stop_order_share", { p_order_id: orderId }),
    /** The receiver's tracking screen (logged in). */
    view: (token: string) => call<SharedOrder>(client, "order_by_share_token", { p_token: token }),
  },

  locationRequest: {
    /** "Ask <name> for their location": the token for locationRequestUrl. */
    create: (receiverName: string) => call<NewLocationRequest>(client, "create_location_request", { p_receiver_name: receiverName }),
    /** The requester's checkout: poll every few seconds while it says waiting. */
    mine: (token: string) => call<MyLocationRequest>(client, "my_location_request", { p_token: token }),
    cancel: (token: string) => call<void>(client, "cancel_location_request", { p_token: token }),
    /** The receiver's screen. */
    view: (token: string) => call<LocationRequestForReceiver>(client, "location_request_by_token", { p_token: token }),
    answer: (token: string, a: LocationAnswer) =>
      call<LocationRequestForReceiver>(client, "answer_location_request", {
        p_token: token,
        p_lat: a.lat,
        p_lng: a.lng,
        p_line1: a.line1,
        p_landmark: a.landmark ?? null,
        p_share_phone: a.sharePhone,
        p_area: a.area ?? null,
        p_city: a.city ?? null,
        p_state: a.state ?? null,
        p_pincode: a.pincode ?? null,
        // leftovers build (0185)
        p_floor: a.floor ?? null,
        p_lift: a.floor != null && a.floor > 0 ? a.lift ?? null : null,
      }),
  },

  rider: {
    contacts: (orderId: string) => call<RiderOrderContacts>(client, "rider_order_contacts", { p_order_id: orderId }),
    /** Logged before the phone dials, like the receiver's calls (rider_log_call). */
    logCallOrderer: (orderId: string) => call<unknown>(client, "rider_log_call_orderer", { p_order_id: orderId }),
  },

  admin: {
    settings: () => call<ForOthersSettings>(client, "admin_for_others_settings"),
    save: (s: Pick<ForOthersSettings, "new_address_m" | "share_hours" | "location_request_hours">) =>
      call<ForOthersSettings>(client, "admin_set_for_others_settings", {
        p_new_address_m: s.new_address_m,
        p_share_hours: s.share_hours,
        p_location_request_hours: s.location_request_hours,
      }),
  },
});

export type ForOthersApi = ReturnType<typeof createForOthersApi>;
