// leftovers build: the sample tax invoice behind "See a sample" on the Business Home (app and website). A made-up
// shop, business and order, laid out by the same code as every real invoice (invoicePdf), so the sample always
// looks like the real thing. The website serves the file (apps/web/public/sample-tax-invoice.pdf); make it again
// with: deno run --allow-write=../../apps/web/public tax-invoice/sample.ts (from supabase/functions). The test
// (sample.test.ts) fails when the file and this code differ.
import type { Invoice, InvoiceLine } from "./invoice.ts";

/** Where the website keeps the file, from supabase/functions. */
export const SAMPLE_PDF_PATH = "../../apps/web/public/sample-tax-invoice.pdf";

const item = (n: number, name: string, unit: string, hsn: string, qty: number, rate: number, gst: number): InvoiceLine => {
  const taxable = qty * rate;
  const tax = Math.round((taxable * gst) / 100);
  const cgst = Math.floor(tax / 2);
  return { n, kind: "item", name, unit_label: unit, hsn, qty, rate, taxable, gst_rate: gst, cgst, sgst: tax - cgst, igst: 0, amount: taxable + tax };
};

export const sampleInvoice = (): Invoice => {
  const lines = [
    item(1, "Sona Masoori rice", "25 kg bag", "1006", 2, 142857, 5),
    item(2, "Toor dal", "5 kg", "0713", 3, 69524, 5),
    item(3, "Sunflower oil", "15 litre tin", "1512", 1, 190476, 5),
    item(4, "Idli rava", "5 kg", "1103", 2, 30476, 5),
    item(5, "Paper cups (pack of 100)", "1 pack", "4823", 5, 8475, 18),
  ];
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "amount") => lines.reduce((s, l) => s + l[k], 0);
  const rates = [...new Set(lines.map((l) => l.gst_rate ?? 0))];
  return {
    id: "00000000-0000-4000-8000-00000000a001",
    order_id: "00000000-0000-4000-8000-00000000a002",
    order_number: "SAMPLE",
    invoice_number: "SAMPLE/26-27/000001",
    invoice_date: "2026-12-03",
    standing: true,
    standing_weekday: "Thursday",
    place_of_supply: { code: "36", name: "Telangana" },
    reverse_charge: false,
    inter_state: false,
    seller: {
      legal_name: "Sample Wholesale Traders (a sample, not a real shop)", trade_name: "Sample Wholesale", address: "1 Market Road, Hyderabad 500001",
      gstin: "36AAAAA0000A1Z5", state_code: "36", state_name: "Telangana",
    },
    buyer: {
      legal_name: "Your business's legal name", trade_name: "Your business", gstin: "36BBBBB1111B1Z5", line: "Your billing address",
      city: "Hyderabad", pincode: "500016", state_code: "36", state_name: "Telangana",
    },
    deliver_to: { name: "Your business", line: "Your delivery address", city: "Hyderabad", pincode: "500016", delivered_at_ist: "3 Dec 2026, 7:40 am" },
    lines,
    totals: {
      taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: 0, tax: sum("cgst") + sum("sgst"), items: sum("amount"), fees: 0,
      lines: sum("amount"), discount: 0, other: 0, tip: 0, total: sum("amount"),
    },
    tax_summary: rates.map((rate) => {
      const at = lines.filter((l) => l.gst_rate === rate);
      return { rate, taxable: at.reduce((s, l) => s + l.taxable, 0), tax: at.reduce((s, l) => s + l.cgst + l.sgst, 0) };
    }),
    payments: [{ provider: "cod", method: null, collected_via: "upi", amount: sum("amount"), at_ist: "3 Dec 2026, 7:41 am" }],
    made_on: "RationMart",
  };
};

if (import.meta.main) {
  const { invoicePdf } = await import("./invoice.ts");
  const here = new URL(".", import.meta.url).pathname;
  await Deno.writeFile(`${here}../${SAMPLE_PDF_PATH}`, invoicePdf(sampleInvoice()));
  console.log("written", SAMPLE_PDF_PATH);
}
