// The bill for every order (0077, owner's point 68, decided with the company's CA): the customer
// app, the website and the Console's order view all show it. The server (order_bill) works out
// every number in paise; this file only turns them into rows, the same on every screen. Display
// only: no download or PDF, and no formal tax invoice (the CA makes those at filing time).
import { brandMark, COMPANY, formatInr, type Company, type PaymentMethod } from "@ration/shared";

import type { Client } from "./client";
import { errorMessage } from "./errors";

export type BillItemState = "ok" | "reduced" | "removed" | "replaced" | "substitute" | "unitemised";

export interface BillItem {
  id: string | null;
  name: string;
  unit_label: string | null;
  /** What the customer ordered, and what came. */
  ordered: number | null;
  quantity: number | null;
  unit_price: number | null;
  mrp: number | null;
  amount: number;
  state: BillItemState;
  /** A replacement: the item it replaces. */
  replaces: string | null;
  /** An item not found and replaced: what came instead. */
  replaced_by: string | null;
  /** A loose size: the weight (or pieces) packed for this line, in its base unit. */
  packed_amount: number | null;
  packed_unit: "g" | "ml" | "piece" | "bunch" | null;
  /** null: the GST rate is not set for this item yet. */
  gst_rate: number | null;
  hsn_code: string | null;
  taxable_value: number | null;
  tax: number | null;
}

export interface BillFee {
  kind: "delivery" | "handling" | "other";
  /** pricing build (0141): which fee other than delivery (kind stays "handling" so older apps add it up). */
  part?: "small_cart" | "bags" | null;
  label?: string;
  amount: number;
  gst_rate: number | null;
  taxable_value: number | null;
  tax: number | null;
}

export interface BillPayment {
  provider: string;
  method: PaymentMethod;
  amount: number;
  /** paid; to_pay: cash on delivery not collected yet; waiting: an online payment not made yet. */
  state: "paid" | "to_pay" | "waiting";
  collected_via: "cash" | "upi" | null;
  at: string;
}

export interface BillAfterLine {
  kind: "refund" | "coupon" | "charge" | "owed" | "waived";
  label: string;
  amount: number;
  to: "original" | "wallet" | "manual" | "coupon" | null;
  method: PaymentMethod | null;
  /** failed (0161): a refund the gateway could not make; shown, not counted, until a person settles it. */
  state: "done" | "on_the_way" | "failed";
  /** recall build (0195, point 216): instant (sent at the instant speed: "in minutes") or standard; absent or null: as before. */
  speed?: "instant" | "standard" | null;
  /** false: shown only, not in net paid. */
  counts: boolean;
  /** -1 money back, +1 money paid. */
  sign: -1 | 1;
  at: string;
  /**
   * A refund to the original payment that was bigger than what the payment still held: the part
   * that went back to the RATION wallet because it came from there (0093). It is in amount.
   */
  wallet_part?: number;
}

export interface BillGstGroup {
  rate: number;
  value: number;
  taxable_value: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
  items_taxable_value: number;
  items_tax: number;
  fees_taxable_value: number;
  fees_tax: number;
}

export interface OrderBill {
  order_id: string;
  order_number: string;
  status: string;
  channel: string;
  placed_at: string;
  placed_at_ist: string;
  delivered_at: string | null;
  delivered_at_ist: string | null;
  bill_date: string;
  store: { name: string; code: string; kind: string };
  deliver_to: string | null;
  buyer: { business_name: string; gstin: string | null } | null;
  seller: { kind: "ration" | "shop"; legal_name: string | null; gstin: string | null; fssai: string | null; address: string | null };
  items: BillItem[];
  item_total: number;
  mrp_savings: number;
  fees: BillFee[];
  discount: number;
  coupon_code: string | null;
  free_delivery: boolean;
  tip: number;
  total: number;
  payments: BillPayment[];
  paid: number;
  to_pay: number;
  after: BillAfterLine[];
  refunded: number;
  charged: number;
  net_paid: number;
  gst: {
    inter_state: boolean;
    groups: BillGstGroup[];
    total_tax: number;
    not_set: { value: number; lines: number } | null;
    /** A discount on the order: GST is shown on the prices before it. */
    before_discount: boolean;
  };
  changed_after_placing: boolean;
}

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

export const createBillApi = (client: Client) => ({
  /** The order's bill: its customer, the location's people, support and admins. */
  get: async (orderId: string): Promise<OrderBill> => {
    const { data, error } = await (client as unknown as { rpc: Rpc }).rpc("order_bill", { p_order_id: orderId });
    if (error) throw error;
    return data as OrderBill;
  },
});

export const describeBillError = (e: unknown): string => {
  const m = errorMessage(e);
  if (m.startsWith("FORBIDDEN")) return "You cannot see this bill.";
  if (m.startsWith("NOT_FOUND")) return "We could not find this order.";
  return "Could not load the bill. Check your internet connection and try again.";
};

// ---------------------------------------------------------------------------------------------
// Rows for the screens
// ---------------------------------------------------------------------------------------------
export interface BillRow {
  label: string;
  value: string;
  sub?: string;
  tone?: "muted" | "success" | "danger" | "strong";
  /** Ordered but not delivered. */
  struck?: boolean;
}

export interface BillView {
  header: string[];
  items: BillRow[];
  charges: BillRow[];
  total: BillRow;
  savings: string | null;
  payments: BillRow[];
  after: BillRow[];
  net: BillRow | null;
  gst: BillRow[];
  gstNote: string;
  seller: string[];
  notes: string[];
}

export const BILL_METHOD_LABEL: Record<PaymentMethod, string> = {
  upi: "UPI",
  card: "Card",
  netbanking: "Netbanking",
  wallet: "Wallet app",
  cod: "Cash on delivery",
  ration_wallet: "RationMart wallet",
};

const PROVIDER_LABEL: Record<string, string> = { cashfree: "Cashfree", razorpay: "Razorpay", wallet: "RationMart wallet", cod: "Paid at the door", manual: "Recorded by RationMart" };

/** Rupees with a minus or plus sign. */
const signed = (paise: number, sign: -1 | 1) => `${sign < 0 ? "-" : "+"}${formatInr(paise)}`;

const trimNumber = (n: number) => String(Math.round(n * 1000) / 1000);

/** "1 kg", "750 g", "1.5 L", "6 pieces", "1 bunch": a loose line's weight packed. */
export const packedText = (amount: number, unit: BillItem["packed_unit"]): string => {
  if (unit === "g") return amount >= 1000 ? `${trimNumber(amount / 1000)} kg` : `${amount} g`;
  if (unit === "ml") return amount >= 1000 ? `${trimNumber(amount / 1000)} L` : `${amount} ml`;
  if (unit === "bunch") return `${amount} ${amount === 1 ? "bunch" : "bunches"}`;
  return `${amount} ${amount === 1 ? "piece" : "pieces"}`;
};

/** "Toor Dal (1 kg)": the item's name with its size. */
export const itemName = (i: Pick<BillItem, "name" | "unit_label">): string =>
  i.unit_label && !i.name.toLowerCase().endsWith(i.unit_label.toLowerCase()) ? `${i.name} (${i.unit_label})` : i.name;

export const billItemRow = (i: BillItem): BillRow => {
  const each = i.unit_price !== null ? ` × ${formatInr(i.unit_price)}` : "";
  const packed = i.packed_amount && i.packed_unit ? ` · ${packedText(i.packed_amount, i.packed_unit)} packed` : "";
  const label = itemName(i);
  switch (i.state) {
    case "reduced":
      return { label, value: formatInr(i.amount), sub: `Ordered ${i.ordered}, only ${i.quantity} found · ${i.quantity}${each}${packed}`, tone: "danger" };
    case "removed":
      return { label, value: formatInr(0), sub: `Ordered ${i.ordered} · not available, not charged`, struck: true, tone: "muted" };
    case "replaced":
      return { label, value: formatInr(0), sub: `Ordered ${i.ordered} · not available, replaced with ${i.replaced_by}`, struck: true, tone: "muted" };
    case "substitute":
      return { label, value: formatInr(i.amount), sub: `${i.quantity}${each}${packed} · instead of ${i.replaces ?? "an item"}` };
    case "unitemised":
      return { label: i.name, value: formatInr(i.amount), sub: "As on the shop's bill photo" };
    default:
      return { label, value: formatInr(i.amount), sub: `${i.quantity}${each}${packed}` };
  }
};

const FEE_LABEL: Record<BillFee["kind"], string> = { delivery: "Delivery fee", handling: "Handling fee", other: "Other charges" };
// pricing build (0141): carry bags by choice and the small cart fee replace the ₹5 handling fee.
const FEE_PART_LABEL: Record<NonNullable<BillFee["part"]>, string> = { small_cart: "Small cart fee", bags: "Carry bags" };
/** The bill line's name: the part's (carry bags, small cart fee), else the kind's. */
export const billFeeLabel = (f: Pick<BillFee, "kind" | "part">): string => (f.part ? FEE_PART_LABEL[f.part] : FEE_LABEL[f.kind]);

/** "GST 5% on ₹228.57" ₹11.43, "CGST ₹5.71 + SGST ₹5.72" (or IGST). */
export const gstGroupRow = (g: BillGstGroup): BillRow =>
  g.rate === 0
    ? { label: `No GST (0%) on ${formatInr(g.taxable_value)}`, value: formatInr(0) }
    : {
        label: `GST ${trimNumber(g.rate)}% on ${formatInr(g.taxable_value)}`,
        value: formatInr(g.tax),
        sub: g.igst > 0 ? `IGST ${formatInr(g.igst)}` : `CGST ${formatInr(g.cgst)} + SGST ${formatInr(g.sgst)}`,
      };

/** "24 Nov 2026" in India time; nothing for a time that cannot be read. */
const billDay = (iso: string): string | null => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};

/** Where money back to the original payment lands: "UPI", "card", "bank account". */
export const refundMethodText = (method: PaymentMethod | null | undefined): string =>
  method === "upi" ? "UPI" : method === "card" ? "card" : method === "netbanking" ? "bank account" : method === "wallet" ? "wallet app" : "payment";

/**
 * A refund "back to how I paid" that was bigger than what the online payment still held (0093):
 * the rest went back to the wallet it came from (wallet money cannot go out to UPI). One line,
 * "₹200 back to your UPI · ₹100 back to your wallet (it came from your wallet)"; used only when
 * part of it went to the wallet.
 */
export const refundSplitText = (online: number, method: PaymentMethod | null | undefined, wallet: number): string =>
  [online > 0 ? `${formatInr(online)} back to your ${refundMethodText(method)}` : null,
   wallet > 0 ? `${formatInr(wallet)} back to your wallet (it came from your wallet)` : null].filter(Boolean).join(" · ");

/**
 * Where a refund to the original payment stands (UPI, card, netbanking): on its way until the
 * gateway confirms it, then done on the day it was confirmed (order_bill carries that time, 0083).
 */
const refundState = (a: BillAfterLine): string | null => {
  if (a.state === "failed") return "did not go through: our team will send it to you";
  if (a.to !== "original") return a.state === "on_the_way" ? "on its way" : null;
  // recall build (0195, point 216): "in minutes" only for a refund sent at the instant speed.
  if (a.state === "on_the_way") return a.speed === "instant" ? "on its way, should reach you in minutes" : "on its way, usually 5 to 7 working days";
  const day = billDay(a.at);
  return day ? `done on ${day}` : "done";
};

const afterRow = (a: BillAfterLine): BillRow => {
  const walletPart = a.to === "original" && a.wallet_part ? a.wallet_part : 0;
  if (walletPart > 0) {
    const state = refundState(a);
    const sub = [refundSplitText(a.amount - walletPart, a.method, walletPart), state ? `${refundMethodText(a.method)} part ${state}` : null].filter(Boolean).join(" · ");
    return { label: a.label, value: signed(a.amount, a.sign), sub, tone: !a.counts ? "muted" : a.sign < 0 ? "success" : "danger" };
  }
  const where =
    a.to === "original" ? `To your ${a.method ? BILL_METHOD_LABEL[a.method] : "payment"}`
    : a.to === "wallet" ? (a.sign < 0 ? "To your RationMart wallet" : "From your RationMart wallet")
    : a.to === "coupon" ? "Use it on a later order (not taken off net paid)"
    : a.to === "manual" && a.kind === "refund" ? "By bank or UPI transfer"
    : a.kind === "owed" ? "Still to pay: Account > Dues"
    : a.kind === "waived" ? "Not charged"
    : a.kind === "charge" && !a.counts ? "Already taken from the refund"
    : undefined;
  const sub = [where, refundState(a)].filter(Boolean).join(" · ") || undefined;
  return { label: a.label, value: signed(a.amount, a.sign), sub, tone: !a.counts ? "muted" : a.sign < 0 ? "success" : "danger" };
};

const paymentRow = (p: BillPayment, staff: boolean): BillRow => {
  const via = staff && PROVIDER_LABEL[p.provider] && p.provider !== "cod" && p.provider !== "wallet" ? PROVIDER_LABEL[p.provider] : undefined;
  if (p.provider === "cod" || p.method === "cod") {
    if (p.state === "paid") return { label: p.collected_via ? `Paid at the door by ${p.collected_via === "upi" ? "UPI" : "cash"}` : "Paid on delivery", value: formatInr(p.amount) };
    return { label: "To pay at the door (cash or UPI)", value: formatInr(p.amount), tone: "strong" };
  }
  if (p.state === "paid") return { label: `Paid by ${BILL_METHOD_LABEL[p.method] ?? p.method}`, value: formatInr(p.amount), sub: via };
  return { label: `Waiting for payment (${BILL_METHOD_LABEL[p.method] ?? p.method})`, value: formatInr(p.amount), sub: via, tone: "strong" };
};

/**
 * Every row of the bill, in order. staff: the Console (the gateway's name on each payment).
 */
export const billView = (b: OrderBill, opts: { staff?: boolean; company?: Pick<Company, "brand" | "trademark"> } = {}): BillView => {
  const header = [`Order #${b.order_number}`, `Placed ${b.placed_at_ist}`];
  if (b.delivered_at_ist) header.push(`Delivered ${b.delivered_at_ist}`);
  header.push(`From ${b.store.name}`);
  if (b.deliver_to) header.push(`To ${b.deliver_to}`);
  if (b.buyer) header.push(`Bill to ${b.buyer.business_name}${b.buyer.gstin ? ` · GSTIN ${b.buyer.gstin}` : ""}`);

  const charges: BillRow[] = [{ label: "Item total", value: formatInr(b.item_total) }];
  if (b.free_delivery && !b.fees.some((f) => f.kind === "delivery")) charges.push({ label: "Delivery fee", value: "Free", sub: b.coupon_code ? `Coupon ${b.coupon_code}` : undefined, tone: "success" });
  for (const f of b.fees) charges.push({ label: billFeeLabel(f), value: formatInr(f.amount) });
  if (b.discount > 0) charges.push({ label: b.coupon_code ? `Discount (coupon ${b.coupon_code})` : "Discount", value: `-${formatInr(b.discount)}`, tone: "success" });
  if (b.tip > 0) charges.push({ label: "Tip for your rider", value: formatInr(b.tip), sub: "Goes to the rider in full, no GST" });

  const after = b.after.map(afterRow);
  const gst = b.gst.groups.map(gstGroupRow);
  if (b.gst.not_set) gst.push({ label: `GST rate not set on ${formatInr(b.gst.not_set.value)}`, value: "–", sub: "The GST for these items is being set up", tone: "muted" });
  gst.push({ label: "Total GST", value: formatInr(b.gst.total_tax), tone: "strong" });

  const s = b.seller;
  // The brand with its trademark sign (RationMart™, ® once registered: Console > Company), under the seller.
  const mark = brandMark(opts.company ?? COMPANY);
  const seller = [s.kind === "shop" ? `Sold by ${s.legal_name ?? b.store.name}` : s.legal_name ?? COMPANY.legalName];
  if (s.kind !== "shop") seller.push(`Brand: ${mark}`);
  if (s.gstin) seller.push(`GSTIN ${s.gstin}`);
  if (s.fssai) seller.push(`FSSAI licence ${s.fssai}`);
  if (s.address) seller.push(s.address);
  if (s.kind === "shop") seller.push(`Sold through ${mark}`);

  const notes: string[] = [];
  if (b.changed_after_placing) notes.push("Changed after a help request: this bill shows the order as it stands now.");

  return {
    header,
    items: b.items.map(billItemRow),
    charges,
    total: { label: "Total", value: formatInr(b.total), tone: "strong" },
    savings: b.mrp_savings > 0 ? `You saved ${formatInr(b.mrp_savings)} on MRP` : null,
    payments: b.payments.map((p) => paymentRow(p, !!opts.staff)),
    after,
    net: after.length ? { label: "Net paid", value: formatInr(b.net_paid), tone: "strong" } : null,
    gst,
    gstNote: `Prices and fees include GST${b.gst.inter_state ? " (IGST: the buyer is in another state)" : ""}.${b.gst.before_discount ? " GST is shown on prices before the discount." : ""}`,
    seller,
    notes,
  };
};

/** The checks the server's numbers always pass: the parts add up to the total, and net paid follows. */
export const billAddsUp = (b: OrderBill): boolean => {
  const fees = b.fees.reduce((n, f) => n + f.amount, 0);
  const halves = b.gst.groups.every((g) => g.cgst + g.sgst + g.igst === g.tax && g.taxable_value + g.tax === g.value);
  return b.item_total + fees - b.discount + b.tip === b.total && b.paid + b.charged - b.refunded === b.net_paid && halves;
};
