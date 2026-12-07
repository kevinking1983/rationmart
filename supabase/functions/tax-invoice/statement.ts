/**
 * A business's monthly statement (statement build, 0193, point 154), from public.business_statement: one PDF listing
 * every tax invoice of the month (number, date, seller and GSTIN, taxable value, CGST, SGST or IGST, total, how paid)
 * with the totals and the totals per seller, and the same list as a CSV file that opens in Excel. A summary only: the
 * invoices stay the tax documents (all of them in one PDF: invoicesPdf in invoice.ts). Drawn with the same small PDF
 * writer as the invoice (pdf.ts); no packages. Money comes in paise.
 */
import { formatAmount, formatDay, type Invoice, paidHow } from "./invoice.ts";
import { A4, PdfDoc, type PdfPage, wrapText } from "./pdf.ts";

export interface StatementPayment {
  provider: string;
  method: string | null;
  collected_via: string | null;
  amount: number;
}

export interface StatementInvoice {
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

export interface StatementSeller {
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

export interface Statement {
  business: { user_id: string; name: string | null; legal_name: string | null; gstin: string | null };
  /** The month's first day, 2026-11-01. */
  month: string;
  /** "November 2026". */
  month_label: string;
  from: string;
  to: string;
  /** The month is over. */
  complete: boolean;
  made_at: string;
  made_on: string;
  invoices: StatementInvoice[];
  totals: { invoices: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number; total: number; same_state: number; other_state: number };
  by_seller: StatementSeller[];
  /** Delivered in the month without a tax invoice (the shop has no GSTIN yet). */
  missing: { order_id: string; order_number: string; delivered_on: string }[];
}

/** The three files: the statement PDF, the list for Excel, all the month's invoices in one PDF. */
export type StatementFile = "statement" | "csv" | "invoices";

/** How an invoice was paid, in words; "Not paid yet" when nothing is paid. */
export const statementPaid = (paid: StatementPayment[], brand = "RationMart"): string =>
  paid.length ? [...new Set(paid.map((p) => paidHow({ ...p, at_ist: null }, brand)))].join(", ") : "Not paid yet";

/** "2026-11" for the month. */
export const monthKey = (month: string): string => month.slice(0, 7);

const namePart = (s: string | null | undefined): string =>
  (s ?? "").normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "business";

/** "Statement 2026-11 Annapurna-Tiffins.pdf", "Statement 2026-11 Annapurna-Tiffins.csv", "Tax invoices 2026-11 Annapurna-Tiffins.pdf". */
export const statementFileName = (s: Pick<Statement, "month" | "business">, file: StatementFile): string => {
  const who = namePart(s.business.name ?? s.business.legal_name);
  if (file === "invoices") return `Tax invoices ${monthKey(s.month)} ${who}.pdf`;
  return `Statement ${monthKey(s.month)} ${who}.${file === "csv" ? "csv" : "pdf"}`;
};

// ---------------------------------------------------------------------------------------------
// The CSV file (opens in Excel)
// ---------------------------------------------------------------------------------------------
/** Rupees with two decimals and no grouping, so Excel reads a number: 1234.50. */
export const csvAmount = (paise: number): string => {
  const neg = paise < 0;
  const p = Math.round(Math.abs(paise));
  return `${neg ? "-" : ""}${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;
};

/**
 * One cell: quoted when it holds a comma, a quote or a line break; a text starting with = + - @ gets a ' in front so
 * a spreadsheet never runs it as a formula (a business or shop name is typed by people).
 */
export const csvCell = (v: string | number | null | undefined): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_HEAD = [
  "Invoice number", "Invoice date", "Order", "Seller", "Seller GSTIN", "Buyer GSTIN", "Place of supply", "Supply",
  "Taxable value (Rs.)", "CGST (Rs.)", "SGST (Rs.)", "IGST (Rs.)", "Total tax (Rs.)", "Invoice total (Rs.)", "How paid",
];

/** The statement as a CSV file: a header, one row per invoice, a total row. UTF-8 with a BOM and CRLF, as Excel likes. */
export const statementCsv = (s: Statement): Uint8Array => {
  const rows: (string | number | null)[][] = [CSV_HEAD];
  for (const i of s.invoices) {
    rows.push([
      i.invoice_number, i.invoice_date, `#${i.order_number}`, i.seller.legal_name ?? i.seller.trade_name, i.seller.gstin, i.buyer_gstin,
      i.place_of_supply ? `${i.place_of_supply_name ?? ""} (${i.place_of_supply})`.trim() : null, i.inter_state ? "Between states (IGST)" : "Within the state (CGST and SGST)",
      csvAmount(i.taxable), csvAmount(i.cgst), csvAmount(i.sgst), csvAmount(i.igst), csvAmount(i.tax), csvAmount(i.total), statementPaid(i.paid, s.made_on),
    ]);
  }
  const t = s.totals;
  rows.push([`Total: ${t.invoices} ${t.invoices === 1 ? "invoice" : "invoices"}`, null, null, null, null, null, null, null,
    csvAmount(t.taxable), csvAmount(t.cgst), csvAmount(t.sgst), csvAmount(t.igst), csvAmount(t.tax), csvAmount(t.total), null]);
  const text = "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new TextEncoder().encode(text);
};

// ---------------------------------------------------------------------------------------------
// The statement PDF
// ---------------------------------------------------------------------------------------------
const M = 36;
const SIZE = 7;

interface Col {
  key: string;
  title: string;
  width: number;
  align: "left" | "right";
  /** One or more lines (the first bold for the invoice number). */
  lines: (i: StatementInvoice, s: Statement) => string[];
}

/** The table's columns: CGST, SGST and IGST side by side (a month can hold both kinds). */
export const statementColumns = (width: number): Col[] => {
  const money = (k: "taxable" | "cgst" | "sgst" | "igst" | "total") => (i: StatementInvoice) => [formatAmount(i[k])];
  const fixed: Col[] = [
    { key: "n", title: "#", width: 16, align: "left", lines: () => [] },
    { key: "invoice", title: "Invoice number and date", width: 92, align: "left", lines: (i) => [i.invoice_number, `${formatDay(i.invoice_date)} - #${i.order_number}`] },
    { key: "seller", title: "Seller and GSTIN", width: 0, align: "left", lines: (i) => [i.seller.legal_name ?? i.seller.trade_name ?? "", `GSTIN ${i.seller.gstin ?? "-"}`] },
    { key: "taxable", title: "Taxable value (Rs.)", width: 58, align: "right", lines: money("taxable") },
    { key: "cgst", title: "CGST (Rs.)", width: 46, align: "right", lines: money("cgst") },
    { key: "sgst", title: "SGST (Rs.)", width: 46, align: "right", lines: money("sgst") },
    { key: "igst", title: "IGST (Rs.)", width: 46, align: "right", lines: money("igst") },
    { key: "total", title: "Total (Rs.)", width: 58, align: "right", lines: money("total") },
    { key: "paid", title: "How paid", width: 66, align: "left", lines: (i, s) => [statementPaid(i.paid, s.made_on)] },
  ];
  const used = fixed.reduce((a, c) => a + c.width, 0);
  return fixed.map((c) => (c.key === "seller" ? { ...c, width: width - used } : c));
};

/** "6 Dec 2026", India time, for a timestamp. */
const istDay = (at: string): string => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return formatDay(d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
};

/** The statement's PDF file. */
export const statementPdf = (s: Statement): Uint8Array => {
  const doc = new PdfDoc(`Statement ${s.month_label} - ${s.business.legal_name ?? s.business.name ?? ""}`, s.made_on);
  const W = A4.width;
  const inner = W - 2 * M;
  const cols = statementColumns(inner);
  const bottom = A4.height - M - 30;
  let page: PdfPage;
  let y = 0;

  const tableHead = () => {
    page.box(M, y, inner, 22);
    let x = M;
    for (const c of cols) {
      wrapText(c.title, "bold", 6.5, c.width - 4).forEach((t, k) =>
        page.text(c.align === "right" ? x + c.width - 2 : x + 2, y + 9 + k * 8, t, { font: "bold", size: 6.5, align: c.align })
      );
      x += c.width;
    }
    y += 26;
  };
  const newPage = (first: boolean) => {
    page = doc.addPage();
    y = M;
    if (first) return;
    page.text(M, y + 10, "STATEMENT OF TAX INVOICES", { font: "bold", size: 11 });
    page.text(W - M, y + 10, `${s.month_label} (continued)`, { size: 8, align: "right" });
    y += 22;
    tableHead();
  };

  // ---- Heading
  newPage(true);
  page!.text(M, y + 16, "STATEMENT OF TAX INVOICES", { font: "bold", size: 16 });
  page!.text(W - M, y + 16, s.month_label, { font: "bold", size: 12, align: "right" });
  y += 32;
  const b = s.business;
  const t = s.totals;
  const facts: [string, string][] = [
    ["Business", b.legal_name ?? b.name ?? ""],
    ...(b.name && b.name !== b.legal_name ? [["Trade name", b.name] as [string, string]] : []),
    ["GSTIN", b.gstin ?? "Not registered"],
    ["Period", `${formatDay(s.from)} to ${formatDay(s.to)}${s.complete ? "" : ` (the month so far, ${istDay(s.made_at)})`}`],
    ["Invoices", `${t.invoices}${t.invoices ? ` (${t.same_state} within the state, ${t.other_state} between states)` : ""}`],
    ["Made on", istDay(s.made_at)],
  ];
  for (const [k, v] of facts) {
    page!.text(M, y, k, { size: 8, gray: 0.35 });
    page!.text(M + 80, y, v, { font: k === "Business" ? "bold" : "regular", size: 8.5 });
    y += 12;
  }
  for (const line of wrapText(`A summary of the month's GST tax invoices, made on ${s.made_on}. Each invoice is the tax document: download them all in one file beside this statement.`, "regular", 7.5, inner)) {
    page!.text(M, y + 2, line, { size: 7.5, gray: 0.35 });
    y += 10;
  }
  y += 8;

  // ---- The invoices
  if (!s.invoices.length) {
    page!.text(M, y + 4, "No tax invoices this month.", { size: 9 });
    y += 20;
  } else {
    tableHead();
    s.invoices.forEach((inv, n) => {
      const cells = cols.map((c) => (c.key === "n" ? [String(n + 1)] : c.lines(inv, s).flatMap((l) => wrapText(l, "regular", SIZE, c.width - 4))));
      const h = Math.max(...cells.map((l) => l.length), 1) * 9 + 3;
      if (y + h > bottom) newPage(false);
      let x = M;
      cols.forEach((c, k) => {
        cells[k].forEach((line, j) =>
          page!.text(c.align === "right" ? x + c.width - 2 : x + 2, y + j * 9, line, { size: SIZE, font: c.key === "invoice" && j === 0 ? "bold" : "regular", align: c.align, gray: j > 0 ? 0.3 : 0 })
        );
        x += c.width;
      });
      y += h;
      page!.line(M, y - 7, W - M, y - 7, 0.3, 0.8);
    });
    if (y + 14 > bottom) newPage(false);
    let x = M;
    const totals: Record<string, string> = {
      invoice: "Total", taxable: formatAmount(t.taxable), cgst: formatAmount(t.cgst), sgst: formatAmount(t.sgst), igst: formatAmount(t.igst), total: formatAmount(t.total),
    };
    for (const c of cols) {
      const v = totals[c.key];
      if (v) page!.text(c.align === "right" ? x + c.width - 2 : x + 2, y + 2, v, { font: "bold", size: SIZE + 0.5, align: c.align });
      x += c.width;
    }
    y += 22;
  }

  // ---- Per seller (GST credit is claimed per supplier), when there is more than one.
  if (s.by_seller.length > 1) {
    if (y + 30 + s.by_seller.length * 11 > bottom) newPage(false);
    page!.text(M, y, "By seller", { font: "bold", size: 9 });
    y += 13;
    for (const sel of s.by_seller) {
      const label = `${sel.legal_name ?? sel.trade_name ?? ""} (GSTIN ${sel.gstin ?? "-"}): ${sel.invoices} ${sel.invoices === 1 ? "invoice" : "invoices"}`;
      const money = `taxable Rs. ${formatAmount(sel.taxable)}, tax Rs. ${formatAmount(sel.tax)}, total Rs. ${formatAmount(sel.total)}`;
      for (const line of wrapText(`${label}; ${money}`, "regular", 8, inner)) {
        if (y + 11 > bottom) newPage(false);
        page!.text(M, y, line, { size: 8 });
        y += 11;
      }
    }
    y += 8;
  }

  // ---- Delivered without an invoice
  if (s.missing.length) {
    const text = `Delivered this month without a tax invoice (the shop has no GSTIN yet, so it cannot give one): ${s.missing.map((m) => `#${m.order_number} (${formatDay(m.delivered_on)})`).join(", ")}.`;
    for (const line of wrapText(text, "regular", 8, inner)) {
      if (y + 11 > bottom) newPage(false);
      page!.text(M, y, line, { size: 8, gray: 0.25 });
      y += 11;
    }
  }

  // ---- Footers
  doc.pages.forEach((p, i) => {
    p.line(M, A4.height - M - 14, W - M, A4.height - M - 14, 0.3, 0.7);
    p.text(M, A4.height - M, `Made on ${s.made_on} - statement for ${s.month_label} - page ${i + 1} of ${doc.pages.length}`, { size: 7, gray: 0.35 });
  });
  return doc.bytes();
};

/** All the month's invoices in one file (the same layout as each invoice's own file). */
export const allInvoicesTitle = (s: Pick<Statement, "month_label" | "business">): string =>
  `Tax invoices ${s.month_label} - ${s.business.legal_name ?? s.business.name ?? ""}`;

export type { Invoice };
