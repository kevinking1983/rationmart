import type { Json, PaymentMethod } from "@ration/shared";

import type { Client } from "./client";
import { errorMessage } from "./errors";

/** Tick-box defaults for the admin's order forms (Business Console > Settings). */
export interface AdminSettings {
  create_notify: boolean;
  /** B2B: new admin orders skip the shop's stock check. */
  create_skip_confirmation: boolean;
  edit_notify: boolean;
  sim_notify: boolean;
  /** 10-minute orders. */
  sim_speed: SimSpeedMode;
  /** 2-day and B2B orders (no real-time option). */
  sim_speed_scheduled: Exclude<SimSpeedMode, "realistic">;
  sim_factor: number;
  sim_hiccups: boolean;
  /** 10-minute and 2-day: the freshness promise is shown and picking keeps it. */
  freshness_promise: boolean;
  /** Read-only: the ride simulator on the test computer has reported in during the last 90 s. */
  simulator_online: boolean;
}

export type SimSpeedMode = "instant" | "adjustable" | "realistic";
export type SimEnding = "delivered" | "cancelled_by_store" | "rejected_by_customer";

export interface AdminOrderItemInput {
  /** An existing line (edits); omit for a new line. */
  id?: string;
  product_id: string;
  quantity: number;
  /** Paise; defaults to the location's price. Never above MRP. */
  unit_price?: number | null;
}

export interface AdminCreateOrderInput {
  userId: string;
  storeId: string;
  addressId: string;
  items: AdminOrderItemInput[];
  paymentMethod: PaymentMethod;
  /** Online payment already received outside the app (recorded, never charged). */
  paid?: boolean;
  slotStart?: string | null;
  slotEnd?: string | null;
  customerNote?: string | null;
  tip?: number;
  /** B2B: skip the retailer's stock confirmation. */
  skipConfirmation?: boolean;
  notify?: boolean;
  note?: string | null;
}

export interface SimulationConfig {
  user_id: string;
  address_id: string;
  store_id: string;
  items: { product_id: string; quantity: number }[];
  payment_method: PaymentMethod;
  collect_via?: "cash" | "upi";
  customer_note?: string | null;
  tip?: number;
  delivery: { by: "ration" | "shop"; rider_id: string | null };
  speed: { mode: SimSpeedMode; factor?: number };
  ending: SimEnding;
  hiccups: boolean;
  notify: boolean;
}

export interface SimulationRow {
  id: string;
  status: "queued" | "running" | "done" | "stopped" | "failed";
  order_id: string | null;
  order_number: string | null;
  progress: string | null;
  error: string | null;
  step: number;
  config: Json;
  plan: { steps?: { index: number; action: string; label?: string; at: string; play_at: string }[]; summary?: { play_seconds: number; recorded_minutes: number; route_km: number } } | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface AdminLogRow {
  id: number;
  action: "create" | "edit" | "void" | "unvoid" | "simulate" | "simulate_stop" | "void_simulated";
  order_id: string | null;
  order_number: string | null;
  changes: Record<string, { from?: unknown; to?: unknown } | unknown> | null;
  note: string | null;
  created_at: string;
  profiles: { full_name: string | null; phone: string | null } | null;
}

export interface VoidedOrderRow {
  id: string;
  order_id: string;
  order_number: string;
  status: string | null;
  total: number | null;
  order_created_at: string | null;
  stock_returned: boolean;
  /** Voided from the simulated orders (kept in their own list). */
  simulated: boolean;
  reason: string | null;
  voided_at: string;
  profiles: { full_name: string | null; phone: string | null } | null;
}

export interface SimulatedOrderRow {
  order_id: string;
  order_number: string;
  simulation_id: string | null;
  created_at: string;
  snapshot: { order?: { status?: string; total?: number; channel?: string } } | null;
}

export interface PickPerson {
  id: string;
  full_name: string | null;
  phone: string | null;
  role: string;
  business_profiles: { business_name: string; gstin: string | null } | null;
}

export interface PickProduct {
  product_id: string;
  /** Readable item ID: department + category number + serial (GK02-0013), or the shop code for a shop's own item. */
  item_code: string;
  name: string;
  unit_label: string;
  mrp: number;
  price: number;
  available: number;
  listed: boolean;
}

export interface UnmetDemandReport {
  days: number;
  /** Searches that found nothing, or nothing in stock (most frequent first). */
  searches: { query: string; times: number; people: number; no_results: number; last_at: string }[];
  /** Items viewed while out of stock, and how long items were out. */
  items: { store_id: string; store: string; product_id: string; item_code: string | null; name: string; unit_label: string; views_while_out: number; people: number; hours_out: number; out_now: boolean }[];
  /** People who opened their cart, and how many placed an order within two hours. */
  checkouts: { started: number; ordered: number };
  checkout_errors: { code: string; times: number }[];
  /** People asking to be told when an area they are in is served. */
  waitlist: number;
}

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

/** Admin-only powers over orders, the admin log and ride simulations. */
export const createAdminToolsApi = (client: Client) => ({
  settings: {
    get: async (): Promise<AdminSettings> => (await ok(client.rpc("admin_settings_get"))) as unknown as AdminSettings,
    set: async (patch: Partial<Omit<AdminSettings, "simulator_online">>): Promise<AdminSettings> =>
      (await ok(client.rpc("admin_settings_set", { p_settings: patch as Json }))) as unknown as AdminSettings,
  },

  orders: {
    create: async (i: AdminCreateOrderInput): Promise<{ order_id: string; order_number: string; status: string; total: number }> =>
      (await ok(
        client.rpc("admin_create_order", {
          p_user_id: i.userId,
          p_store_id: i.storeId,
          p_address_id: i.addressId,
          p_items: i.items as unknown as Json,
          p_payment_method: i.paymentMethod,
          p_paid: i.paid ?? false,
          p_slot_start: i.slotStart ?? undefined,
          p_slot_end: i.slotEnd ?? undefined,
          p_customer_note: i.customerNote ?? undefined,
          p_tip: i.tip ?? 0,
          p_skip_confirmation: i.skipConfirmation ?? false,
          p_notify: i.notify ?? true,
          p_note: i.note ?? undefined,
        }),
      )) as unknown as { order_id: string; order_number: string; status: string; total: number },
    /**
     * fields: see public.admin_update_order. items replaces the whole list when given. A real order's
     * stock register changes only when ticketId names the customer service ticket on this order the
     * change comes from (e.g. a missing item goes back into stock).
     */
    update: (orderId: string, input: { fields?: Record<string, unknown>; items?: AdminOrderItemInput[] | null; events?: { id: string; created_at?: string; note?: string | null }[] | null; ticketId?: string | null; notify?: boolean; note?: string | null }) =>
      ok(
        client.rpc("admin_update_order", {
          p_order_id: orderId,
          p_fields: (input.fields ?? {}) as Json,
          p_items: (input.items ?? undefined) as Json | undefined,
          p_events: (input.events ?? undefined) as Json | undefined,
          p_ticket_id: input.ticketId ?? undefined,
          p_notify: input.notify ?? false,
          p_note: input.note ?? undefined,
        }),
      ),
    /** A real order's stock register stays the same; a simulated order's stock lines go with it. */
    void: (orderId: string, reason: string | null) =>
      ok(client.rpc("admin_void_order", { p_order_id: orderId, p_reason: reason ?? undefined })) as Promise<string>,
    /** Customer service tickets on this order, for "this change comes from a ticket". */
    tickets: async (orderId: string): Promise<{ id: string; ticket_number: string; category: string; status: string; created_at: string }[]> =>
      (await ok(client.from("support_tickets").select("id, ticket_number, category, status, created_at").eq("order_id", orderId).order("created_at", { ascending: false }))) as unknown as { id: string; ticket_number: string; category: string; status: string; created_at: string }[],
    unvoid: (voidId: string) => ok(client.rpc("admin_unvoid_order", { p_void_id: voidId })) as Promise<string>,
    voided: (): Promise<VoidedOrderRow[]> =>
      ok(client.from("voided_orders").select("id, order_id, order_number, status, total, order_created_at, stock_returned, simulated, reason, voided_at, profiles!voided_orders_voided_by_fkey(full_name, phone)").order("voided_at", { ascending: false }).limit(500)) as unknown as Promise<VoidedOrderRow[]>,
    simulated: (): Promise<SimulatedOrderRow[]> =>
      ok(client.from("simulated_orders").select("order_id, order_number, simulation_id, created_at, snapshot").order("created_at", { ascending: false }).limit(500)) as unknown as Promise<SimulatedOrderRow[]>,
    /** Their stock lines go with them, as if they never happened. */
    voidSimulated: () => ok(client.rpc("admin_void_simulated")) as Promise<number>,
    /** A simulated order keeps stock where it was, so edits and voids have no stock tick box. */
    isSimulated: async (orderId: string): Promise<boolean> =>
      !!(await ok(client.from("simulated_orders").select("order_id").eq("order_id", orderId).maybeSingle())),
  },

  /** Lookups for the Create order form. */
  pick: {
    /** People to order for; business_profiles is their B2B business (a GSTIN is needed for B2B). */
    people: async (query: string): Promise<PickPerson[]> => {
      const q = query.trim().replace(/[%,()]/g, "");
      let req = client.from("profiles").select("id, full_name, phone, role, business_profiles(business_name, gstin)").order("full_name").limit(25);
      if (q) req = req.or(`phone.ilike.%${q.replace(/\D/g, "") || q}%,full_name.ilike.%${q}%`);
      return (await ok(req)) as unknown as PickPerson[];
    },
    addresses: async (userId: string): Promise<{ id: string; label: string; line1: string; line2: string | null; city: string; pincode: string; lat: number; lng: number }[]> =>
      (await ok(client.from("addresses").select("id, label, line1, line2, city, pincode, lat, lng").eq("user_id", userId).order("created_at"))) as unknown as { id: string; label: string; line1: string; line2: string | null; city: string; pincode: string; lat: number; lng: number }[],
    /** The location of this kind that would serve the address for a customer (the admin may choose another). */
    serving: async (kind: "dark_store" | "godown", lat: number, lng: number): Promise<string | null> => {
      const { data } = await client.rpc("serving_locations", { p_lat: lat, p_lng: lng });
      const rows = (data ?? []) as unknown as { id: string; channel: string }[];
      return rows.find((r) => r.channel === (kind === "dark_store" ? "ten_min" : "two_day"))?.id ?? null;
    },
    /** The location's whole inventory, or the items matching a name, item ID (GK02-0013) or product id. */
    products: async (storeId: string, query: string): Promise<PickProduct[]> =>
      ((await ok(client.rpc("admin_pick_products", { p_store_id: storeId, p_query: query.trim() || undefined }))) ?? []) as unknown as PickProduct[],
    slots: async (storeId: string): Promise<{ slot_start: string; slot_end: string; remaining: number }[]> =>
      ((await ok(client.rpc("available_slots", { p_store_id: storeId }))) ?? []) as unknown as { slot_start: string; slot_end: string; remaining: number }[],
    /** A shop's own people (owner, staff, delivery partners), for "delivered by the shop". */
    shopPeople: async (storeId: string): Promise<{ user_id: string; role: string; full_name: string | null; phone: string | null }[]> => {
      const rows = (await ok(client.from("store_members").select("user_id, role, profiles!store_members_user_id_fkey(full_name, phone)").eq("store_id", storeId))) as unknown as { user_id: string; role: string; profiles: { full_name: string | null; phone: string | null } | null }[];
      return rows.map((r) => ({ user_id: r.user_id, role: r.role, full_name: r.profiles?.full_name ?? null, phone: r.profiles?.phone ?? null }));
    },
    /** RATION's riders (not tied to a shop). */
    riders: async (): Promise<{ id: string; full_name: string | null; phone: string | null; online: boolean }[]> => {
      const riders = (await ok(client.from("profiles").select("id, full_name, phone").eq("role", "rider").order("full_name"))) as unknown as { id: string; full_name: string | null; phone: string | null }[];
      const shopRiders = new Set(((await ok(client.from("store_members").select("user_id").eq("role", "delivery"))) as unknown as { user_id: string }[]).map((m) => m.user_id));
      const online = new Set(((await ok(client.from("rider_locations").select("rider_id").eq("is_online", true))) as unknown as { rider_id: string }[]).map((r) => r.rider_id));
      return riders.filter((r) => !shopRiders.has(r.id)).map((r) => ({ ...r, online: online.has(r.id) }));
    },
  },

  reports: {
    /** What customers wanted but could not buy, over the last `days` days (optionally one location). */
    unmetDemand: async (days: number, storeId?: string | null): Promise<UnmetDemandReport> =>
      (await ok(client.rpc("admin_unmet_demand", { p_days: days, p_store_id: storeId ?? undefined }))) as unknown as UnmetDemandReport,
  },

  log: {
    list: async (opts: { orderId?: string; action?: AdminLogRow["action"]; limit?: number } = {}): Promise<AdminLogRow[]> => {
      let q = client.from("admin_order_log").select("id, action, order_id, order_number, changes, note, created_at, profiles!admin_order_log_admin_id_fkey(full_name, phone)").order("created_at", { ascending: false }).limit(opts.limit ?? 200);
      if (opts.orderId) q = q.eq("order_id", opts.orderId);
      if (opts.action) q = q.eq("action", opts.action);
      return (await ok(q)) as unknown as AdminLogRow[];
    },
  },

  simulations: {
    start: (config: SimulationConfig) => ok(client.rpc("admin_start_simulation", { p_config: config as unknown as Json })) as Promise<string>,
    stop: (id: string) => ok(client.rpc("admin_stop_simulation", { p_id: id })),
    get: async (id: string): Promise<SimulationRow | null> =>
      (await ok(client.from("admin_simulations").select("id, status, order_id, order_number, progress, error, step, config, plan, created_at, started_at, finished_at").eq("id", id).maybeSingle())) as unknown as SimulationRow | null,
    list: async (limit = 50): Promise<SimulationRow[]> =>
      (await ok(client.from("admin_simulations").select("id, status, order_id, order_number, progress, error, step, config, plan, created_at, started_at, finished_at").order("created_at", { ascending: false }).limit(limit))) as unknown as SimulationRow[],
  },
});

/** Readable messages for the admin tools' errors. */
export const describeAdminToolsError = (e: unknown): string => {
  const m = errorMessage(e);
  const map: Record<string, string> = {
    FORBIDDEN: "Only admins can do this.",
    SIMULATOR_OFFLINE: "The ride simulator is not running. It runs with the test environment (npm run test-env -- start).",
    SIMULATION_RUNNING: "Wait for running simulations to finish (or stop them) first.",
    INVALID_SPEED: "Realistic speed is only for 10-minute orders.",
    INVALID_ENDING: "That ending does not fit this kind of order.",
    RIDER_REQUIRED: "Choose who delivers.",
    EMPTY_CART: "Add at least one item.",
    EMPTY_ORDER: "An order needs at least one item.",
    ADDRESS_NOT_FOUND: "That address does not belong to this customer.",
    STORE_NOT_FOUND: "Choose a location.",
    SLOT_REQUIRED: "This godown has no delivery slot open: choose one.",
    ITEM_IN_SUPPORT_TICKET: "A support ticket refers to that item; it cannot be removed.",
    ALREADY_RESTORED: "This order is already back.",
    NOT_A_RIDER: "That person cannot be the rider.",
    PAYMENT_METHOD_NOT_ALLOWED: "Choose another payment method.",
    INVALID_SETTING: "That setting is not allowed.",
    BUYER_GSTIN_REQUIRED: "This customer has no GSTIN. B2B orders need the buyer's GSTIN: they add it at checkout (Your business).",
    SHOP_GSTIN_REQUIRED: "This shop has no GSTIN yet. Add it under Stores (Edit) before it takes B2B orders.",
    GSTIN_REQUIRED: "A GSTIN is required.",
    TICKET_NOT_FOR_ORDER: "That ticket is not about this order.",
  };
  if (m.startsWith("ABOVE_MRP:")) return `${m.slice(10)}: the price cannot be above MRP.`;
  if (m.startsWith("PRODUCT_UNAVAILABLE")) return "One of the products no longer exists.";
  if (m.startsWith("NOT_ORDERABLE:")) return `${m.slice(14)} cannot be ordered.`;
  return map[m] ?? m;
};
