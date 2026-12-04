// The tax-invoice request without the server around it (tested in handler.test.ts): checks the body, reads the
// invoice as the asking person (public.tax_invoice decides who may), makes the PDF and answers it, or for the
// customer app a link to it that works for 5 minutes.
import { HttpError } from "../_shared/http.ts";
import { type Invoice, invoiceFileName, invoicePdf } from "./invoice.ts";

export interface Deps {
  /** public.tax_invoice as the asking person (throws its refusal). */
  invoice: (orderId: string) => Promise<unknown>;
  /** Keeps the PDF in the private bucket and answers a link to it that works for a few minutes. */
  link: (path: string, bytes: Uint8Array, fileName: string) => Promise<string>;
}

export type Answer =
  | { kind: "pdf"; bytes: Uint8Array; fileName: string; invoiceNumber: string }
  | { kind: "link"; url: string; fileName: string; invoiceNumber: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The refusals of public.tax_invoice as HTTP answers. */
export const statusOf = (code: string): number =>
  code === "FORBIDDEN" ? 403 : code === "NOT_FOUND" ? 404 : code === "NOT_READY" || code === "NOT_B2B" || code === "SELLER_GSTIN_MISSING" ? 409 : 400;

export const handleTaxInvoice = async (body: unknown, deps: Deps): Promise<Answer> => {
  const b = (body ?? {}) as Record<string, unknown>;
  const orderId = typeof b.order_id === "string" && UUID.test(b.order_id) ? b.order_id : null;
  const as = b.as === undefined || b.as === "pdf" ? "pdf" : b.as === "link" ? "link" : null;
  if (!orderId || !as) throw new HttpError(400, "BAD_REQUEST");
  const inv = (await deps.invoice(orderId)) as Invoice | null;
  if (!inv?.invoice_number || !Array.isArray(inv.lines)) throw new HttpError(409, "NOT_READY");
  const bytes = invoicePdf(inv);
  const fileName = invoiceFileName(inv);
  if (as === "pdf") return { kind: "pdf", bytes, fileName, invoiceNumber: inv.invoice_number };
  const url = await deps.link(`${inv.id}.pdf`, bytes, fileName);
  return { kind: "link", url, fileName, invoiceNumber: inv.invoice_number };
};
