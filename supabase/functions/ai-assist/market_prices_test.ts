import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { HttpError } from "../_shared/http.ts";
import { commodityFor, type Commodity, fetchQuotes, isoDate, MARKET_SOURCES, marketLines, marketPrices, parseAgmarknet, parseDcaReport, UNREACHABLE } from "./market_prices.ts";
// Saved sample responses, laid out as the sources publish them (the hosts cannot be reached from CI).
import AGMARKNET from "./samples/agmarknet.json" with { type: "json" };
import AGMARKNET_VARIETY from "./samples/agmarknet-variety.json" with { type: "json" };
import DCA_HTML from "./samples/dca-retail.html" with { type: "text" };

// As seeded in 0078 (market_commodities), the ones these samples need.
const C: Commodity[] = [
  { key: "rice", label: "Rice", per: "kg", dca_names: ["Rice"], mandi_names: ["Rice"], words: ["rice", "chawal"], exclude_words: ["flakes", "poha", "flour"] },
  { key: "tur_dal", label: "Tur / arhar dal", per: "kg", dca_names: ["Tur/Arhar Dal"], mandi_names: ["Arhar Dal(Tur Dal)"], words: ["toor", "tur", "arhar"], exclude_words: [] },
  { key: "milk", label: "Milk", per: "litre", dca_names: ["Milk"], mandi_names: [], words: ["milk"], exclude_words: ["powder", "chocolate"] },
  { key: "mustard_oil", label: "Mustard oil", per: "kg", dca_names: ["Mustard Oil (Packed)"], mandi_names: ["Mustard Oil"], words: ["mustard"], exclude_words: ["seeds"] },
  { key: "potato", label: "Potato", per: "kg", dca_names: ["Potato"], mandi_names: ["Potato"], words: ["potato", "aloo"], exclude_words: ["chips", "sweet"] },
  { key: "onion", label: "Onion", per: "kg", dca_names: ["Onion"], mandi_names: ["Onion"], words: ["onion", "onions", "pyaz"], exclude_words: ["spring", "powder"] },
  { key: "tomato", label: "Tomato", per: "kg", dca_names: ["Tomato"], mandi_names: ["Tomato"], words: ["tomato", "tomatoes"], exclude_words: ["ketchup", "sauce"] },
];
const HYD = { code: "hyderabad", name: "Hyderabad", state: "Telangana", dca_centre: "Hyderabad", mandi_district: "Hyderabad" };

Deno.test("dates as the sources write them", () => {
  assertEquals([isoDate("15/11/2026"), isoDate("14-11-2026"), isoDate("2026-11-15T00:00:00Z"), isoDate("5-Nov-2026"), isoDate("soon")],
               ["2026-11-15", "2026-11-14", "2026-11-15", "2026-11-05", null]);
});

Deno.test("Agmarknet: the state and district only, Rs a quintal as paise a kg, old and new field names", () => {
  const q = parseAgmarknet(AGMARKNET, { state: "Telangana", district: "Hyderabad" }, C, MARKET_SOURCES.agmarknet.url);
  assertEquals(q.map((x) => [x.commodity, x.place, x.date, x.price, x.min, x.max]), [
    ["onion", "Bowenpally", "2026-11-15", 2400, 1800, 2800], ["onion", "Gudimalkapur", "2026-11-15", 2600, 2000, 3000], ["tomato", "Bowenpally", "2026-11-15", 1300, 1000, 1600],
  ], "Rangareddy and Andhra Pradesh left out; brinjal is not a commodity RATION matches");
  const wholeState = parseAgmarknet(AGMARKNET, { state: "telangana", district: null }, C, "u");
  assertEquals(wholeState.length, 4);
  const v = parseAgmarknet(AGMARKNET_VARIETY, { state: "Telangana", district: "Hyderabad" }, C, "u");
  assertEquals(v.map((x) => [x.commodity, x.date, x.price]), [["potato", "2026-11-14", 1900]]);
  assertEquals(parseAgmarknet({ status: "error", message: "Invalid key" }, { state: "Telangana", district: null }, C, "u"), []);
});

Deno.test("DCA retail report: the centre's row, Rs a kg as paise, the date above the table, blanks left out", () => {
  const q = parseDcaReport(DCA_HTML, "Hyderabad", C, MARKET_SOURCES.dca.url);
  const by = Object.fromEntries(q.map((x) => [x.commodity, x.price]));
  assertEquals(by, { rice: 4800, tur_dal: 15500, milk: 5800, potato: 3000, onion: 4000, tomato: 2800 }, "mustard oil is blank for Hyderabad");
  assert(q.every((x) => x.date === "2026-11-15" && x.place === "Hyderabad" && x.source === "dca"));
  assertEquals(parseDcaReport(DCA_HTML, "Lucknow", C, "u"), [], "a centre not in the report");
  assertEquals(parseDcaReport("<html>Report menu: choose a date</html>", "Hyderabad", C, "u"), [], "the menu page itself, not a report");
});

Deno.test("matching items: words in the name, none excluded, in the commodity's unit, per size", () => {
  assertEquals(commodityFor("Onion (Loose)", C)?.key, "onion");
  assertEquals(commodityFor("Spring Onion", C), null);
  assertEquals(commodityFor("Toor Dal Unpolished", C)?.key, "tur_dal");
  assertEquals(commodityFor("Potato Chips", C), null);
  const ctx = {
    store: { id: "s1", code: "RC01" }, area: HYD, commodities: C,
    items: [
      { product_id: "o1", name: "Onion (Loose)", unit_label: "500 g", size_amount: 500, size_unit: "g", price: 2500, mrp: 3000, cost: 1500 },
      { product_id: "o2", name: "Onion (Loose)", unit_label: "2 kg", size_amount: 2000, size_unit: "g", price: 9000, mrp: 10000, cost: null },
      { product_id: "m1", name: "Toned Milk", unit_label: "500 ml", size_amount: 500, size_unit: "ml", price: 2800, mrp: 3000, cost: null },
      { product_id: "t1", name: "Tomato", unit_label: "1 pc", size_amount: 1, size_unit: "piece", price: 1000, mrp: 1200, cost: null },
      { product_id: "x1", name: "Jackfruit (Loose)", unit_label: "1 kg", size_amount: 1000, size_unit: "g", price: 6000, mrp: 7000, cost: null },
    ],
  };
  const quotes = [...parseDcaReport(DCA_HTML, "Hyderabad", C, "https://dca"), ...parseAgmarknet(AGMARKNET, { state: "Telangana", district: "Hyderabad" }, C, "https://ag")];
  const r = marketLines(ctx, quotes);
  assertEquals(r.lines.map((l) => [l.product_id, l.price, l.source, l.source_date]), [
    ["o1", 2000, "DCA retail price, Hyderabad", "2026-11-15"], ["o2", 8000, "DCA retail price, Hyderabad", "2026-11-15"], ["m1", 2900, "DCA retail price, Hyderabad", "2026-11-15"],
  ]);
  assertStringIncludes(r.lines[0].reasons[0].text, "Rs 40 a kg, so Rs 20 for 500 g");
  assertStringIncludes(r.lines[0].reasons[1].text, "Mandi (wholesale) in Hyderabad on 2026-11-15: Rs 25 a kg (middle of 2 market prices)");
  assertStringIncludes(r.lines[0].reasons[2].text, "Your cost Rs 15");
  assertEquals(r.unmatched, ["Tomato 1 pc"], "a tomato sold by the piece cannot take a price a kg");
  // Mandi rates alone never make a selling price (wholesale).
  const mandiOnly = marketLines(ctx, parseAgmarknet(AGMARKNET, { state: "Telangana", district: "Hyderabad" }, C, "u"));
  assertEquals(mandiOnly.lines, []);
  assertEquals(mandiOnly.matched.length, 3);
});

const ctxFor = (area: Record<string, unknown> | null) => ({
  store: { id: "s1", code: "RC01" }, area, commodities: C,
  items: [{ product_id: "o1", name: "Onion", unit_label: "1 kg", size_amount: 1000, size_unit: "g", price: 4500, mrp: 5000, cost: 3000 }],
});
const call = (ctx: unknown) => <T>(fn: string) => fn === "ai_market_price_context" ? Promise.resolve(ctx as T) : Promise.reject(new Error(`permission denied for function ${fn}`));

Deno.test("the handler: both sources fetched server-side, lines stored for an admin to decide", async () => {
  const urls: string[] = [];
  const fetcher = (url: string) => {
    urls.push(url);
    if (url.startsWith(MARKET_SOURCES.dca.url)) return Promise.resolve(new Response(DCA_HTML, { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify(AGMARKNET), { status: 200, headers: { "content-type": "application/json" } }));
  };
  const out = await marketPrices({ call: call(ctxFor(HYD)), body: { store_id: "s1" }, fetcher, apiKey: "k" });
  assertEquals([out.feature, out.subjectType, out.subjectId, out.keep, out.provider], ["market_prices", "price_suggestions", "s1", true, null]);
  const o = out.output as Record<string, unknown>;
  assertEquals(o.price_area, "hyderabad");
  assertEquals((o.price_lines as { price: number }[]).map((l) => l.price), [4000]);
  assertEquals((o.quotes as unknown[]).length, 9);
  assert(urls[1].includes("api-key=k") && urls[1].includes("filters%5Bstate.keyword%5D=Telangana") && urls[1].includes("filters%5Bdistrict%5D=Hyderabad"));
});

Deno.test("the handler: unreachable sites fail gracefully; no key skips the mandi", async () => {
  const down = () => Promise.reject(new TypeError("error sending request: connection refused"));
  const e = await assertRejects(() => marketPrices({ call: call(ctxFor(HYD)), body: { store_id: "s1" }, fetcher: down, apiKey: "k" }), HttpError);
  assertEquals([e.status, e.message], [503, UNREACHABLE]);
  const blocked = () => Promise.resolve(new Response("Forbidden", { status: 403 }));
  await assertRejects(() => marketPrices({ call: call(ctxFor(HYD)), body: { store_id: "s1" }, fetcher: blocked, apiKey: null }), HttpError, UNREACHABLE);
  const dcaOnly = (url: string) => Promise.resolve(url.startsWith(MARKET_SOURCES.dca.url) ? new Response(DCA_HTML) : new Response("no", { status: 500 }));
  const r = await fetchQuotes(ctxFor(HYD), dcaOnly, null);
  assertEquals(r.sources.map((s) => [s.ok, s.quotes]), [[true, 6], [false, 0]]);
  assertStringIncludes(r.sources[1].error ?? "", "DATA_GOV_IN_API_KEY");
  await assertRejects(() => marketPrices({ call: call(ctxFor(null)), body: { store_id: "s1" }, fetcher: dcaOnly, apiKey: null }), HttpError);
  await assertRejects(() => marketPrices({ call: call(ctxFor(HYD)), body: {}, fetcher: dcaOnly, apiKey: null }), HttpError);
});
