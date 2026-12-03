import type { PaymentMethod } from "@ration/shared";

import type { Client } from "./client";
import { withOpenStates, type OpenState, type ServingStore } from "./stores";

export interface Retailer {
  id: string;
  name: string;
  code: string;
  address: string;
  is_open: boolean;
  /** "self": the shop delivers; "ration": a RATION rider collects from the shop. */
  delivery_mode: "self" | "ration";
  min_order_amount: number;
  delivery_fee: number;
  free_delivery_above: number;
  /** "auto": stock is kept in RATION and in-stock orders are accepted at once; "review": the shop confirms every order. */
  order_mode: "auto" | "review";
  /** How long the shop has to confirm stock (review shops). */
  confirm_minutes: number;
  /** Whether it takes orders now (withOpenStates). */
  open_state?: OpenState;
  opens_next?: string | null;
  /** Paused by the shop (0095): when it takes orders again. */
  reopens_at?: string | null;
  distance_m: number;
}

export interface BusinessProfile {
  business_name: string;
  gstin: string | null;
  /** b2border (0151): the rest of the business form (b2bOrders.ts, BusinessDetails). */
  legal_name?: string | null;
  business_type?: string | null;
  billing_same?: boolean;
  billing_line?: string | null;
  billing_city?: string | null;
  billing_pincode?: string | null;
  billing_state?: string | null;
  receiving_days?: number[];
  receiving_times?: { from: string; to: string }[];
}

export interface PhotoRequest {
  id: string;
  store_id: string;
  channel: string;
  image_paths: string[];
  note: string | null;
  payment_method: PaymentMethod;
  slot_start: string | null;
  /** draft: the customer has not sent it yet; fixed: the customer fixed it and ordered it themselves (0121). */
  status: "draft" | "pending" | "billed" | "accepted" | "declined" | "cancelled" | "expired" | "fixed";
  order_id: string | null;
  created_at: string;
}

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** A made-up GSTIN with a correct check character, for hints on screen. */
export const GSTIN_EXAMPLE = "29ABCDE1234F1ZW";

/** What a visitor sees on B2B (decided 25 Nov 2026). */
export const B2B_LOGIN_TEXT = "B2B is for GST-registered businesses. Log in to continue.";

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** A GSTIN as typed, tidied: no spaces, capital letters. */
export const tidyGstin = (typed: string): string => typed.replace(/\s+/g, "").toUpperCase();

/**
 * A GSTIN's shape and its check character (the standard GSTIN checksum, base 36), as the database
 * checks it (public.gstin_valid, 0099): catches a mistyped or made-up number before saving.
 */
export const gstinValid = (gstin: string | null | undefined): boolean => {
  if (!gstin || !GSTIN_PATTERN.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GSTIN_CHARS.indexOf(gstin[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
};

/** Why a business name and GSTIN cannot be saved yet, or null when they can. */
export const businessProfileProblem = (name: string, gstin: string): string | null => {
  if (name.trim().length < 2) return "Enter your business name.";
  const code = tidyGstin(gstin);
  if (!code) return "Enter your GSTIN.";
  if (code.length !== 15 || !GSTIN_PATTERN.test(code)) return `A GSTIN has 15 letters and numbers, for example ${GSTIN_EXAMPLE}. Check yours.`;
  if (!gstinValid(code)) return "That GSTIN does not look right: one of its letters or numbers may be mistyped. Check it against your GST certificate.";
  return null;
};

/** The business profile's save error as a sentence (the database refuses a GSTIN that fails its check). */
export const describeBusinessError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  if (/GSTIN_INVALID|business_profiles_gstin_check/.test(m)) return "That GSTIN does not look right: one of its letters or numbers may be mistyped. Check it against your GST certificate.";
  if (/GSTIN_REQUIRED/.test(m)) return "Enter your GSTIN.";
  if (/business_name_check/.test(m)) return "Enter your business name.";
  return m || "Could not save. Check your internet connection and try again.";
};

/**
 * Whether B2B opens for this person (0099): "login" for a visitor, "business" for a login without
 * a business name and a GSTIN that passes, "ok" otherwise. The server applies the same rule.
 * b2border (0151): the type of business is a must too (the form asks it of businesses saved before).
 */
export type B2bAccess = "login" | "business" | "ok";
export const b2bAccessFor = (signedIn: boolean, profile: BusinessProfile | null | undefined): B2bAccess =>
  !signedIn ? "login" : profile && gstinValid(profile.gstin) && !!profile.business_type ? "ok" : "business";
export const PHOTO_BUCKET = "order-photos";

/** Customer side of B2B ordering and photo orders. */
export const createB2bApi = (client: Client) => ({
  /** B2B shops that deliver to a point, nearest first (none without a login and a GSTIN, 0099). */
  retailers: async (lat: number, lng: number): Promise<Retailer[]> => {
    const { data, error } = await client.rpc("b2b_retailers", { p_lat: lat, p_lng: lng });
    if (error) throw error;
    return withOpenStates(client, (data ?? []) as Retailer[]);
  },

  businessProfile: async (userId: string): Promise<BusinessProfile | null> => {
    // b2border (0151): the whole business form.
    const { data, error } = await (client as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }> } } } })
      .from("business_profiles")
      .select("business_name, gstin, legal_name, business_type, billing_same, billing_line, billing_city, billing_pincode, billing_state, receiving_days, receiving_times")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return data as BusinessProfile | null;
  },

  saveBusinessProfile: async (userId: string, profile: BusinessProfile): Promise<void> => {
    const gstin = profile.gstin ? tidyGstin(profile.gstin) || null : null;
    const { error } = await client.from("business_profiles").upsert({ user_id: userId, business_name: profile.business_name.trim(), gstin });
    if (error) throw error;
  },

  /**
   * Order by photo: uploads the pictures (to <user id>/ in the private order-photos bucket) and
   * creates the request. An executive builds the bill; it then appears as an order to accept.
   */
  createPhotoRequest: async (
    userId: string,
    input: { store_id: string; address_id: string; note?: string | null; payment_method?: PaymentMethod; slot_start?: string | null },
    photos: { body: Blob | ArrayBuffer; contentType: string }[],
  ): Promise<string> => {
    const paths: string[] = [];
    for (const [i, photo] of photos.entries()) {
      const ext = photo.contentType.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
      const path = `${userId}/${Date.now().toString(36)}-${i}.${ext}`;
      const { error } = await client.storage.from(PHOTO_BUCKET).upload(path, photo.body, { contentType: photo.contentType });
      if (error) throw error;
      paths.push(path);
    }
    const { data, error } = await client.rpc("create_photo_request", {
      p_store_id: input.store_id,
      p_address_id: input.address_id,
      p_paths: paths,
      p_note: input.note ?? undefined,
      p_payment_method: input.payment_method ?? "cod",
      p_slot_start: input.slot_start ?? undefined,
    });
    if (error) throw error;
    return data as string;
  },

  myPhotoRequests: async (): Promise<PhotoRequest[]> => {
    const { data, error } = await client.from("photo_requests").select("id, store_id, channel, image_paths, note, payment_method, slot_start, status, order_id, created_at").order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    return (data ?? []) as PhotoRequest[];
  },

  cancelPhotoRequest: async (id: string): Promise<void> => {
    const { error } = await client.rpc("cancel_photo_request", { p_request_id: id });
    if (error) throw error;
  },

  /** A short-lived link to a private photo (request pictures, a retailer's bill). */
  photoUrl: async (path: string): Promise<string> => {
    const { data, error } = await client.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  },
});

/** A chosen B2B shop as the section's store (catalogue, cart and checkout use ServingStore). */
export const retailerAsStore = (r: Retailer): ServingStore => ({
  id: r.id,
  name: r.name,
  code: r.code,
  kind: "retailer",
  is_open: r.is_open,
  promised_minutes: 0,
  min_order_amount: r.min_order_amount,
  delivery_fee: r.delivery_fee,
  free_delivery_above: r.free_delivery_above,
  opens_at: "",
  closes_at: "",
  distance_m: r.distance_m,
  confirm_minutes: r.confirm_minutes,
  delivery_mode: r.delivery_mode,
  open_state: r.open_state,
  opens_next: r.opens_next,
  reopens_at: r.reopens_at,
  order_mode: r.order_mode,
});
