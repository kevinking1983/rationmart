// The tax-invoice request without the server around it (tested in handler.test.ts): checks the body, reads the
// invoice as the asking person (public.tax_invoice decides who may), makes the PDF and answers it, or for the
// customer app a link to it that works for 5 minutes.
import { HttpError } from "../_shared/http.ts";
import { type Invoice, invoiceFileName, invoicePdf, invoicesPdf } from "./invoice.ts";
import { allInvoicesTitle, type Statement, type StatementFile, statementCsv, statementFileName, statementPdf } from "./statement.ts";

export interface Deps {
  /** public.tax_invoice as the asking person (throws its refusal). */
  invoice: (orderId: string) => Promise<unknown>;
  /** Keeps the file in the private bucket and answers a link to it that works for a few minutes. */
  link: (path: string, bytes: Uint8Array, fileName: string, contentType?: string) => Promise<string>;
}

export type Answer =
  | { kind: "pdf"; bytes: Uint8Array; fileName: string; invoiceNumber: string }
  | { kind: "link"; url: string; fileName: string; invoiceNumber: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The refusals of public.tax_invoice as HTTP answers. */
export const statusOf = (code: string): number =>
  code === "FORBIDDEN" ? 403 : code === "NOT_FOUND" ? 404 : code === "NOT_READY" || code === "NOT_B2B" || code === "SELLER_GSTIN_MISSING" || code === "NO_INVOICES" ? 409
    : code === "UNAUTHENTICATED" ? 401 : code === "NOT_BUSINESS" ? 404 : 400;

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

// ---------------------------------------------------------------------------------------------
// statement build (0193, point 154): a business's monthly statement. Body: { month: "2026-11", file: "statement" |
// "csv" | "invoices", user_id? (admins and support: the business), as?: "pdf" | "file" | "link" }. The database
// (public.business_statement and public.business_statement_invoices, as the asking person) decides who may.
// ---------------------------------------------------------------------------------------------
export interface StatementDeps {
  statement: (month: string, userId: string | null) => Promise<unknown>;
  invoices: (month: string, userId: string | null) => Promise<unknown>;
  link: Deps["link"];
}

export type StatementAnswer =
  | { kind: "file"; bytes: Uint8Array; fileName: string; contentType: string }
  | { kind: "link"; url: string; fileName: string };

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])(-01)?$/;
const FILES: StatementFile[] = ["statement", "csv", "invoices"];

/** Whether a request is for a statement (it names a month). */
export const isStatementRequest = (body: unknown): boolean => !!body && typeof body === "object" && "month" in (body as Record<string, unknown>);

export const handleStatement = async (body: unknown, deps: StatementDeps): Promise<StatementAnswer> => {
  const b = (body ?? {}) as Record<string, unknown>;
  const m = typeof b.month === "string" ? MONTH.exec(b.month) : null;
  const file = FILES.find((f) => f === b.file) ?? null;
  const userId = b.user_id === undefined || b.user_id === null ? null : typeof b.user_id === "string" && UUID.test(b.user_id) ? b.user_id : undefined;
  const as = b.as === undefined || b.as === "pdf" || b.as === "file" ? "file" : b.as === "link" ? "link" : null;
  if (!m || !file || userId === undefined || !as) throw new HttpError(400, "BAD_REQUEST");
  const month = `${m[1]}-${m[2]}-01`;
  const st = (await deps.statement(month, userId)) as Statement | null;
  if (!st?.month || !Array.isArray(st.invoices)) throw new HttpError(409, "NOT_READY");
  let bytes: Uint8Array;
  let contentType = "application/pdf";
  if (file === "statement") bytes = statementPdf(st);
  else if (file === "csv") {
    bytes = statementCsv(st);
    contentType = "text/csv; charset=utf-8";
  } else {
    const invs = (await deps.invoices(month, userId)) as Invoice[] | null;
    if (!Array.isArray(invs) || !invs.length) throw new HttpError(409, "NO_INVOICES");
    bytes = invoicesPdf(invs, allInvoicesTitle(st), st.made_on);
  }
  const fileName = statementFileName(st, file);
  if (as === "file") return { kind: "file", bytes, fileName, contentType };
  const path = `statements/${st.business.user_id}/${month.slice(0, 7)}-${file}.${file === "csv" ? "csv" : "pdf"}`;
  return { kind: "link", url: await deps.link(path, bytes, fileName, contentType), fileName };
};
