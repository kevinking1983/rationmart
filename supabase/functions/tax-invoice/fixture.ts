// A made-up invoice for the tests (b2bbill build, 0155).
import type { Invoice } from "./invoice.ts";

const line = (n: number, name: string, taxable: number, rate: number, inter = false) => {
  const tax = Math.round((taxable * rate) / 100);
  const cgst = inter ? 0 : Math.floor(tax / 2);
  return {
    n, kind: "item" as const, name, unit_label: "1 kg", hsn: "1006", qty: 2, rate: taxable / 2, taxable, gst_rate: rate,
    cgst, sgst: inter ? 0 : tax - cgst, igst: inter ? tax : 0, amount: taxable + tax,
  };
};

export const sample = (inter = false, lines = 3): Invoice => {
  const ls = Array.from({ length: lines }, (_, i) => line(i + 1, `Sona Masoori rice ${i + 1} (Rs. 1,000 bag) – “premium”`, 100000 + i, 5, inter));
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "amount") => ls.reduce((s, l) => s + l[k], 0);
  return {
    id: "6f0f7b7c-0000-4000-8000-000000000001",
    order_id: "6f0f7b7c-0000-4000-8000-000000000002",
    order_number: "100245",
    invoice_number: "SBW/26-27/000001",
    invoice_date: "2026-12-03",
    standing: true,
    standing_weekday: "Thursday",
    place_of_supply: inter ? { code: "29", name: "Karnataka" } : { code: "36", name: "Telangana" },
    reverse_charge: false,
    inter_state: inter,
    seller: { legal_name: "Sri Balaji Wholesale Private Limited", trade_name: "Sri Balaji Wholesale", address: "12 Market Road, Hyderabad 500001", gstin: "36AAAAA0000A1Z5", state_code: "36", state_name: "Telangana" },
    buyer: { legal_name: "Annapurna Tiffins", trade_name: "Annapurna", gstin: "36BBBBB1111B1Z5", line: "4 Lake View, Begumpet", city: "Hyderabad", pincode: "500016", state_code: "36", state_name: "Telangana" },
    deliver_to: { name: "Annapurna Tiffins", line: "4 Lake View, Begumpet", city: "Hyderabad", pincode: "500016", delivered_at_ist: "3 Dec 2026, 7:40 am" },
    lines: ls,
    totals: { taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), tax: sum("cgst") + sum("sgst") + sum("igst"), items: sum("amount"), fees: 0, lines: sum("amount"), discount: 0, other: 0, tip: 0, total: sum("amount") },
    tax_summary: [{ rate: 5, taxable: sum("taxable"), tax: sum("cgst") + sum("sgst") + sum("igst") }],
    payments: [{ provider: "cod", method: null, collected_via: "upi", amount: sum("amount"), at_ist: "3 Dec 2026, 7:41 am" }],
    made_on: "RationMart",
  };
};
