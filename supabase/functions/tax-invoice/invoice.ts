/**
 * The GST tax invoice as a PDF (b2bbill build, 0155; board B2B-Invoice): drawn from public.tax_invoice, the invoice
 * as it was issued. In the seller's (the shop's) name, "Made on RationMart"; CGST and SGST columns in the same
 * state, one IGST column between states; the totals in words; the tax summary per rate. Money comes in paise.
 */
import { A4, PdfDoc, type PdfPage, wrapText } from "./pdf.ts";

export interface InvoiceLine {
  n: number;
  kind: "item" | "fee" | "unitemised";
  name: string;
  unit_label: string | null;
  hsn: string | null;
  qty: number | null;
  /** Paise a unit before tax (may carry fractions of a paisa). */
  rate: number | null;
  taxable: number;
  gst_rate: number | null;
  cgst: number;
  sgst: number;
  igst: number;
  amount: number;
}

export interface Invoice {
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
  seller: { legal_name: string; trade_name: string | null; address: string | null; gstin: string; state_code: string | null; state_name: string | null; fssai?: string | null };
  buyer: {
    legal_name: string | null; trade_name: string | null; gstin: string | null; line: string | null; city: string | null; pincode: string | null;
    state_code: string | null; state_name: string | null;
  };
  deliver_to: { name: string | null; line: string | null; city: string | null; pincode: string | null; delivered_at_ist: string | null };
  lines: InvoiceLine[];
  totals: { taxable: number; cgst: number; sgst: number; igst: number; tax: number; items: number; fees: number; lines: number; discount: number; other: number; tip: number; total: number };
  tax_summary: { rate: number; taxable: number; tax: number }[];
  payments: { provider: string; method: string | null; collected_via: string | null; amount: number; at_ist: string | null }[];
  made_on: string;
}

// ---------------------------------------------------------------------------------------------
// Words and figures
// ---------------------------------------------------------------------------------------------
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen",
  "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

const belowHundred = (n: number): string => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));

/** A whole number in words, the Indian way (crore, lakh, thousand): 6190 is "six thousand one hundred and ninety". */
export const numberInWords = (value: number): string => {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return "zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  n %= 10_000_000;
  if (crore) parts.push(`${numberInWords(crore)} crore`);
  const lakh = Math.floor(n / 100_000);
  n %= 100_000;
  if (lakh) parts.push(`${belowHundred(lakh)} lakh`);
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (thousand) parts.push(`${belowHundred(thousand)} thousand`);
  const hundred = Math.floor(n / 100);
  n %= 100;
  if (hundred) parts.push(`${ONES[hundred]} hundred`);
  if (n) parts.push(parts.length ? `and ${belowHundred(n)}` : belowHundred(n));
  return parts.join(" ");
};

/** "Rupees six thousand one hundred and ninety only"; paise as "and fifty paise". */
export const amountInWords = (paise: number): string => {
  const p = Math.round(Math.abs(paise));
  const rupees = Math.floor(p / 100);
  const rest = p % 100;
  return `Rupees ${numberInWords(rupees)}${rest ? ` and ${numberInWords(rest)} paise` : ""} only`;
};

/** "6,190.00", "1,00,000.00" (Indian grouping, two decimals; paise in). */
export const formatAmount = (paise: number): string => {
  const neg = paise < 0;
  const p = Math.round(Math.abs(paise));
  const whole = String(Math.floor(p / 100));
  const dec = String(p % 100).padStart(2, "0");
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${rest ? `${rest},` : ""}${last3}.${dec}`;
};

/** "3 Dec 2026" for 2026-12-03. */
export const formatDay = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][(m ?? 1) - 1];
  return `${d} ${month} ${y}`;
};

const pct = (r: number) => `${Number(r)} %`;
const stateLine = (name: string | null, code: string | null) => (name ? `${name}${code ? ` (${code})` : ""}` : code ? `(${code})` : "");

/** How a payment was made, in words: "UPI at delivery", "cash at delivery", "online (card)", "RationMart wallet". */
export const paidHow = (p: Invoice["payments"][number], brand = "RationMart"): string => {
  if (p.provider === "cod") return `${p.collected_via === "upi" ? "UPI" : p.collected_via === "cash" ? "cash" : "cash or UPI"} at delivery`;
  if (p.provider === "wallet" || p.method === "ration_wallet") return `${brand} wallet`;
  const m = p.method === "upi" ? "UPI" : p.method === "card" ? "card" : p.method === "netbanking" ? "netbanking" : null;
  return m ? `online (${m})` : "online";
};

// ---------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------
const M = 36;
const SIZE = 7.5;
const ROW = 11;

interface Col {
  key: string;
  title: string;
  width: number;
  align: "left" | "right";
  value: (l: InvoiceLine) => string;
}

/** The table's columns: one IGST column between states, CGST and SGST in the same state. */
export const invoiceColumns = (inv: Pick<Invoice, "inter_state">, width: number): Col[] => {
  const rate = (l: InvoiceLine) => (l.rate === null ? "" : formatAmount(l.rate));
  const fixed: Col[] = [
    { key: "n", title: "#", width: 16, align: "left", value: (l) => String(l.n) },
    { key: "item", title: "Item", width: 0, align: "left", value: (l) => `${l.name}${l.unit_label ? ` - ${l.unit_label}` : ""}` },
    { key: "hsn", title: "HSN", width: 34, align: "left", value: (l) => l.hsn ?? (l.kind === "item" ? "-" : "") },
    { key: "qty", title: "Qty", width: 26, align: "right", value: (l) => (l.qty === null ? "" : String(l.qty)) },
    { key: "rate", title: "Rate (Rs.)", width: 52, align: "right", value: rate },
    { key: "taxable", title: "Taxable value (Rs.)", width: 62, align: "right", value: (l) => formatAmount(l.taxable) },
    { key: "gst", title: "GST", width: 30, align: "right", value: (l) => (l.gst_rate === null ? "-" : pct(l.gst_rate)) },
    ...(inv.inter_state
      ? [{ key: "igst", title: "IGST (Rs.)", width: 58, align: "right" as const, value: (l: InvoiceLine) => formatAmount(l.igst) }]
      : [
        { key: "cgst", title: "CGST (Rs.)", width: 48, align: "right" as const, value: (l: InvoiceLine) => formatAmount(l.cgst) },
        { key: "sgst", title: "SGST (Rs.)", width: 48, align: "right" as const, value: (l: InvoiceLine) => formatAmount(l.sgst) },
      ]),
    { key: "amount", title: "Amount (Rs.)", width: 58, align: "right", value: (l) => formatAmount(l.amount) },
  ];
  const used = fixed.reduce((s, c) => s + c.width, 0);
  return fixed.map((c) => (c.key === "item" ? { ...c, width: width - used } : c));
};

/** The invoice's PDF file. */
export const invoicePdf = (inv: Invoice): Uint8Array => {
  const doc = new PdfDoc(`Tax invoice ${inv.invoice_number}`, inv.seller.legal_name);
  drawInvoice(doc, inv);
  return doc.bytes();
};

/**
 * Several invoices in one PDF file (statement build, 0193: "all the month's invoices in one PDF"): each laid out
 * exactly as its own file, on its own pages, numbered within the invoice ("page 1 of 2").
 */
export const invoicesPdf = (invs: Invoice[], title: string, author: string): Uint8Array => {
  const doc = new PdfDoc(title, author);
  for (const inv of invs) drawInvoice(doc, inv);
  return doc.bytes();
};

/** Draws one invoice on new pages at the end of the file (its footers count its own pages). */
export const drawInvoice = (doc: PdfDoc, inv: Invoice): void => {
  const firstPage = doc.pages.length;
  const W = A4.width;
  const inner = W - 2 * M;
  const cols = invoiceColumns(inv, inner);
  const bottom = A4.height - M - 30; // the footer's room

  let page: PdfPage;
  let y = 0;

  const tableHead = () => {
    page.box(M, y, inner, 22);
    let x = M;
    for (const c of cols) {
      const lines = wrapText(c.title, "bold", 6.5, c.width - 4);
      lines.forEach((t, i) => page.text(c.align === "right" ? x + c.width - 2 : x + 2, y + 9 + i * 8, t, { font: "bold", size: 6.5, align: c.align }));
      x += c.width;
    }
    y += 26;
  };

  const newPage = (first: boolean) => {
    page = doc.addPage();
    y = M;
    if (first) return;
    page.text(M, y + 10, "TAX INVOICE", { font: "bold", size: 11 });
    page.text(W - M, y + 10, `${inv.invoice_number} (continued)`, { size: 8, align: "right" });
    y += 22;
    tableHead();
  };

  // ---- Heading
  newPage(true);
  page!.text(M, y + 16, "TAX INVOICE", { font: "bold", size: 18 });
  page!.text(W - M, y + 8, "Original for the buyer", { size: 8, align: "right", gray: 0.35 });
  y += 30;
  const facts: [string, string][] = [
    ["Invoice number", inv.invoice_number],
    ["Invoice date", formatDay(inv.invoice_date)],
    ["Order", `#${inv.order_number}${inv.standing ? ` - standing order${inv.standing_weekday ? `, ${inv.standing_weekday}` : ""}` : ""}`],
    ["Place of supply", stateLine(inv.place_of_supply.name, inv.place_of_supply.code)],
    ["Reverse charge", inv.reverse_charge ? "Yes" : "No"],
  ];
  for (const [k, v] of facts) {
    page!.text(M, y, k, { size: 8, gray: 0.35 });
    page!.text(M + 80, y, v, { font: k === "Invoice number" ? "bold" : "regular", size: 8.5 });
    y += 12;
  }
  y += 6;

  // ---- Seller, buyer, delivered to
  const third = (inner - 16) / 3;
  const block = (x: number, title: string, rows: { t: string; bold?: boolean }[]) => {
    let yy = y;
    page!.text(x, yy, title, { font: "bold", size: 7, gray: 0.35 });
    yy += 12;
    for (const r of rows) {
      for (const t of wrapText(r.t, r.bold ? "bold" : "regular", 8.5, third)) {
        page!.text(x, yy, t, { font: r.bold ? "bold" : "regular", size: 8.5 });
        yy += 11;
      }
    }
    return yy;
  };
  const s = inv.seller;
  const b = inv.buyer;
  const d = inv.deliver_to;
  const tradeLine = (legal: string | null, trade: string | null) => (trade && trade !== legal ? [{ t: `Trade name: ${trade}` }] : []);
  const ends = [
    block(M, "SELLER", [
      { t: s.legal_name, bold: true }, ...tradeLine(s.legal_name, s.trade_name), ...(s.address ? [{ t: s.address }] : []),
      { t: `State: ${stateLine(s.state_name, s.state_code)}` }, { t: `GSTIN ${s.gstin}` }, ...(s.fssai ? [{ t: `FSSAI ${s.fssai}` }] : []),
    ]),
    block(M + third + 8, "BUYER (BILL TO)", [
      { t: b.legal_name ?? b.trade_name ?? "", bold: true }, ...tradeLine(b.legal_name, b.trade_name), ...(b.line ? [{ t: b.line }] : []),
      ...(b.city || b.pincode ? [{ t: [b.city, b.pincode].filter(Boolean).join(" ") }] : []),
      ...(b.state_code ? [{ t: `State: ${stateLine(b.state_name, b.state_code)}` }] : []), { t: b.gstin ? `GSTIN ${b.gstin}` : "GSTIN: not registered" },
    ]),
    block(M + 2 * (third + 8), "DELIVERED TO", [
      { t: d.name ?? "", bold: true }, ...(d.line ? [{ t: d.line }] : []), ...(d.city || d.pincode ? [{ t: [d.city, d.pincode].filter(Boolean).join(" ") }] : []),
      ...(d.delivered_at_ist ? [{ t: `Delivered ${d.delivered_at_ist}` }] : []),
    ]),
  ];
  y = Math.max(...ends) + 8;

  // ---- The lines
  tableHead();
  for (const l of inv.lines) {
    const itemCol = cols.find((c) => c.key === "item")!;
    const wrapped = wrapText(itemCol.value(l), "regular", SIZE, itemCol.width - 4);
    const h = Math.max(1, wrapped.length) * 9 + 3;
    if (y + h > bottom) newPage(false);
    let x = M;
    for (const c of cols) {
      if (c.key === "item") wrapped.forEach((t, i) => page!.text(x + 2, y + i * 9, t, { size: SIZE }));
      else page!.text(c.align === "right" ? x + c.width - 2 : x + 2, y, c.value(l), { size: SIZE, align: c.align });
      x += c.width;
    }
    y += h;
    page!.line(M, y - 7, W - M, y - 7, 0.3, 0.8);
  }
  // The totals row.
  if (y + ROW > bottom) newPage(false);
  {
    let x = M;
    const t = inv.totals;
    const totals: Record<string, string> = {
      item: "Total", taxable: formatAmount(t.taxable), cgst: formatAmount(t.cgst), sgst: formatAmount(t.sgst), igst: formatAmount(t.igst), amount: formatAmount(t.lines),
    };
    for (const c of cols) {
      const v = totals[c.key];
      if (v) page!.text(c.align === "right" ? x + c.width - 2 : x + 2, y + 2, v, { font: "bold", size: SIZE, align: c.align });
      x += c.width;
    }
    y += ROW + 8;
  }

  // ---- Words, payment, tax summary and the totals box (kept together)
  const t = inv.totals;
  const sums: [string, string][] = [
    ["Taxable value", formatAmount(t.taxable)],
    ...(inv.inter_state ? [["IGST", formatAmount(t.igst)] as [string, string]] : [["CGST", formatAmount(t.cgst)], ["SGST", formatAmount(t.sgst)]] as [string, string][]),
    ...(t.fees > 0 ? [["Delivery and handling (lines above)", formatAmount(t.fees)] as [string, string]] : [["Delivery", formatAmount(0)] as [string, string]]),
    ...(t.discount > 0 ? [["Less: discount", `-${formatAmount(t.discount)}`] as [string, string]] : []),
    ...(t.other > 0 ? [["Other charges", formatAmount(t.other)] as [string, string]] : []),
    ...(t.tip > 0 ? [["Tip for the rider", formatAmount(t.tip)] as [string, string]] : []),
  ];
  const leftW = inner - 200;
  const leftRows: { t: string; bold?: boolean; gray?: number }[] = [
    { t: `Amount in words: ${amountInWords(t.total)}`, bold: true },
    ...inv.payments.map((p) => ({ t: `Paid: Rs. ${formatAmount(p.amount)} by ${paidHow(p, inv.made_on)}${p.at_ist ? `, ${p.at_ist}` : ""}` })),
    { t: "Tax summary:", bold: true },
    ...inv.tax_summary.map((x) => ({ t: `GST ${pct(x.rate)} on Rs. ${formatAmount(x.taxable)}: Rs. ${formatAmount(x.tax)}` })),
    { t: `Prices on ${inv.made_on} include GST. ${inv.inter_state ? "Supply between states: IGST in place of CGST and SGST." : "Supply within the state: CGST and SGST."}`, gray: 0.35 },
  ];
  const leftLines = leftRows.flatMap((r) => wrapText(r.t, r.bold ? "bold" : "regular", 8, leftW).map((x) => ({ ...r, t: x })));
  const needed = Math.max(leftLines.length * 11, (sums.length + 1) * 12 + 8) + 50;
  if (y + needed > bottom) newPage(false);
  const top = y;
  for (const r of leftLines) {
    page!.text(M, y, r.t, { font: r.bold ? "bold" : "regular", size: 8, gray: r.gray });
    y += 11;
  }
  let yy = top;
  const bx = W - M - 190;
  for (const [k, v] of sums) {
    page!.text(bx, yy, k, { size: 8 });
    page!.text(W - M, yy, `Rs. ${v}`, { size: 8, align: "right" });
    yy += 12;
  }
  page!.box(bx - 4, yy - 9, 194, 16, 0.9);
  page!.text(bx, yy + 2, "Invoice total", { font: "bold", size: 9 });
  page!.text(W - M, yy + 2, `Rs. ${formatAmount(t.total)}`, { font: "bold", size: 9, align: "right" });
  y = Math.max(y, yy + 20) + 16;

  // ---- Signature
  page!.text(W - M, y, `For ${s.legal_name}`, { font: "bold", size: 8.5, align: "right" });
  page!.text(W - M, y + 30, "Authorised signatory", { size: 8, align: "right", gray: 0.35 });

  // ---- Footers: "Made on RationMart" and the page numbers.
  const mine = doc.pages.slice(firstPage);
  mine.forEach((p, i) => {
    p.line(M, A4.height - M - 14, W - M, A4.height - M - 14, 0.3, 0.7);
    p.text(M, A4.height - M, `Made on ${inv.made_on} from order #${inv.order_number} - page ${i + 1} of ${mine.length}`, { size: 7, gray: 0.35 });
  });
};

/** The file's name: "Tax invoice SBW-26-27-000418.pdf". */
export const invoiceFileName = (inv: Pick<Invoice, "invoice_number">): string => `Tax invoice ${inv.invoice_number.replace(/[^A-Za-z0-9-]+/g, "-")}.pdf`;
