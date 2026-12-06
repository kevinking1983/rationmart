import type { Json } from "@ration/shared";

import type { Client } from "./client";

export interface SupplierRow {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  /** Promised days from order to delivery. */
  lead_time_days: number;
  payment_terms_days: number;
  /** Paise. */
  min_order_value: number;
  notes: string | null;
  is_active: boolean;
}

export interface SupplierProductRow {
  supplier_id: string;
  product_id: string;
  supplier_code: string | null;
  case_size: number;
  min_order_qty: number;
  /** Paise per unit. */
  last_price: number | null;
  price_updated_at: string | null;
  is_preferred: boolean;
  products?: { name: string; unit_label: string; item_code: string | null } | null;
}

export type PurchaseOrderStatus = "draft" | "sent" | "partly_received" | "received" | "cancelled";

export interface PurchaseOrderRow {
  id: string;
  po_number: string;
  supplier_id: string;
  store_id: string;
  status: PurchaseOrderStatus;
  expected_at: string | null;
  notes: string | null;
  created_at: string;
  sent_at: string | null;
  closed_at: string | null;
  suppliers?: { name: string } | null;
  stores?: { name: string; code: string } | null;
  purchase_order_lines?: PurchaseOrderLineRow[];
}

export interface PurchaseOrderLineRow {
  id: string;
  product_id: string;
  quantity_ordered: number;
  unit_price: number | null;
  quantity_received: number;
  quantity_rejected: number;
  products?: { name: string; unit_label: string; item_code: string | null } | null;
}

export interface ReceiveLineInput {
  line_id: string;
  received: number;
  rejected?: number;
  unit_price?: number | null;
  batch_code?: string | null;
  expiry?: string | null;
}

export type ClaimReason = "rejected_delivery" | "damaged" | "expired" | "short" | "quality" | "price";
export type ClaimStatus = "open" | "claimed" | "credited" | "written_off";

export interface SupplierClaimRow {
  id: string;
  supplier_id: string;
  store_id: string | null;
  purchase_order_id: string | null;
  product_id: string | null;
  reason: ClaimReason;
  quantity: number | null;
  amount: number;
  status: ClaimStatus;
  credited_amount: number | null;
  reference: string | null;
  notes: string | null;
  created_at: string;
  closed_at: string | null;
  suppliers?: { name: string } | null;
  products?: { name: string; unit_label: string; item_code: string | null } | null;
  purchase_orders?: { po_number: string } | null;
}

export interface ReorderSuggestion {
  product_id: string;
  item_code: string | null;
  name: string;
  unit_label: string;
  supplier_id: string | null;
  supplier: string | null;
  available: number;
  on_order: number;
  daily_demand: number;
  days_in_stock: number;
  lead_days: number;
  days_left: number | null;
  suggested: number;
  unit_price: number | null;
  cost: number;
  within_budget: boolean;
  reason: string;
  /** "forecast": sized from the demand forecast (AI, feature demand_forecast); "average": the fixed 28-day formula. */
  basis?: "forecast" | "average";
  /** The forecast's error (WAPE, a fraction) over the last 14 days, when sized from it. */
  forecast_wape?: number | null;
  /** forecast build (0188, point 144): morning deliveries booked and paid for over the horizon, not made into orders yet (plain counting). */
  booked?: number;
  /** What is booked beyond the usual morning orders (already in the forecast or the average): added to the suggestion. */
  booked_extra?: number;
  /** Units short before a supplier order placed now can arrive (0: enough). */
  short_by?: number;
}

export interface SupplierScorecard {
  suppliers: {
    id: string; name: string; lead_time_days: number; is_active: boolean; orders: number; deliveries: number; on_time: number; avg_days_late: number | null;
    ordered_units: number; received_units: number; rejected_units: number; claims_open: number; credited: number; price_changes: number;
  }[];
  price_changes: { supplier: string; product: string; item_code: string | null; from: number; to: number; at: string }[];
  single_supplier_categories: { category: string; supplier: string; items: number }[];
}

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

const PRODUCT = "products(name, unit_label, item_code)";

/** Buying stock (admins): suppliers, purchase orders, receiving, claims, suggestions, scorecard. */
export interface ReceiveResult {
  status: PurchaseOrderStatus;
  price_alerts: { product_id: string; from: number; to: number }[];
  claims: number;
  /** Each received item's delivery ID (IN<store><YYMM><n>, e.g. INRC0126110012). */
  influx: { product_id: string; influx_id: string }[];
}

/** One delivery received on a purchase order (admin_purchase_receipts). */
export interface PurchaseReceipt {
  id: string;
  received_at: string;
  bill_reference: string | null;
  days_late: number | null;
  note: string | null;
  received_by: string | null;
  lines: { line_id: string; product_id: string; name: string; unit_label: string; received: number; rejected: number; unit_price: number | null; batch_code: string | null; expiry: string | null; influx_id: string | null }[];
}

export interface BillPhotoRow {
  id: string;
  purchase_order_id: string;
  receipt_id: string | null;
  path: string;
  created_at: string;
}

export const createPurchasingApi = (client: Client) => ({
  /** Supplier bill photos: always kept with the purchase order (and the goods-received entry). */
  billPhotos: {
    list: async (purchaseOrderId: string): Promise<BillPhotoRow[]> =>
      (await ok(client.from("purchase_bill_photos").select("id, purchase_order_id, receipt_id, path, created_at").eq("purchase_order_id", purchaseOrderId).order("created_at"))) as unknown as BillPhotoRow[],
    add: async (purchaseOrderId: string, file: Blob, contentType: string): Promise<string> => {
      const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : contentType === "application/pdf" ? "pdf" : "jpg";
      const path = `po/${purchaseOrderId}/bill-${Date.now()}.${ext}`;
      const { error } = await client.storage.from("supplier-bills").upload(path, file, { contentType });
      if (error) throw error;
      await ok(client.rpc("admin_add_bill_photo", { p_po_id: purchaseOrderId, p_path: path }));
      return path;
    },
    url: async (path: string): Promise<string> => {
      const { data, error } = await client.storage.from("supplier-bills").createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    },
  },
  suppliers: {
    list: async (): Promise<SupplierRow[]> => (await ok(client.from("suppliers").select("*").order("name"))) as unknown as SupplierRow[],
    save: async (row: Partial<SupplierRow> & Pick<SupplierRow, "name">): Promise<SupplierRow> =>
      (await ok(client.from("suppliers").upsert(row).select("*").single())) as unknown as SupplierRow,
    products: async (supplierId: string): Promise<SupplierProductRow[]> =>
      (await ok(client.from("supplier_products").select(`*, ${PRODUCT}`).eq("supplier_id", supplierId))) as unknown as SupplierProductRow[],
    /** Preferred: the supplier suggestions use for this item (one per item). */
    saveProduct: async (row: Omit<SupplierProductRow, "products" | "price_updated_at">): Promise<void> => {
      if (row.is_preferred) await ok(client.from("supplier_products").update({ is_preferred: false }).eq("product_id", row.product_id).neq("supplier_id", row.supplier_id));
      await ok(client.from("supplier_products").upsert({ ...row, price_updated_at: row.last_price ? new Date().toISOString() : null }));
    },
    removeProduct: async (supplierId: string, productId: string): Promise<void> => {
      await ok(client.from("supplier_products").delete().eq("supplier_id", supplierId).eq("product_id", productId));
    },
  },

  orders: {
    list: async (status?: PurchaseOrderStatus | "open"): Promise<PurchaseOrderRow[]> => {
      let q = client.from("purchase_orders").select("*, suppliers(name), stores(name, code), purchase_order_lines(quantity_ordered, unit_price, quantity_received, quantity_rejected)").order("created_at", { ascending: false }).limit(300);
      if (status === "open") q = q.in("status", ["draft", "sent", "partly_received"]);
      else if (status) q = q.eq("status", status);
      return (await ok(q)) as unknown as PurchaseOrderRow[];
    },
    get: async (id: string): Promise<PurchaseOrderRow | null> =>
      (await ok(client.from("purchase_orders").select(`*, suppliers(name), stores(name, code), purchase_order_lines(*, ${PRODUCT})`).eq("id", id).maybeSingle())) as unknown as PurchaseOrderRow | null,
    /** Creates (id null) or replaces a draft. Prices default to the supplier's last price. */
    save: (id: string | null, supplierId: string, storeId: string, lines: { product_id: string; quantity: number; unit_price?: number | null }[], expectedAt?: string | null, notes?: string | null) =>
      ok(client.rpc("admin_save_purchase_order", { p_id: id as string /* customer build: null = a new order (no default in SQL, so it must be sent) */, p_supplier_id: supplierId, p_store_id: storeId, p_lines: lines as unknown as Json, p_expected_at: expectedAt || undefined, p_notes: notes || undefined })) as Promise<string>,
    setStatus: (id: string, status: "sent" | "cancelled" | "received") => ok(client.rpc("admin_set_purchase_order_status", { p_id: id, p_status: status })),
    receive: async (id: string, lines: ReceiveLineInput[], billReference?: string, note?: string): Promise<ReceiveResult> =>
      (await ok(client.rpc("admin_receive_purchase_order", { p_id: id, p_lines: lines as unknown as Json, p_bill_reference: billReference || undefined, p_note: note || undefined }))) as unknown as ReceiveResult,
    /** Each delivery received on the order, with its lines' Influx IDs. */
    receipts: async (id: string): Promise<PurchaseReceipt[]> => ((await ok(client.rpc("admin_purchase_receipts", { p_po_id: id }))) ?? []) as unknown as PurchaseReceipt[],
  },

  claims: {
    list: async (open = true): Promise<SupplierClaimRow[]> => {
      let q = client.from("supplier_claims").select(`*, suppliers(name), ${PRODUCT}, purchase_orders(po_number)`).order("created_at", { ascending: false }).limit(300);
      if (open) q = q.in("status", ["open", "claimed"]);
      return (await ok(q)) as unknown as SupplierClaimRow[];
    },
    create: async (row: Pick<SupplierClaimRow, "supplier_id" | "reason" | "amount"> & Partial<Pick<SupplierClaimRow, "store_id" | "product_id" | "quantity" | "notes" | "purchase_order_id">>): Promise<void> => {
      await ok(client.from("supplier_claims").insert(row));
    },
    setStatus: (id: string, status: Exclude<ClaimStatus, "open">, creditedAmount?: number | null, reference?: string) =>
      ok(client.rpc("admin_set_claim_status", { p_id: id, p_status: status, p_credited_amount: creditedAmount ?? undefined, p_reference: reference || undefined })),
  },

  /** A fixed formula's suggestions (not AI); a person creates the order. Budget in paise. */
  suggestions: async (storeId: string, budget?: number | null, coverDays = 7, safetyDays = 2): Promise<ReorderSuggestion[]> =>
    ((await ok(client.rpc("admin_reorder_suggestions", { p_store_id: storeId, p_budget: budget ?? undefined, p_cover_days: coverDays, p_safety_days: safetyDays }))) ?? []) as unknown as ReorderSuggestion[],

  scorecard: async (days = 90): Promise<SupplierScorecard> => (await ok(client.rpc("admin_supplier_scorecard", { p_days: days }))) as unknown as SupplierScorecard,
});

export const describePurchasingError = (code: string): string | null =>
  ({
    NOT_A_RATION_LOCATION: "Purchase orders are for RationMart dark stores and godowns.",
    INVALID_TRANSITION: "That is not possible in the order's current state.",
    BAD_REQUEST: "Check the lines: every quantity must be 1 or more.",
  })[code] ?? null;
