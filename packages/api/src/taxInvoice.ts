/**
 * The GST tax invoice of a B2B order (b2bbill build, 0155). The shop sells and issues it, made on
 * RationMart; its number is the shop's own series for the financial year (PREFIX/26-27/000001), given
 * when the order is delivered. "Download tax invoice" on the order page in the app, on the website and
 * in the Console: the Edge Function tax-invoice makes the PDF from public.tax_invoice, which decides who
 * may read it (the business, the shop's staff, support, admins).
 *
 * Nothing is kept on the phone: the app opens a link to the PDF that works for 5 minutes in the
 * phone's own viewer; the website and the Console hand the file to the browser to save.
 */
import type { Client } from "./client";
import { errorMessage } from "./errors";

export interface TaxInvoiceLine {
  n: number;
  kind: "item" | "fee" | "unitemised";
  name: string;
  unit_label: string | null;
  hsn: string | null;
  qty: number | null;
  rate: number | null;
  taxable: number;
  gst_rate: number | null;
  cgst: number;
  sgst: number;
  igst: number;
  amount: number;
}

/** public.tax_invoice: the invoice as issued (it does not change afterwards). Money in paise. */
export interface TaxInvoice {
  id: string;
  order_id: string;
  order_number: string;
  invoice_number: string;
  invoice_date: string;
  standing: boolean;
  standing_weekday: string | null;
  place_of_supply: { code: string | null; name: string | null };
  reverse_charge: boolean;
  inter_state: boolean;
  seller: { legal_name: string; trade_name: string | null; address: string | null; gstin: string; state_code: string | null; state_name: string | null };
  buyer: {
    legal_name: string | null; trade_name: string | null; gstin: string | null; line: string | null; city: string | null; pincode: string | null;
    state_code: string | null; state_name: string | null;
  };
  lines: TaxInvoiceLine[];
  totals: { taxable: number; cgst: number; sgst: number; igst: number; tax: number; items: number; fees: number; lines: number; discount: number; other: number; tip: number; total: number };
  tax_summary: { rate: number; taxable: number; tax: number }[];
  made_on: string;
}

/** A shop's details on its invoices (Console > Shop settings > Tax invoice). */
export interface ShopInvoiceDetails {
  store_id: string;
  name: string;
  legal_name: string | null;
  invoice_prefix: string | null;
  /** The prefix the next invoice gets (the shop's code while none is set). */
  prefix_now: string;
  /** "26-27": the financial year now (India time). */
  fy: string;
  issued_this_year: number;
  last_number: string | null;
}

export const TAX_INVOICE_WORDS = {
  button: "⤓ Download tax invoice",
  /** The button, off, until the order is delivered. */
  after: "Tax invoice after delivery",
  working: "Making the tax invoice…",
  title: "Tax invoice",
  /** Under the button. */
  note: "GST tax invoice from the shop, made on RationMart. The number is the shop's own.",
};

/**
 * Whether an order has a tax invoice: "ready" (delivered, also when refunded afterwards), "after" (a B2B order
 * not delivered yet), null (not a B2B order, or cancelled or refunded before delivery).
 */
export const taxInvoiceState = (o: { channel?: string | null; status?: string | null; delivered_at?: string | null }): "ready" | "after" | null => {
  if (o.channel !== "b2b") return null;
  if (o.status === "delivered" || (o.status === "refunded" && o.delivered_at)) return "ready";
  if (o.status === "cancelled" || o.status === "refunded") return null;
  return "after";
};

/** "SBW-26-27-000001": the invoice number as a file name part. */
export const invoiceFileName = (invoiceNumber: string): string => `Tax invoice ${invoiceNumber.replace(/[^A-Za-z0-9-]+/g, "-")}.pdf`;

/** The financial year's series as the shop's settings show it: "SBW/26-27/000001 onwards" or the last one given. */
export const invoiceSeriesLine = (d: Pick<ShopInvoiceDetails, "prefix_now" | "fy" | "issued_this_year" | "last_number">): string =>
  d.issued_this_year > 0 && d.last_number
    ? `${d.issued_this_year} given this year (20${d.fy.slice(0, 2)}-${d.fy.slice(3)}), the last ${d.last_number}. The next one follows it.`
    : `The first one this year: ${d.prefix_now}/${d.fy}/000001.`;

/** What is wrong with a prefix as typed (2 to 6 capital letters or digits), or null. Empty: the shop's code. */
export const invoicePrefixProblem = (text: string): string | null => {
  const t = text.trim().toUpperCase();
  if (!t) return null;
  return /^[A-Z0-9]{2,6}$/.test(t) ? null : "2 to 6 letters or digits, like SBW.";
};

/** What is wrong with a legal name as typed, or null. Empty: the shop's name. */
export const legalNameProblem = (text: string): string | null => {
  const t = text.trim();
  if (!t) return null;
  return t.length < 2 || t.length > 160 ? "2 to 160 characters, as on the GST registration." : null;
};

export const describeTaxInvoiceError = (e: unknown): string => {
  const m = errorMessage(e);
  if (m.startsWith("NOT_READY")) return "The tax invoice is made when the order is delivered.";
  if (m.startsWith("NOT_B2B")) return "Tax invoices are for Business orders.";
  if (m.startsWith("SELLER_GSTIN_MISSING")) return "The shop has no GSTIN yet, so it cannot give a tax invoice. Ask the shop.";
  if (m.startsWith("FORBIDDEN")) return "Only the business, the shop and RationMart's team can see this invoice.";
  if (m.startsWith("NOT_FOUND")) return "That order is not there.";
  if (m.startsWith("BAD_LEGAL_NAME")) return "The legal name: 2 to 160 characters, as on the GST registration.";
  if (m.startsWith("BAD_PREFIX")) return "The prefix: 2 to 6 letters or digits, like SBW.";
  return "Could not make the tax invoice. Check your internet connection and try again.";
};

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};
// The function's refusals in the database's shape ("NOT_READY", "FORBIDDEN").
const refusal = async (error: unknown): Promise<Error> => {
  const ctx = (error as { context?: Response }).context;
  const reply = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
  return new Error(reply?.error ?? errorMessage(error));
};

export const createTaxInvoiceApi = (client: Client) => {
  const rpc = (client as unknown as { rpc: Rpc }).rpc.bind(client);
  return {
    /** The invoice's figures (issued now if the delivery did not). */
    get: (orderId: string): Promise<TaxInvoice> => ok<TaxInvoice>(rpc("tax_invoice", { p_order_id: orderId })),
    /** The PDF as a file (the website and the Console hand it to the browser to save). */
    pdf: async (orderId: string): Promise<Blob> => {
      const { data, error } = await client.functions.invoke<Blob>("tax-invoice", { body: { order_id: orderId, as: "pdf" } });
      if (error) throw await refusal(error);
      return data as Blob;
    },
    /** A link to the PDF that works for 5 minutes (the app opens it in the phone's viewer; nothing is kept). */
    link: async (orderId: string): Promise<{ url: string; file_name: string; invoice_number: string }> => {
      const { data, error } = await client.functions.invoke<{ url: string; file_name: string; invoice_number: string }>("tax-invoice", { body: { order_id: orderId, as: "link" } });
      if (error) throw await refusal(error);
      return data as { url: string; file_name: string; invoice_number: string };
    },
    /** A shop's invoice details (its staff, admins). */
    shopDetails: (storeId: string): Promise<ShopInvoiceDetails> => ok<ShopInvoiceDetails>(rpc("shop_invoice_details", { p_store_id: storeId })),
    /** Sets them (the shop's staff, admins); empty: the shop's name, its code. This year's series keeps its prefix. */
    setShopDetails: (storeId: string, legalName: string, prefix: string): Promise<ShopInvoiceDetails> =>
      ok<ShopInvoiceDetails>(rpc("set_shop_invoice_details", { p_store_id: storeId, p_legal_name: legalName.trim() || null, p_invoice_prefix: prefix.trim().toUpperCase() || null })),
  };
};
