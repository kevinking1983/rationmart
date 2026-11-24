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
}

export interface PhotoRequest {
  id: string;
  store_id: string;
  channel: string;
  image_paths: string[];
  note: string | null;
  payment_method: PaymentMethod;
  slot_start: string | null;
  status: "pending" | "billed" | "accepted" | "declined" | "cancelled" | "expired";
  order_id: string | null;
  created_at: string;
}

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PHOTO_BUCKET = "order-photos";

/** Customer side of B2B ordering and photo orders. */
export const createB2bApi = (client: Client) => ({
  /** B2B shops that deliver to a point, nearest first. */
  retailers: async (lat: number, lng: number): Promise<Retailer[]> => {
    const { data, error } = await client.rpc("b2b_retailers", { p_lat: lat, p_lng: lng });
    if (error) throw error;
    return withOpenStates(client, (data ?? []) as Retailer[]);
  },

  businessProfile: async (userId: string): Promise<BusinessProfile | null> => {
    const { data, error } = await client.from("business_profiles").select("business_name, gstin").eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return data;
  },

  saveBusinessProfile: async (userId: string, profile: BusinessProfile): Promise<void> => {
    const gstin = profile.gstin?.trim().toUpperCase() || null;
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
