/**
 * The family cart (0122, familycart build; mockup screen 8): everyone at home adds to one list,
 * one person (the payer) checks it and pays.
 *
 * - The payer shares an invite link (WhatsApp or any app, through the phone's share sheet; no SMS).
 *   The household is made with the first link. Others open it, log in and join.
 * - Members add a size with a quantity and a note ("the green one, not the red"), and change or take
 *   off their own lines; the payer changes any line.
 * - The payer moves the list into their own cart in one tap (toCart: the lines come back for the
 *   app's or website's cart, which lives on the device) and orders as usual. Members see
 *   "<payer> is ordering these", then "Ordered by <payer>" once the order is placed; sizes the payer
 *   took out of the cart come back to the list.
 * - Live: subscribe() listens to the household's realtime row and calls back on every change; read
 *   get() again then.
 * - Members see each other's first names only.
 */
import type { Client } from "./client";

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type FamilyRole = "payer" | "member";

export interface FamilyMember {
  /** The membership's id (not the person's account id). */
  member_id: string;
  first_name: string;
  role: FamilyRole;
  joined_at: string;
  me: boolean;
}

export interface FamilyLine {
  id: string;
  /** One size (0072). */
  product_id: string;
  slug: string;
  name: string;
  unit_label: string;
  image: string | null;
  /** Paise: the product's list price; price it at the shopper's store with catalog.byIds, as the cart does. */
  price: number;
  mrp: number;
  quantity: number;
  note: string | null;
  /** First name of who added it. */
  added_by: string;
  mine: boolean;
  added_at: string;
  /** Their own line, or any line for the payer; never while it is being ordered. */
  can_change: boolean;
}

export interface FamilyCartState {
  /** Null: not in a family cart yet. */
  household: {
    id: string;
    me: { member_id: string; role: FamilyRole; can_order: boolean; joined_at: string };
    /** The payer first. */
    members: FamilyMember[];
    /** On the list. */
    lines: FamilyLine[];
    /** In the payer's cart, waiting for the order. */
    ordering: { by: string; since: string; lines: FamilyLine[] } | null;
    /** The last order from the list. */
    last_order: { by: string; at: string; lines_ordered: number; lines_returned: number; cancelled: boolean } | null;
    /** The payer only. */
    invites: { active: number; joined_by_link: number } | null;
  } | null;
  limits: { max_members: number; max_lines: number };
}

export interface FamilyInvite {
  /** Put it in the link (familyInviteLink); it is shown only now. */
  token: string;
  expires_at: string;
  household_id: string;
}

export interface FamilyInvitePreview {
  /** ok: can join; member: already in it; in_another: leave that one first; full; expired; not_found. */
  status: "ok" | "member" | "in_another" | "full" | "expired" | "not_found";
  payer?: string;
  members?: number;
  expires_at?: string;
}

/** A size from the list, for the payer's cart. */
export interface FamilyLineForCart {
  product_id: string;
  slug: string;
  name: string;
  unit_label: string;
  /** Everyone's lines for this size added up (at most 50). */
  quantity: number;
  added_by: string[];
  notes: { by: string; note: string }[];
}

export interface FamilyHandoff {
  handoff_id: string;
  lines: FamilyLineForCart[];
}

export interface FamilyCartSettings {
  max_members: number;
  invite_days: number;
  max_lines: number;
  updated_at: string;
  updated_by_name: string | null;
  households: number;
  members: number;
}

/** The family cart part of the customer's data export. */
export interface FamilyCartData {
  household: { role: FamilyRole; joined_at: string; members: number } | null;
  lines_added: { product: string; unit_label: string; quantity: number; note: string | null; added_at: string; waiting_for_order: boolean }[];
  invite_links: { created_at: string; expires_at: string; stopped_at: string | null; uses: number }[];
  orders_from_the_list: { moved_at: string; status: "open" | "ordered" | "put_back"; closed_at: string | null; order_number: string | null; lines_ordered: number; lines_returned: number }[];
}

export const FAMILY_NOTE_MAX = 140;
export const FAMILY_LINE_MAX = 50;

/** The page that opens an invite: the website's, and the apps' through the same link. */
export const FAMILY_JOIN_PATH = "/family/join";

/** The link to share: site address plus the invite code. */
export const familyInviteLink = (siteUrl: string, token: string): string =>
  `${siteUrl.replace(/\/+$/, "")}${FAMILY_JOIN_PATH}?code=${encodeURIComponent(token)}`;

/** The invite code from a shared link, or a code typed or pasted alone; null when there is none. */
export const familyInviteToken = (text: string): string | null => {
  const t = text.trim();
  const fromLink = /[?&]code=([A-Za-z0-9_-]{22})(?:[&#\s]|$)/.exec(t);
  if (fromLink) return fromLink[1];
  return /^[A-Za-z0-9_-]{22}$/.test(t) ? t : null;
};

/** The message that goes with the link (WhatsApp or any app). */
export const familyInviteMessage = (payer: string, link: string): string =>
  `${payer} has started a family cart on RationMart. Add what we need at home and ${payer} will check and order: ${link}`;

/** "3 people · you approve", or "3 people · Lakshmi approves". */
export const familyPeopleLine = (members: FamilyMember[]): string => {
  const payer = members.find((m) => m.role === "payer");
  const people = `${members.length} ${members.length === 1 ? "person" : "people"}`;
  if (!payer) return people;
  return `${people} · ${payer.me ? "you approve" : `${payer.first_name} approves`}`;
};

/** "Added by Ravi · “for Amma”", or "Added by you". */
export const familyLineByline = (line: Pick<FamilyLine, "added_by" | "mine" | "note">): string =>
  `Added by ${line.mine ? "you" : line.added_by}${line.note ? ` · “${line.note}”` : ""}`;

/** The line above the list while an order waits or after one; null when there is nothing to say. */
export const familyCartBanner = (state: FamilyCartState): string | null => {
  const h = state.household;
  if (!h) return null;
  const payerIsMe = h.me.can_order;
  if (h.ordering) return payerIsMe ? "These are in your cart. Order them when you're ready." : `${h.ordering.by} is ordering these`;
  if (h.last_order) {
    const by = payerIsMe ? "you" : h.last_order.by;
    if (h.last_order.cancelled) return payerIsMe ? "Your last order from this list was cancelled" : `${h.last_order.by}'s order was cancelled`;
    return h.last_order.lines_returned > 0 ? `Ordered by ${by}. Items left out are back on the list.` : `Ordered by ${by}`;
  }
  return null;
};

/** The cart's quantities once the family's sizes are added (each at most 50). Keys are product ids. */
export const familyCartQuantities = (current: Record<string, number>, lines: Pick<FamilyLineForCart, "product_id" | "quantity">[], max = FAMILY_LINE_MAX): Record<string, number> => {
  const out = { ...current };
  for (const l of lines) out[l.product_id] = Math.min((out[l.product_id] ?? 0) + l.quantity, max);
  return out;
};

const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Log in to use the family cart.",
  PAYER_ONLY: "Only the person who checks and pays can do this.",
  NOT_IN_HOUSEHOLD: "You're not in a family cart yet.",
  ALREADY_IN_HOUSEHOLD: "You're already in a family cart. Leave it first to join this one.",
  HOUSEHOLD_FULL: "This family cart is full.",
  TOO_MANY_REQUESTS: "You've made a lot of invite links today. Share one you already have, or try again tomorrow.",
  INVITE_NOT_FOUND: "This invite link doesn't work. Ask for a new one.",
  INVITE_EXPIRED: "This invite link has expired. Ask for a new one.",
  PAYER_HAND_OVER: "Choose who checks and pays before you leave.",
  PRODUCT_NOT_FOUND: "This item isn't available.",
  LIST_FULL: "The list is full. Order or remove something first.",
  LIST_EMPTY: "There's nothing on the list yet.",
  BEING_ORDERED: "This is being ordered right now.",
  NOT_YOURS: "Only the person who added it, or the one who pays, can change this.",
  NOT_FOUND: "This is no longer on the list.",
  FORBIDDEN: "Only admins can do this.",
  BAD_REQUEST: "Check the details and try again.",
};

/** A readable message for a family cart error. */
export const describeFamilyCartError = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return MESSAGES[msg] ?? "Something went wrong. Check your internet connection and try again.";
};

export const createFamilyCartApi = (client: Client) => ({
  get: () => call<FamilyCartState>(client, "family_cart"),
  /** A new invite link's code (makes the family cart the first time; the payer only). */
  invite: () => call<FamilyInvite>(client, "create_household_invite"),
  /** Stops every invite link; people already in stay. Returns how many links stopped. */
  stopInvites: () => call<number>(client, "stop_household_invites"),
  preview: (token: string) => call<FamilyInvitePreview>(client, "household_invite_preview", { p_token: token }),
  join: (token: string) => call<FamilyCartState>(client, "join_household", { p_token: token }),
  leave: () => call<FamilyCartState>(client, "leave_household"),
  removeMember: (memberId: string) => call<FamilyCartState>(client, "remove_household_member", { p_member_id: memberId }),
  /** Hands "checks and pays" to another member. */
  makePayer: (memberId: string) => call<FamilyCartState>(client, "set_household_payer", { p_member_id: memberId }),
  add: (productId: string, quantity = 1, note?: string | null) => call<FamilyCartState>(client, "family_cart_add", { p_product_id: productId, p_quantity: quantity, p_note: note?.trim() || null }),
  /** Sets the quantity and the note (empty: no note). */
  update: (lineId: string, quantity: number, note: string | null) => call<FamilyCartState>(client, "family_cart_update", { p_line_id: lineId, p_quantity: quantity, p_note: note?.trim() || null }),
  remove: (lineId: string) => call<FamilyCartState>(client, "family_cart_remove", { p_line_id: lineId }),
  /** The payer: the list into their own cart (add the lines to the device's cart, familyCartQuantities). */
  toCart: () => call<FamilyHandoff>(client, "family_cart_to_cart"),
  /** The payer: the lines waiting in their cart back on the list. */
  putBack: () => call<FamilyCartState>(client, "family_cart_put_back"),
  myData: () => call<FamilyCartData>(client, "my_family_cart_data"),

  /** Calls back on every change to the household (read get() again). Returns an unsubscribe function. */
  subscribe: (householdId: string, onChange: () => void): (() => void) => {
    const channel = client
      .channel(`household-${householdId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "household_pings", filter: `household_id=eq.${householdId}` }, () => onChange())
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  },

  // Admins (Console > Settings > Family cart)
  settings: () => call<FamilyCartSettings>(client, "admin_family_cart_settings"),
  saveSettings: (s: Pick<FamilyCartSettings, "max_members" | "invite_days" | "max_lines">) =>
    call<FamilyCartSettings>(client, "admin_update_family_cart_settings", { p_max_members: s.max_members, p_invite_days: s.invite_days, p_max_lines: s.max_lines }),
});
