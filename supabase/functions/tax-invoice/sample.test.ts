// leftovers build: the website's sample tax invoice is the one this code makes (sample.ts).
import { assertEquals } from "jsr:@std/assert@1";

import { invoicePdf } from "./invoice.ts";
import { SAMPLE_PDF_PATH, sampleInvoice } from "./sample.ts";

Deno.test("the sample tax invoice: made by the real invoice code, the same as the website's file", async () => {
  const inv = sampleInvoice();
  // The figures add up as on a real invoice.
  assertEquals(inv.totals.total, inv.lines.reduce((s, l) => s + l.amount, 0));
  assertEquals(inv.totals.tax, inv.tax_summary.reduce((s, r) => s + r.tax, 0));
  const made = invoicePdf(inv);
  const here = new URL(".", import.meta.url).pathname;
  const saved = await Deno.readFile(`${here}../${SAMPLE_PDF_PATH}`);
  assertEquals(saved.length, made.length, "make the file again: deno run --allow-write=../../apps/web/public tax-invoice/sample.ts");
  assertEquals(saved, made);
});
