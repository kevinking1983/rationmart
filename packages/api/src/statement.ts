/**
 * statement build (0193, review point 154): a monthly statement for each business. Built on the GST tax invoice
 * (0155): public.business_statement lists every invoice of a month (number, date, seller and GSTIN, taxable value,
 * CGST, SGST or IGST, total, how paid) with the totals; the Edge Function tax-invoice makes the three files from it:
 * the statement PDF, the same list as a CSV file that opens in Excel, and all the month's invoices in one PDF.
 * Account > Statements in the app and on the website (the business), and the business's page in the Console (admins
 * and support). The app opens a link that works for 5 minutes (nothing is kept on the phone); the website and the
 * Console hand the file to the browser to save. A summary only: the invoices stay the tax documents.
 */
import type { Client } from "./client";
import { errorMessage } from "./errors";

export interface StatementPayment {
  provider: string;
  method: string | null;
  collected_via: string | null;
  amount: number;
}

export interface StatementInvoiceRow {
  id: string;
  order_id: string;
  order_number: string;
  invoice_number: string;
  invoice_date: string;
  seller: { legal_name: string | null; trade_name: string | null; gstin: string | null };
  buyer_gstin: string | null;
  place_of_supply: string | null;
  place_of_supply_name: string | null;
  inter_state: boolean;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  total: number;
  paid: StatementPayment[];
}

export interface StatementSellerTotals {
  legal_name: string | null;
  trade_name: string | null;
  gstin: string | null;
  invoices: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  total: number;
}

export interface StatementBusiness {
  user_id: string;
  name: string | null;
  legal_name: string | null;
  gstin: string | null;
}

/** public.business_statement: one month. Money in paise. */
export interface BusinessStatement {
  business: StatementBusiness;
  /** The month's first day: "2026-11-01". */
  month: string;
  month_label: string;
  from: string;
  to: string;
  complete: boolean;
  made_at: string;
  made_on: string;
  invoices: StatementInvoiceRow[];
  totals: { invoices: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number; total: number; same_state: number; other_state: number };
  by_seller: StatementSellerTotals[];
  /** Delivered that month without a tax invoice (the shop has no GSTIN yet). */
  missing: { order_id: string; order_number: string; delivered_on: string }[];
}

/** public.business_statement_months: the month picker. */
export interface StatementMonths {
  business: StatementBusiness | null;
  /** This month (India time): always offered, for the month so far. */
  this_month: string;
  /** Months with invoices, newest first. */
  months: { month: string; invoices: number; total: number }[];
}

/** The three files. */
export type StatementFile = "statement" | "csv" | "invoices";
export const STATEMENT_FILES: StatementFile[] = ["statement", "csv", "invoices"];

/** The picker's months: this month first, then every month with invoices (each once), newest first. */
export const statementMonthChoices = (m: StatementMonths | undefined): { month: string; invoices: number; total: number }[] => {
  if (!m) return [];
  const out = [...(m.months ?? [])];
  if (!out.some((x) => x.month === m.this_month)) out.push({ month: m.this_month, invoices: 0, total: 0 });
  return out.sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0));
};

/** The month to open first: last month when it has invoices (the statement the 1st's message is about), else the newest with any, else this month. */
export const defaultStatementMonth = (m: StatementMonths | undefined): string | null => {
  if (!m) return null;
  const [y, mo] = m.this_month.split("-").map(Number);
  const last = `${mo === 1 ? y - 1 : y}-${String(mo === 1 ? 12 : mo - 1).padStart(2, "0")}-01`;
  if (m.months.some((x) => x.month === last && x.invoices > 0)) return last;
  return m.months[0]?.month ?? m.this_month;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "November 2026" for "2026-11-01". */
export const statementMonthLabel = (month: string): string => {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${y}`;
};

/** The file's name as the Edge Function gives it: "Statement 2026-11 Annapurna-Tiffins.pdf". */
export const statementFileName = (month: string, businessName: string | null | undefined, file: StatementFile): string => {
  const who = (businessName ?? "").normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "business";
  const key = month.slice(0, 7);
  if (file === "invoices") return `Tax invoices ${key} ${who}.pdf`;
  return `Statement ${key} ${who}.${file === "csv" ? "csv" : "pdf"}`;
};

/** How an invoice was paid, in words (as the statement PDF writes it); "Not paid yet". */
export const statementPaidWords = (paid: StatementPayment[], brand = "RationMart"): string => {
  if (!paid.length) return "Not paid yet";
  const one = (p: StatementPayment) => {
    if (p.provider === "cod") return `${p.collected_via === "upi" ? "UPI" : p.collected_via === "cash" ? "cash" : "cash or UPI"} at delivery`;
    if (p.provider === "wallet" || p.method === "ration_wallet") return `${brand} wallet`;
    const m = p.method === "upi" ? "UPI" : p.method === "card" ? "card" : p.method === "netbanking" ? "netbanking" : null;
    return m ? `online (${m})` : "online";
  };
  return [...new Set(paid.map(one))].join(", ");
};

/** The refusal behind an error, for the screens' words. */
export type StatementProblem = "forbidden" | "not_business" | "no_invoices" | "bad_month" | "other";
export const statementProblem = (e: unknown): StatementProblem => {
  const m = errorMessage(e);
  if (m.startsWith("FORBIDDEN") || m.startsWith("UNAUTHENTICATED")) return "forbidden";
  if (m.startsWith("NOT_BUSINESS")) return "not_business";
  if (m.startsWith("NO_INVOICES")) return "no_invoices";
  if (m.startsWith("BAD_MONTH")) return "bad_month";
  return "other";
};

/** The Console's words for a problem. */
export const describeStatementError = (e: unknown): string => {
  switch (statementProblem(e)) {
    case "forbidden": return "Only the business itself, admins and support can see its statements.";
    case "not_business": return "This person has no business details and no Business orders.";
    case "no_invoices": return "No tax invoices in this month.";
    case "bad_month": return "Choose this month or an earlier one.";
    default: {
      const m = errorMessage(e);
      if (/business_statement|PGRST202|Could not find the function/i.test(m)) return "This database does not have statements yet (migration 0193).";
      return "Could not make the statement. Check the internet connection and try again.";
    }
  }
};

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};
// The function's refusals in the database's shape ("FORBIDDEN", "NO_INVOICES").
const refusal = async (error: unknown): Promise<Error> => {
  const ctx = (error as { context?: Response }).context;
  const reply = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
  return new Error(reply?.error ?? errorMessage(error));
};

export const createStatementApi = (client: Client) => {
  const rpc = (client as unknown as { rpc: Rpc }).rpc.bind(client);
  const body = (month: string, file: StatementFile, userId: string | null | undefined, as: "file" | "link") =>
    ({ month: month.slice(0, 7), file, as, ...(userId ? { user_id: userId } : {}) });
  return {
    /** The months with invoices (userId: admins and support, a business's page; empty: the caller's own). */
    months: (userId?: string | null): Promise<StatementMonths> => ok<StatementMonths>(rpc("business_statement_months", { p_user_id: userId ?? null })),
    /** One month's statement (any day of the month). */
    get: (month: string, userId?: string | null): Promise<BusinessStatement> =>
      ok<BusinessStatement>(rpc("business_statement", { p_month: month, p_user_id: userId ?? null })),
    /** A file for the browser to save (the website and the Console). */
    file: async (month: string, file: StatementFile, userId?: string | null): Promise<Blob> => {
      const { data, error } = await client.functions.invoke<Blob | string>("tax-invoice", { body: body(month, file, userId, "file") });
      if (error) throw await refusal(error);
      // The client reads a text/csv answer as text (and drops its byte order mark): put the mark back, so Excel
      // reads the names in UTF-8.
      if (typeof data === "string") return new Blob([data.startsWith("\ufeff") ? data : `\ufeff${data}`], { type: "text/csv;charset=utf-8" });
      return data as Blob;
    },
    /** A link to the file that works for 5 minutes (the app opens it in the phone's browser; nothing is kept). */
    link: async (month: string, file: StatementFile, userId?: string | null): Promise<{ url: string; file_name: string }> => {
      const { data, error } = await client.functions.invoke<{ url: string; file_name: string }>("tax-invoice", { body: body(month, file, userId, "link") });
      if (error) throw await refusal(error);
      return data as { url: string; file_name: string };
    },
  };
};
