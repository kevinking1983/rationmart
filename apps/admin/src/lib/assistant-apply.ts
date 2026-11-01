"use client";

/**
 * Accepting an admin-assistant suggestion (company rule, CLAUDE.md): each one goes through the same
 * function a person uses on the console's own pages, with the person's own login, so it is logged
 * under them (purchase orders' created_by, the ticket's log, the order's events, goods received by).
 * Only then is the decision recorded (ai_decide), with what was done. Nothing here runs on its own:
 * the assistant's Accept button calls it.
 */
import type { AdminPriceItem, AdminRecommendation, ProductRow } from "@ration/api";

import { admin, desk, partner, purchasing, usp } from "./api";

type Of<T extends AdminRecommendation["type"]> = Extract<AdminRecommendation, { type: T }>;
export type Applied = Record<string, unknown>;

/** The percentage off MRP that gives this price (Inventory's bulk price action rounds to the rupee). */
export const percentForPrice = (mrp: number, price: number): number => {
  const target = Math.min(mrp, Math.max(100, Math.round(price / 100) * 100));
  return Math.max(0, Math.min(99, Math.round((100 - (target * 100) / mrp) * 100) / 100));
};
export const priceOffMrp = (mrp: number, percent: number) => Math.min(mrp, Math.max(100, Math.round((mrp * (100 - percent)) / 10_000) * 100));

/** Purchase orders: Buying > Purchase orders' "create" (a draft, created by this person). */
export const applyReorder = async (rec: Of<"reorder">): Promise<Applied> => {
  const ids: string[] = [];
  for (const o of rec.orders) {
    const lines = o.lines.filter((l) => l.quantity > 0).map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit_price: l.unit_price }));
    if (!lines.length) continue;
    ids.push(await purchasing.orders.save(null, o.supplier_id, o.store_id, lines, null, "From an assistant suggestion (AI), checked by a person"));
  }
  return ids.length ? { purchase_order_id: ids[0], purchase_order_ids: ids } : { purchase_order_ids: [] };
};

/** Prices: Inventory's bulk price action (percent off MRP) at that location, one item at a time. */
export const applyPrices = async (items: AdminPriceItem[]): Promise<Applied> => {
  const done: { store_id: string; product_id: string; percent_off_mrp: number; price: number }[] = [];
  for (const i of items) {
    const percent = percentForPrice(i.mrp, i.new_price);
    await partner.bulkUpdate(i.store_id, [i.product_id], "price_off_mrp", percent);
    done.push({ store_id: i.store_id, product_id: i.product_id, percent_off_mrp: percent, price: priceOffMrp(i.mrp, percent) });
  }
  return { prices: done };
};

/** Tickets first: the desk's own priority change (in the ticket's log under this person). */
export const applyTicketPriority = async (rec: Of<"ticket_priority">): Promise<Applied> => {
  const changed: string[] = [];
  for (const t of rec.tickets) {
    if (t.priority === t.priority_now) continue;
    await desk.update(t.ticket_id, { priority: t.priority });
    changed.push(t.ticket_id);
  }
  return { ticket_ids: changed };
};

/** Duplicates: hide each duplicate from sale with the Products page's own save (its history stays). */
export const applyMerges = async (rec: Of<"merge_duplicates">, products: ProductRow[]): Promise<Applied> => {
  const hidden: string[] = [];
  for (const g of rec.groups) {
    for (const h of g.hide) {
      const row = products.find((p) => p.id === h.product_id);
      if (!row || !row.is_active) continue;
      await admin.products.upsert({ ...row, is_active: false });
      hidden.push(row.id);
    }
  }
  return { hidden_product_ids: hidden, kept_product_ids: rec.groups.map((g) => g.keep.product_id) };
};

/** A rider: the order page's own "assign rider" (the order's events show this person). */
export const applyRider = async (rec: Of<"rider_for_order">, riderId: string): Promise<Applied> => {
  await admin.orders.assignRider(rec.order_id, riderId);
  return { order_id: rec.order_id, rider_id: riderId };
};

/** Goods received: the purchase order's own "receive" (received by this person). */
export const applyReceive = async (rec: Of<"receive_goods">): Promise<Applied> => {
  const lines = rec.lines.filter((l) => l.received > 0 || l.rejected > 0)
    .map((l) => ({ line_id: l.line_id, received: l.received, rejected: l.rejected, unit_price: l.unit_price, batch_code: l.batch_code, expiry: l.expiry }));
  const result = await purchasing.orders.receive(rec.purchase_order_id, lines, rec.bill_reference ?? undefined, "Read from a photo by the assistant (AI), checked by a person");
  return { received_purchase_order_id: rec.purchase_order_id, lines: lines.length, result };
};

/** A supplier's prices: Buying > Suppliers' own item save. */
export const applySupplierCosts = async (rec: Of<"supplier_costs">): Promise<Applied> => {
  for (const l of rec.lines) {
    await purchasing.suppliers.saveProduct({
      supplier_id: rec.supplier_id, product_id: l.product_id, supplier_code: l.supplier_code, case_size: l.case_size, min_order_qty: l.min_order_qty,
      last_price: l.new_price, is_preferred: l.is_preferred,
    });
  }
  return { supplier_id: rec.supplier_id, product_ids: rec.lines.map((l) => l.product_id) };
};

/** Drafts that can be saved: the product's description (Products page) or its Telugu/Hindi name (Rules). */
export const saveDescription = async (productId: string, text: string, products: ProductRow[]): Promise<Applied> => {
  const row = products.find((p) => p.id === productId);
  if (!row) throw new Error("Product not found");
  await admin.products.upsert({ ...row, description: text.trim() });
  return { product_id: productId, saved: "description" };
};
export const saveProductName = async (productId: string, lang: "te" | "hi", text: string): Promise<Applied> => {
  await usp.admin.setProductName(productId, lang, text);
  return { product_id: productId, saved: `name_${lang}` };
};
