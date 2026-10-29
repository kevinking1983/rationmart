import { assertEquals } from "jsr:@std/assert@1.0.14";

import { inReports, numbersIn, numbersInValue, uncheckedFigures } from "./figures.ts";

const reports = { margin_report: { data: { stores: [{ name: "Kondapur", item_sales: 1234500, margin_pct: 18.4, orders: 37 }] } } };

Deno.test("figures from the reports pass, in paise or rupees", () => {
  assertEquals(uncheckedFigures([
    { label: "Sales", value: "Rs 12,345" },
    { label: "Margin", value: "18.4 %" },
    { label: "Orders", value: "37 orders" },
    { label: "Best store", value: "Kondapur" },
  ], reports), []);
});

Deno.test("invented figures are caught", () => {
  assertEquals(uncheckedFigures([{ label: "Sales", value: "Rs 99,000" }, { label: "Orders", value: "37" }], reports), ["Sales: Rs 99,000"]);
});

Deno.test("number helpers", () => {
  assertEquals(numbersInValue("Rs 1,23,450.50 and 3"), [123450.5, 3]);
  assertEquals(numbersIn({ a: [1, "x 2.5 y"], b: { c: 3 } }), [1, 2.5, 3]);
  assertEquals(inReports(12345, [1234500]), true);
  assertEquals(inReports(1.2, [12_000_000]), true); // Rs 1.2 lakh of a paise amount
  assertEquals(inReports(5, [900]), false);
});
