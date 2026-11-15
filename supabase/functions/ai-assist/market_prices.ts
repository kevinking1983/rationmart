/**
 * Market prices (feature market_prices): Inventory's "Market prices" button for one store. Fetches
 * today's government-published rates for the store's price area, server-side:
 *   - the Department of Consumer Affairs Price Monitoring Cell's daily retail prices per centre
 *     (DCA: rice, atta, dals, sugar, milk, oils, gur, tea, salt, potato, onion, tomato);
 *   - Agmarknet mandi prices through data.gov.in (wholesale, per quintal), for the area's state and
 *     district. data.gov.in gives a free API key: DATA_GOV_IN_API_KEY in the system's settings file.
 * The rates are matched to the store's loose and unbranded items per size (a 500 g pack at Rs 40 a
 * kg is Rs 20) and become price suggestions within the guard limits; branded items never get one
 * (their selling prices come only from the price review). The mandi rate is wholesale, so it is a
 * reason beside the retail rate, never a selling price by itself. Nothing is applied: the lines are
 * stored (ai_recommendations, then price_suggestions) for an admin to accept, edit or reject. No AI
 * model is used. Fetch and parsing are tested against saved sample responses (market_prices_test.ts).
 */
import { HttpError } from "../_shared/http.ts";
import { num, type Row, rs } from "./admin_rules.ts";
import type { Call, Outcome } from "./shopping.ts";
import type { Json } from "./util.ts";

/**
 * Where the rates come from: the one place to change them. Neither host could be reached from the
 * place this was built, so both addresses are as published by the government and unverified here
 * (see RUNBOOK "Market prices"). DCA_REPORT_URL must return the daily retail price report as an HTML
 * table (centres down, commodities across); the report menu page itself needs a form, so set the
 * address of the report the menu opens.
 */
export const MARKET_SOURCES = {
  dca: {
    name: "DCA retail price",
    url: "https://fcainfoweb.nic.in/reports/report_menu_web.aspx",
  },
  agmarknet: {
    name: "Agmarknet mandi price",
    // data.gov.in resource "Current Daily Price of Various Commodities from Various Markets (Mandi)".
    url: "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070",
    stateFilter: "filters[state.keyword]",
    districtFilter: "filters[district]",
  },
} as const;
export const FETCH_TIMEOUT_MS = 15_000;
export const UNREACHABLE = "Couldn't reach the government price site, try later";

export type Quote = {
  source: "dca" | "agmarknet"; commodity: string; name: string; place: string; date: string;
  /** Paise per kg or litre: the retail price (DCA) or the modal price (mandi). */
  price: number; min?: number | null; max?: number | null; source_url: string;
};
export type Commodity = { key: string; label: string; per: "kg" | "litre"; dca_names: string[]; mandi_names: string[]; words: string[]; exclude_words: string[] };
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, " ").trim();
/** "15/11/2026", "15-11-2026", "2026-11-15", "15-Nov-2026" as 2026-11-15; null when not a date. */
export const isoDate = (s: unknown): string | null => {
  const t = String(s ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{4})$/.exec(t);
  if (m) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].toLowerCase());
    if (month >= 0) return `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
};
const commodityByName = (commodities: Commodity[], which: "dca_names" | "mandi_names", name: string) =>
  commodities.find((c) => c[which].some((n) => norm(n) === norm(name)));

// ---------------------------------------------------------------------------------------------
// Agmarknet through data.gov.in (JSON). Older and newer field names are both read: state or State,
// modal_price or Modal_x0020_Price. Rs a quintal is paise a kg (Rs x / 100 kg = x paise a kg).
// ---------------------------------------------------------------------------------------------
export const parseAgmarknet = (body: unknown, area: { state: string; district: string | null }, commodities: Commodity[], url: string): Quote[] => {
  const records = Array.isArray((body as Row)?.records) ? ((body as Row).records as Row[]) : [];
  const field = (r: Row, ...names: string[]) => {
    for (const k of Object.keys(r)) if (names.includes(k.toLowerCase().replace(/_x0020_/g, "_"))) return r[k];
    return undefined;
  };
  const out: Quote[] = [];
  for (const r of records) {
    if (norm(field(r, "state")) !== norm(area.state)) continue;
    if (area.district && norm(field(r, "district")) !== norm(area.district)) continue;
    const name = String(field(r, "commodity") ?? "");
    const c = commodityByName(commodities, "mandi_names", name);
    const date = isoDate(field(r, "arrival_date"));
    const modal = num(field(r, "modal_price"));
    if (!c || !date || modal <= 0) continue;
    out.push({
      source: "agmarknet", commodity: c.key, name, place: String(field(r, "market") ?? ""), date, price: Math.round(modal),
      min: num(field(r, "min_price")) || null, max: num(field(r, "max_price")) || null, source_url: url,
    });
  }
  return out;
};

// ---------------------------------------------------------------------------------------------
// The DCA daily retail price report (HTML): a table with a header row of commodities and a row per
// centre, prices in Rs a kg (milk a litre); the date written above it ("as on 15/11/2026").
// ---------------------------------------------------------------------------------------------
const cellText = (html: string) => html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

export const parseDcaReport = (html: string, centre: string, commodities: Commodity[], url: string): Quote[] => {
  const dateText = /(?:as on|dated?|for)\s*:?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{1,2}[ -][A-Za-z]{3,9}[ -]\d{4})/i.exec(cellText(html));
  const date = dateText ? isoDate(dateText[1]) : null;
  if (!date) return [];
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => cellText(c[1])));
  // The header: the row with the most commodity names in it.
  let header: string[] = [];
  let best = 0;
  for (const r of rows) {
    const known = r.filter((h) => commodityByName(commodities, "dca_names", h)).length;
    if (known > best) (best = known, header = r);
  }
  if (!best) return [];
  const row = rows.find((r) => r.some((c, i) => i < 2 && norm(c) === norm(centre)));
  if (!row) return [];
  // A row may carry fewer cells than the header (a merged state cell above): align from the right.
  const shift = header.length - row.length;
  const out: Quote[] = [];
  header.forEach((h, i) => {
    const c = commodityByName(commodities, "dca_names", h);
    const v = row[i - shift];
    const rupees = v === undefined ? NaN : Number(v.replace(/,/g, ""));
    if (!c || !(rupees > 0)) return;
    out.push({ source: "dca", commodity: c.key, name: h, place: centre, date, price: Math.round(rupees * 100), source_url: url });
  });
  return out;
};

// ---------------------------------------------------------------------------------------------
// Matching: an item matches a commodity by a word in its name (and none of the excluded words), in
// the commodity's unit (grams for a kg, millilitres for a litre).
// ---------------------------------------------------------------------------------------------
export const commodityFor = (name: string, commodities: Commodity[]): Commodity | null => {
  const words = new Set(norm(name).split(" "));
  return commodities.find((c) => c.words.some((w) => words.has(w)) && !c.exclude_words.some((w) => words.has(w))) ?? null;
};

export type MarketLine = { store_id: string; product_id: string; price: number; source: string; source_url: string; source_date: string; reasons: { kind: string; text: string }[] };

/** Price lines: the latest DCA retail rate for each matched item, per size; the mandi rate beside it as a reason. */
export const marketLines = (ctx: Row, quotes: Quote[]): { lines: MarketLine[]; matched: Row[]; unmatched: string[] } => {
  const commodities = (ctx.commodities ?? []) as Commodity[];
  const store = (ctx.store ?? {}) as Row;
  const area = (ctx.area ?? {}) as Row;
  const latest = (source: Quote["source"], key: string) => {
    const list = quotes.filter((q) => q.source === source && q.commodity === key);
    if (!list.length) return null;
    const day = list.map((q) => q.date).sort().at(-1)!;
    const prices = list.filter((q) => q.date === day).map((q) => q.price).sort((a, b) => a - b);
    const mid = Math.floor(prices.length / 2);
    return { date: day, price: prices.length % 2 ? prices[mid] : Math.round((prices[mid - 1] + prices[mid]) / 2), markets: prices.length, place: list.find((q) => q.date === day)!.place, url: list[0].source_url };
  };
  const lines: MarketLine[] = [];
  const matched: Row[] = [];
  const unmatched: string[] = [];
  for (const item of (Array.isArray(ctx.items) ? ctx.items : []) as Row[]) {
    const c = commodityFor(String(item.name), commodities);
    if (!c) continue;
    const want = c.per === "kg" ? "g" : "ml";
    const size = num(item.size_amount);
    if (item.size_unit !== want || size <= 0) {
      unmatched.push(`${item.name} ${item.unit_label ?? ""}`.trim());
      continue;
    }
    const retail = latest("dca", c.key);
    const mandi = latest("agmarknet", c.key);
    const forSize = (perUnit: number) => Math.round((perUnit * size) / 1000);
    matched.push({ product_id: item.product_id, name: item.name, unit_label: item.unit_label, commodity: c.label, price: num(item.price),
                   retail: retail ? { ...retail, for_size: forSize(retail.price) } : null, mandi: mandi ? { ...mandi, for_size: forSize(mandi.price) } : null });
    if (!retail) continue;
    const price = forSize(retail.price);
    const reasons = [{ kind: "market", text: `Government retail price in ${area.dca_centre ?? area.name} on ${retail.date}: ${rs(retail.price)} a ${c.per}, so ${rs(price)} for ${item.unit_label}.` }];
    if (mandi) reasons.push({ kind: "market", text: `Mandi (wholesale) in ${area.mandi_district ?? area.state} on ${mandi.date}: ${rs(mandi.price)} a ${c.per} (middle of ${mandi.markets} market price${mandi.markets === 1 ? "" : "s"}).` });
    if (item.cost !== null && item.cost !== undefined) reasons.push({ kind: "cost", text: `Your cost ${rs(item.cost)}.` });
    lines.push({
      store_id: String(store.id), product_id: String(item.product_id), price, source: `${MARKET_SOURCES.dca.name}, ${area.dca_centre ?? area.name}`,
      source_url: retail.url, source_date: retail.date, reasons,
    });
  }
  return { lines, matched, unmatched };
};

// ---------------------------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------------------------
type Fetched = { name: string; url: string; ok: boolean; error: string | null; quotes: number; date: string | null };

const timed = async (fetcher: Fetcher, url: string, init: RequestInit = {}): Promise<Response> => {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const res = await fetcher(url, { ...init, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
};

export const fetchQuotes = async (ctx: Row, fetcher: Fetcher, apiKey: string | null): Promise<{ quotes: Quote[]; sources: Fetched[] }> => {
  const area = (ctx.area ?? {}) as Row;
  const commodities = (ctx.commodities ?? []) as Commodity[];
  const sources: Fetched[] = [];
  const quotes: Quote[] = [];
  // DCA retail prices for the area's centre.
  const dcaUrl = MARKET_SOURCES.dca.url;
  if (area.dca_centre) {
    try {
      const html = await (await timed(fetcher, dcaUrl)).text();
      const q = parseDcaReport(html, String(area.dca_centre), commodities, dcaUrl);
      quotes.push(...q);
      sources.push({ name: MARKET_SOURCES.dca.name, url: dcaUrl, ok: q.length > 0, error: q.length ? null : `No retail prices for ${area.dca_centre} in the report`, quotes: q.length, date: q[0]?.date ?? null });
    } catch (e) {
      sources.push({ name: MARKET_SOURCES.dca.name, url: dcaUrl, ok: false, error: e instanceof Error ? e.message : String(e), quotes: 0, date: null });
    }
  } else {
    sources.push({ name: MARKET_SOURCES.dca.name, url: dcaUrl, ok: false, error: "No DCA centre set for this price area (Settings > Price areas)", quotes: 0, date: null });
  }
  // Agmarknet mandi prices for the state (and district).
  const ag = MARKET_SOURCES.agmarknet;
  if (apiKey) {
    const params = new URLSearchParams({ "api-key": apiKey, format: "json", limit: "1000", [ag.stateFilter]: String(area.state ?? "") });
    if (area.mandi_district) params.set(ag.districtFilter, String(area.mandi_district));
    try {
      const body = await (await timed(fetcher, `${ag.url}?${params}`)).json();
      const q = parseAgmarknet(body, { state: String(area.state ?? ""), district: (area.mandi_district as string | null) ?? null }, commodities, ag.url);
      quotes.push(...q);
      sources.push({ name: ag.name, url: ag.url, ok: true, error: q.length ? null : "No matching mandi prices today", quotes: q.length, date: q.map((x) => x.date).sort().at(-1) ?? null });
    } catch (e) {
      sources.push({ name: ag.name, url: ag.url, ok: false, error: e instanceof Error ? e.message : String(e), quotes: 0, date: null });
    }
  } else {
    sources.push({ name: ag.name, url: ag.url, ok: false, error: "No data.gov.in key (DATA_GOV_IN_API_KEY in the settings file)", quotes: 0, date: null });
  }
  return { quotes, sources };
};

export const marketPrices = async (opts: { call: Call; body: Json; fetcher: Fetcher; apiKey: string | null }): Promise<Outcome> => {
  const storeId = String(opts.body.store_id ?? "");
  if (!storeId) throw new HttpError(400, "BAD_REQUEST");
  const ctx = await opts.call<Row>("ai_market_price_context", { p_store_id: storeId });
  const area = (ctx.area ?? null) as Row | null;
  if (!area) throw new HttpError(400, "NO_PRICE_AREA", "This store has no price area. Set one in Inventory > Prices.");
  const { quotes, sources } = await fetchQuotes(ctx, opts.fetcher, opts.apiKey);
  if (!quotes.length && sources.every((s) => !s.ok)) throw new HttpError(503, "MARKET_UNREACHABLE", UNREACHABLE);
  const { lines, matched, unmatched } = marketLines(ctx, quotes);
  return {
    feature: "market_prices",
    subjectType: "price_suggestions",
    subjectId: storeId,
    inputSummary: { store: (ctx.store as Row)?.code ?? null, price_area: area.code ?? null, items: ((ctx.items as unknown[]) ?? []).length } as Json,
    output: { store_id: storeId, price_area: area.code, area_name: area.name, sources, quotes, matched, unmatched, price_lines: lines } as unknown as Json,
    provider: null,
    attempts: [],
    keep: true,
  };
};
