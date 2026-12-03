import { sessionUserId, type Client } from "./client";
import type { AddressKind } from "./forOthers";

export type AddressLabel = "home" | "work" | "other";

export interface Address {
  id: string;
  user_id: string;
  label: AddressLabel;
  recipient_name: string | null;
  recipient_phone: string | null;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  is_default: boolean;
  created_at: string;
  /** Who it is for (0120): the customer's own, family ("Amma & Nanna" in for_name) or someone else. */
  kind: AddressKind;
  for_name: string | null;
  /** False: a one-time address for someone else, kept only on the order it is placed with (never listed). */
  saved: boolean;
  /** The point came from the receiver through "Ask them for their location". */
  location_request_id: string | null;
  /** heavy build (0150): the floor (0 ground, 1 to 30) and whether the building has a lift; null on addresses saved before. */
  floor: number | null;
  lift: boolean | null;
}

/** Who-it-is-for fields are optional: an address without them is the customer's own, saved. */
export type AddressInput = Omit<Address, "id" | "user_id" | "created_at" | "kind" | "for_name" | "saved" | "location_request_id" | "floor" | "lift"> &
  Partial<Pick<Address, "kind" | "for_name" | "saved" | "location_request_id" | "floor" | "lift">>;

const COLUMNS = "id, user_id, label, recipient_name, recipient_phone, line1, line2, landmark, city, state, pincode, lat, lng, is_default, created_at, kind, for_name, saved, location_request_id, floor, lift";
// The generated database types predate 0120's columns.
const table = (client: Client) => (client as unknown as { from: (t: string) => ReturnType<Client["from"]> }).from("addresses");

export const createAddressesApi = (client: Client) => ({
  list: async (): Promise<Address[]> => {
    const uid = await sessionUserId(client);
    if (!uid) return [];
    // One-time addresses for someone else are never listed (they live on their order).
    const { data, error } = await table(client).select(COLUMNS).eq("user_id", uid).eq("saved", true).order("is_default", { ascending: false }).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as Address[];
  },

  create: async (userId: string, input: AddressInput): Promise<Address> => {
    if (input.is_default) await client.from("addresses").update({ is_default: false }).eq("user_id", userId);
    const { data, error } = await table(client).insert({ ...input, user_id: userId } as never).select(COLUMNS).single();
    if (error) throw error;
    return data as unknown as Address;
  },

  update: async (userId: string, id: string, input: Partial<AddressInput>): Promise<Address> => {
    if (input.is_default) await client.from("addresses").update({ is_default: false }).eq("user_id", userId).neq("id", id);
    const { data, error } = await table(client).update(input as never).eq("id", id).select(COLUMNS).single();
    if (error) throw error;
    return data as unknown as Address;
  },

  remove: async (id: string): Promise<void> => {
    const { error } = await client.from("addresses").delete().eq("id", id);
    if (error) throw error;
  },
});
