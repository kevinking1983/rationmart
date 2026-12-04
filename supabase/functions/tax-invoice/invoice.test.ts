// The tax invoice's words, figures, columns and PDF file (b2bbill build, 0155).
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";

import { sample } from "./fixture.ts";
import { amountInWords, formatAmount, formatDay, invoiceColumns, invoiceFileName, invoicePdf, numberInWords, paidHow } from "./invoice.ts";
import { textWidth, toPdfText, wrapText } from "./pdf.ts";

const text = (b: Uint8Array) => new TextDecoder().decode(b);

Deno.test("numbers in words, the Indian way", () => {
  assertEquals(numberInWords(0), "zero");
  assertEquals(numberInWords(7), "seven");
  assertEquals(numberInWords(45), "forty-five");
  assertEquals(numberInWords(100), "one hundred");
  assertEquals(numberInWords(6190), "six thousand one hundred and ninety");
  assertEquals(numberInWords(100000), "one lakh");
  assertEquals(numberInWords(2512345), "twenty-five lakh twelve thousand three hundred and forty-five");
  assertEquals(numberInWords(123456789), "twelve crore thirty-four lakh fifty-six thousand seven hundred and eighty-nine");
});

Deno.test("amounts in words and figures", () => {
  assertEquals(amountInWords(619000), "Rupees six thousand one hundred and ninety only");
  assertEquals(amountInWords(367050), "Rupees three thousand six hundred and seventy and fifty paise only");
  assertEquals(formatAmount(619000), "6,190.00");
  assertEquals(formatAmount(10000000), "1,00,000.00");
  assertEquals(formatAmount(123456789), "12,34,567.89");
  assertEquals(formatAmount(5), "0.05");
  assertEquals(formatAmount(-250), "-2.50");
  assertEquals(formatDay("2026-12-03"), "3 Dec 2026");
});

Deno.test("how it was paid", () => {
  assertEquals(paidHow({ provider: "cod", method: null, collected_via: "cash", amount: 1, at_ist: null }), "cash at delivery");
  assertEquals(paidHow({ provider: "razorpay", method: "upi", collected_via: null, amount: 1, at_ist: null }), "online (UPI)");
  assertEquals(paidHow({ provider: "wallet", method: null, collected_via: null, amount: 1, at_ist: null }), "RationMart wallet");
});

Deno.test("CGST and SGST in the same state, IGST between states", () => {
  const same = invoiceColumns({ inter_state: false }, 523).map((c) => c.key);
  const between = invoiceColumns({ inter_state: true }, 523).map((c) => c.key);
  assert(same.includes("cgst") && same.includes("sgst") && !same.includes("igst"));
  assert(between.includes("igst") && !between.includes("cgst") && !between.includes("sgst"));
  for (const k of [same, between]) assertEquals(k.slice(0, 3), ["n", "item", "hsn"]);
  const widths = invoiceColumns({ inter_state: true }, 523).reduce((s, c) => s + c.width, 0);
  assertEquals(Math.round(widths), 523);
});

Deno.test("plain ASCII for the standard fonts", () => {
  assertEquals(toPdfText("₹ 1,000 – “Café”"), 'Rs. 1,000 - "Cafe"');
  assertEquals(toPdfText("आटा rice"), " rice");
  assert(textWidth("WWW", "bold", 10) > textWidth("iii", "regular", 10));
  const lines = wrapText("a very long name of an item that does not fit on one line", "regular", 9, 60);
  assert(lines.length > 2);
  for (const l of lines) assert(textWidth(l, "regular", 9) <= 60);
});

const checkPdf = (bytes: Uint8Array) => {
  const s = text(bytes);
  assert(s.startsWith("%PDF-1.4\n"));
  assert(s.endsWith("%%EOF\n"));
  for (let i = 0; i < s.length; i++) assert(s.charCodeAt(i) < 128, "ASCII only");
  // The cross-reference table points at each object.
  const startxref = Number(s.match(/startxref\n(\d+)\n%%EOF/)![1]);
  assert(s.slice(startxref).startsWith("xref\n"));
  const count = Number(s.slice(startxref).match(/^xref\n0 (\d+)/)![1]);
  const offsets = [...s.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assertEquals(offsets.length, count - 1);
  offsets.forEach((o, i) => assert(s.slice(o).startsWith(`${i + 1} 0 obj\n`), `object ${i + 1}`));
  // Each content stream's length is right.
  for (const m of s.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index! + m[0].length;
    assertEquals(s.slice(start + Number(m[1]), start + Number(m[1]) + 10), "\nendstream");
  }
  return s;
};

Deno.test("the PDF: same state", () => {
  const s = checkPdf(invoicePdf(sample(false)));
  assertMatch(s, /\/Count 1 /);
  for (const t of ["Tax invoice", "SBW/26-27/000001", "36AAAAA0000A1Z5", "36BBBBB1111B1Z5", "Annapurna Tiffins", "Place of supply", "Telangana", "CGST", "SGST", "1006", "Rupees", "Made on RationMart", "Authorised signatory"]) {
    assert(s.toLowerCase().includes(t.toLowerCase()), t);
  }
  assert(!s.includes("IGST \\(Rs.\\)"));
  assert(s.includes("CGST \\(Rs.\\)") && s.includes("SGST \\(Rs.\\)"));
  assert(s.includes('"premium"'), "quotes and the rupee sign spelt out");
});

Deno.test("the PDF: between states, many lines over pages", () => {
  const s = checkPdf(invoicePdf(sample(true, 90)));
  const pages = Number(s.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)![1]);
  assert(pages >= 2, `pages ${pages}`);
  assert(s.includes("IGST \\(Rs.\\)"));
  assert(!s.includes("CGST \\(Rs.\\)"));
  assert(s.includes(`page ${pages} of ${pages}`));
});

Deno.test("the file name", () => {
  assertEquals(invoiceFileName({ invoice_number: "SBW/26-27/000001" }), "Tax invoice SBW-26-27-000001.pdf");
});
