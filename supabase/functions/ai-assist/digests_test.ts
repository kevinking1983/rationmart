import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { demandSummary, marginSummary, stockSummary } from "./digests.ts";
import { uncheckedFigures } from "./figures.ts";

Deno.test("an empty profit report is explained, not left blank", () => {
  assertStringIncludes(marginSummary({ stores: [], top_items: [] }, "2026-10-19", "2026-10-25"), "No delivered orders between 2026-10-19 and 2026-10-25");
});

Deno.test("the profit summary ranks locations and gives rupees", () => {
  const data = {
    stores: [
      { name: "Kondapur", orders: 12, item_sales: 456000, gross_margin: 82080, margin_pct: 18 },
      { name: "Madhapur", orders: 5, item_sales: 120000, gross_margin: 9600, margin_pct: 8 },
      { name: "Godown", orders: 2, item_sales: 50000, gross_margin: 0, margin_pct: null },
    ],
    top_items: [{ name: "Toor Dal", margin: 12000 }],
  };
  const s = marginSummary(data, "2026-10-19", "2026-10-25");
  assertStringIncludes(s, "Kondapur: 12 orders, sales Rs 4560, gross margin Rs 821 (18%)");
  assertStringIncludes(s, "Lowest margin %: Madhapur");
  assertStringIncludes(s, "Godown: 2 orders, sales Rs 500, gross margin unknown");
  // A model quoting the summary passes the figure check.
  assertEquals(uncheckedFigures([{ label: "Kondapur sales", value: "Rs 4,560" }, { label: "Madhapur margin", value: "8%" }], { meaning: s, data }), []);
});

Deno.test("stock and demand summaries say when there is nothing", () => {
  assertStringIncludes(stockSummary({ availability: [], hours_out: [], waste_by_reason: [] }, 30), "Nothing ran out of stock in the last 30 days.");
  assertStringIncludes(demandSummary({ searches: [], items: [], checkouts: { started: 4, ordered: 3 } }, 7), "Checkouts started: 4; became orders: 3.");
});
