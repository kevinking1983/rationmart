// The monthly statement (statement build, 0193, point 154): the PDF, the CSV for Excel, all the month's invoices in
// one PDF, and the request.
import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1";

import { HttpError } from "../_shared/http.ts";
import { sample } from "./fixture.ts";
import { handleStatement, isStatementRequest } from "./handler.ts";
import { invoicePdf, invoicesPdf } from "./invoice.ts";
import { csvAmount, csvCell, type Statement, type StatementInvoice, statementCsv, statementFileName, statementPaid, statementPdf } from "./statement.ts";

const BIZ = "6f0f7b7c-0000-4000-8000-0000000000b1";

const row = (n: number, inter: boolean, paid: StatementInvoice["paid"] = []): StatementInvoice => {
  const taxable = 100000 + n;
  const tax = Math.round(taxable * 0.05);
  const cgst = inter ? 0 : Math.floor(tax / 2);
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, order_id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`, order_number: String(100200 + n),
    invoice_number: inter ? `HSW/26-27/${String(n).padStart(6, "0")}` : `SBW/26-27/${String(n).padStart(6, "0")}`,
    invoice_date: `2026-11-${String(Math.min(28, n)).padStart(2, "0")}`,
    seller: inter ? { legal_name: "Hosur Wholesale LLP", trade_name: "Hosur Wholesale", gstin: "29AAACH1234A1Z5" } : { legal_name: "=Sri Balaji, Traders", trade_name: "Sri Balaji", gstin: "36AAHFS7291Q1Z8" },
    buyer_gstin: "36AKLPR4821M1Z3", place_of_supply: "36", place_of_supply_name: "Telangana", inter_state: inter,
    taxable, cgst, sgst: inter ? 0 : tax - cgst, igst: inter ? tax : 0, tax, total: taxable + tax, paid,
  };
};

const statement = (n = 3): Statement => {
  const invoices = Array.from({ length: n }, (_, i) => row(i + 1, i % 3 === 2, i === 0 ? [{ provider: "cod", method: "cod", collected_via: "upi", amount: 105000 }] : []));
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "tax" | "total") => invoices.reduce((s, i) => s + i[k], 0);
  return {
    business: { user_id: BIZ, name: "Annapurna Tiffins", legal_name: "Annapurna Foods", gstin: "36AKLPR4821M1Z3" },
    month: "2026-11-01", month_label: "November 2026", from: "2026-11-01", to: "2026-11-30", complete: true, made_at: "2026-12-01T03:35:00Z", made_on: "RationMart",
    invoices,
    totals: { invoices: n, taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), tax: sum("tax"), total: sum("total"),
      same_state: invoices.filter((i) => !i.inter_state).length, other_state: invoices.filter((i) => i.inter_state).length },
    by_seller: [
      { legal_name: "=Sri Balaji, Traders", trade_name: "Sri Balaji", gstin: "36AAHFS7291Q1Z8", invoices: 2, taxable: 1, cgst: 0, sgst: 0, igst: 0, tax: 0, total: 1 },
      { legal_name: "Hosur Wholesale LLP", trade_name: "Hosur Wholesale", gstin: "29AAACH1234A1Z5", invoices: 1, taxable: 1, cgst: 0, sgst: 0, igst: 0, tax: 0, total: 1 },
    ],
    missing: [{ order_id: "00000000-0000-4000-9000-000000000099", order_number: "100299", delivered_on: "2026-11-15" }],
  };
};

const text = (b: Uint8Array) => new TextDecoder().decode(b);

Deno.test("CSV: amounts Excel reads as numbers, cells kept whole, no formulas", () => {
  assertEquals([csvAmount(105000), csvAmount(5), csvAmount(-1250), csvAmount(0)], ["1050.00", "0.05", "-12.50", "0.00"]);
  assertEquals(csvCell("plain"), "plain");
  assertEquals(csvCell('Say "hi", then'), '"Say ""hi"", then"');
  assertEquals(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assertEquals(csvCell("+91 999"), "'+91 999");
  assertEquals(csvCell(null), "");
});

Deno.test("CSV: a header, a row per invoice and the totals, UTF-8 with a BOM and CRLF", () => {
  const s = statement();
  const bytes = statementCsv(s);
  assertEquals([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const lines = text(bytes).replace(/^﻿/, "").split("\r\n");
  assertEquals(lines.at(-1), "");
  assertEquals(lines.length, 1 + 3 + 1 + 1);
  assert(lines[0].startsWith("Invoice number,Invoice date,Order,Seller,Seller GSTIN"));
  // The seller's name starts with "=" and holds a comma: quoted, with a ' in front.
  assertStringIncludes(lines[1], `SBW/26-27/000001,2026-11-01,#100201,"'=Sri Balaji, Traders",36AAHFS7291Q1Z8,36AKLPR4821M1Z3`);
  assertStringIncludes(lines[1], "UPI at delivery");
  assertStringIncludes(lines[2], "Not paid yet");
  assertStringIncludes(lines[3], "Between states (IGST)");
  assertStringIncludes(lines[3], `,0.00,0.00,${csvAmount(s.invoices[2].igst)},`);
  assert(lines[4].startsWith(`Total: 3 invoices,,,,,,,,${csvAmount(s.totals.taxable)},${csvAmount(s.totals.cgst)}`));
  assertEquals(statementFileName(s, "csv"), "Statement 2026-11 Annapurna-Tiffins.csv");
  assertEquals(statementFileName(s, "statement"), "Statement 2026-11 Annapurna-Tiffins.pdf");
  assertEquals(statementFileName(s, "invoices"), "Tax invoices 2026-11 Annapurna-Tiffins.pdf");
});

Deno.test("how paid in words", () => {
  assertEquals(statementPaid([]), "Not paid yet");
  assertEquals(statementPaid([{ provider: "razorpay", method: "upi", collected_via: null, amount: 1 }, { provider: "wallet", method: "ration_wallet", collected_via: null, amount: 1 }]),
    "online (UPI), RationMart wallet");
});

Deno.test("statement PDF: the business, every invoice, the totals, per seller and the missing invoice", () => {
  const s = statement();
  const pdf = text(statementPdf(s));
  assert(pdf.startsWith("%PDF-1.4"));
  for (const i of s.invoices) assertStringIncludes(pdf, `(${i.invoice_number})`);
  assertStringIncludes(pdf, "(STATEMENT OF TAX INVOICES)");
  assertStringIncludes(pdf, "(Annapurna Foods)");
  assertStringIncludes(pdf, "(36AKLPR4821M1Z3)");
  assertStringIncludes(pdf, "3 \\(2 within the state, 1 between states\\)");
  assertStringIncludes(pdf, "(IGST \\(Rs.\\))");
  assertStringIncludes(pdf, "(By seller)");
  assertStringIncludes(pdf, "#100299");
  assertStringIncludes(pdf, "page 1 of 1");
});

Deno.test("statement PDF: many invoices run over pages; an empty month says so", () => {
  const big = statement(90);
  const pdf = text(statementPdf(big));
  const pages = Number(/\/Count (\d+)/.exec(pdf)?.[1]);
  assert(pages >= 2, `${pages} pages`);
  assertStringIncludes(pdf, `page ${pages} of ${pages}`);
  assertStringIncludes(pdf, "(November 2026 \\(continued\\))");
  const empty = { ...statement(0), by_seller: [], missing: [] };
  assertStringIncludes(text(statementPdf(empty)), "(No tax invoices this month.)");
});

Deno.test("all the month's invoices in one PDF: each laid out as its own file, its pages counted on their own", () => {
  const one = sample(false, 3);
  const two = { ...sample(true, 60), invoice_number: "HSW/26-27/000002", order_number: "100246" };
  const alone = text(invoicePdf(two));
  const twoPages = Number(/\/Count (\d+)/.exec(alone)?.[1]);
  assert(twoPages >= 2);
  const both = text(invoicesPdf([one, two], "Tax invoices November 2026", "RationMart"));
  assertEquals(Number(/\/Count (\d+)/.exec(both)?.[1]), 1 + twoPages);
  assertStringIncludes(both, "from order #100245 - page 1 of 1");
  assertStringIncludes(both, `from order #100246 - page ${twoPages} of ${twoPages}`);
  // The single invoice still comes out the same (one invoice in a file of its own).
  assertEquals(text(invoicePdf(one)).length, text(invoicesPdf([one], `Tax invoice ${one.invoice_number}`, one.seller.legal_name)).length);
});

Deno.test("the statement request: the three files, a link for the app, refusals", async () => {
  const kept: string[] = [];
  const asked: string[] = [];
  const deps = {
    statement: (month: string, userId: string | null) => {
      asked.push(`${month}:${userId}`);
      return Promise.resolve(statement());
    },
    invoices: () => Promise.resolve([sample(false), sample(true)]),
    link: (path: string, bytes: Uint8Array, name: string, type?: string) => {
      kept.push(`${path}:${bytes.length > 0}:${name}:${type}`);
      return Promise.resolve("https://example.test/signed");
    },
  };
  assert(isStatementRequest({ month: "2026-11" }));
  assert(!isStatementRequest({ order_id: "x" }));
  const pdf = await handleStatement({ month: "2026-11", file: "statement" }, deps);
  assertEquals(pdf.kind === "file" && [pdf.contentType, pdf.fileName], ["application/pdf", "Statement 2026-11 Annapurna-Tiffins.pdf"]);
  const csv = await handleStatement({ month: "2026-11-01", file: "csv", user_id: BIZ, as: "file" }, deps);
  assertEquals(csv.kind === "file" && csv.contentType, "text/csv; charset=utf-8");
  assertEquals(asked, ["2026-11-01:null", `2026-11-01:${BIZ}`]);
  const all = await handleStatement({ month: "2026-11", file: "invoices", as: "link" }, deps);
  assertEquals(all.kind === "link" && all.url, "https://example.test/signed");
  assertEquals(kept, [`statements/${BIZ}/2026-11-invoices.pdf:true:Tax invoices 2026-11 Annapurna-Tiffins.pdf:application/pdf`]);

  for (const bad of [{ month: "2026-13", file: "csv" }, { month: "2026-11", file: "zip" }, { month: "2026-11", file: "csv", user_id: "nope" }, { month: "2026-11", file: "csv", as: "fax" }]) {
    const e = await assertRejects(() => handleStatement(bad, deps), HttpError);
    assertEquals(e.code, "BAD_REQUEST");
  }
  const none = await assertRejects(() => handleStatement({ month: "2026-11", file: "invoices" }, { ...deps, invoices: () => Promise.resolve([]) }), HttpError);
  assertEquals([none.status, none.code], [409, "NO_INVOICES"]);
  const no = await assertRejects(() => handleStatement({ month: "2026-11", file: "csv" }, { ...deps, statement: () => Promise.reject(new HttpError(403, "FORBIDDEN")) }), HttpError);
  assertEquals(no.status, 403);
});
