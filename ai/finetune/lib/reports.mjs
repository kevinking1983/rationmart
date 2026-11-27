/**
 * Made-up report data in the exact shapes RATION's report functions return (admin_margin_report,
 * admin_stock_health, admin_unmet_demand, admin_control_room: migrations 0035, 0049 and 0052), with
 * PostgreSQL's jsonb key order, real catalogue product names and Hyderabad locations. Used by the
 * two Ask-your-data features: the plan (which reports answer a question) and the answer from the
 * reports' summaries (digests.ts). No real figures: everything is generated.
 */
import { orderNumber, poNumber, ticketNumber } from "./numbers.mjs";
import { CATALOGUE, jsonbOrder, reportFor } from "./production.mjs";

export const STORES = [
  ["Kukatpally", "KPY"], ["Madhapur", "MDP"], ["Gachibowli", "GCB"], ["Ameerpet", "AMP"], ["Kondapur", "KDP"], ["Miyapur", "MYP"], ["Secunderabad", "SEC"], ["Dilsukhnagar", "DSN"], ["Uppal", "UPL"], ["Manikonda", "MKD"],
].map(([area, code]) => ({ name: `RATION ${area}`, code, area }));
const GODOWN = { name: "RATION Godown Shamshabad", code: "GDS", area: "Shamshabad" };

const uuid = (r) => {
  const h = () => r.int(0, 15).toString(16);
  const s = (n) => Array.from({ length: n }, h).join("");
  return `${s(8)}-${s(4)}-4${s(3)}-${["8", "9", "a", "b"][r.int(0, 3)]}${s(3)}-${s(12)}`;
};
const itemCode = (r) => `${r.pick(["GK", "SD", "BP", "HE"])}${String(r.int(1, 12)).padStart(2, "0")}-${String(r.int(1, 400)).padStart(4, "0")}`;
const FOOD = CATALOGUE.filter((p) => p.price >= 1500 && p.price <= 60000 && /^(atta|oil|dairy|vegetables|fruits|bakery|snacks|masala|dry|chicken|drinks|tea|instant|sauces|breakfast|sweets)/.test(p.category));
const products = (r, n) => r.sample(FOOD.length > 50 ? FOOD : CATALOGUE, n).map((p) => ({ product_id: uuid(r), name: p.name, item_code: itemCode(r), unit: p.unit, price: p.price }));

/** Dates as YYYY-MM-DD, and days around a date. */
export const day = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d, n) => day(Date.parse(d) + n * 86400_000);
export const nice = (d) => {
  const x = new Date(Date.parse(d));
  return `${x.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][x.getUTCMonth()]}`;
};

/** The locations a report covers this time (2 to 5 dark stores, sometimes the godown). */
export const pickStores = (r) => {
  const s = r.sample(STORES, r.int(2, 5));
  if (r.chance(0.2)) s.push(GODOWN);
  return s.map((x) => ({ ...x, store_id: uuid(r), kind: x === GODOWN ? "godown" : "dark_store" }));
};

/** admin_margin_report for from..to. empty: no delivered orders. */
export const marginData = (r, stores, from, to, { empty = false, uncosted = false } = {}) => {
  const rows = empty
    ? []
    : stores
        .map((s, i) => {
          const orders = r.int(20, 900);
          const avg = r.int(250, 900) * 100;
          const itemSales = Math.round((orders * avg) / 100) * 100 + r.int(0, 99) * 100;
          const noCost = uncosted && i === stores.length - 1;
          const coverage = noCost ? 0 : r.int(60, 100);
          const costed = Math.round((itemSales * coverage) / 100);
          const marginPct = noCost ? null : r.int(80, 320) / 10;
          const cogs = Math.round(costed * (1 - (marginPct ?? 0) / 100));
          const fees = orders * r.pick([0, 1000, 1500, 2000]);
          const discounts = r.int(0, 30) * 1000;
          return {
            store_id: s.store_id, name: s.name, code: s.code, kind: s.kind, orders,
            item_sales: itemSales, cogs, gross_margin: costed - cogs,
            margin_pct: costed > 0 ? Math.round(((costed - cogs) * 1000) / costed) / 10 : null,
            cost_coverage_pct: itemSales > 0 ? Math.round((costed * 1000) / itemSales) / 10 : null,
            fees, tips: r.int(0, 40) * 500, discounts, refunds: r.int(0, 20) * 1000, write_offs: r.int(0, 30) * 500,
            avg_order: Math.round((itemSales + fees - discounts) / orders),
          };
        })
        .sort((a, b) => b.item_sales - a.item_sales);
  const items = empty ? [] : products(r, r.int(4, 8)).map((p) => {
    const units = r.int(5, 400);
    const sales = units * p.price;
    const pct = r.int(-50, 350) / 10;
    const margin = Math.round((sales * pct) / 100);
    return { product_id: p.product_id, name: p.name, item_code: p.item_code, units, sales, margin, margin_pct: Math.round((margin * 1000) / sales) / 10 };
  });
  return jsonbOrder({
    from, to, stores: rows,
    top_items: [...items].sort((a, b) => b.margin - a.margin).slice(0, 5),
    bottom_items: [...items].sort((a, b) => a.margin - b.margin).slice(0, 5),
  });
};

const WASTE_REASONS = ["Damaged", "Expired or blocked batch", "Lost in delivery", "Stock lost"];

/** admin_stock_health for the last `days` days. */
export const stockData = (r, stores, days, { nothingOut = false, noWaste = false } = {}) => {
  const avail = stores.filter((s) => s.kind !== "godown" || r.chance(0.5)).map((s) => {
    const listed = r.int(300, 1400);
    const inStock = listed - r.int(5, Math.round(listed * 0.2));
    return { store_id: s.store_id, name: s.name, listed, in_stock: inStock, pct: Math.round((inStock * 1000) / listed) / 10 };
  }).sort((a, b) => (a.name < b.name ? -1 : 1));
  const out = nothingOut ? [] : products(r, r.int(2, 6)).map((p) => ({ store: r.pick(stores).name, product_id: p.product_id, name: p.name, item_code: p.item_code, hours: r.int(10, Math.min(days, 30) * 240) / 10, out_now: r.chance(0.3) }))
    .sort((a, b) => b.hours - a.hours);
  const waste = noWaste ? [] : r.sample(WASTE_REASONS, r.int(1, 3)).map((reason) => ({ reason, units: r.int(2, 120), value: r.int(5, 900) * 100 })).sort((a, b) => b.value - a.value);
  const wasteItems = noWaste ? [] : products(r, r.int(1, 4)).map((p) => ({ name: p.name, item_code: p.item_code, units: r.int(1, 40), value: r.int(2, 300) * 100 })).sort((a, b) => b.value - a.value);
  return jsonbOrder({ availability: avail, hours_out: out, waste_by_reason: waste, waste_items: wasteItems });
};

const SEARCH_WORDS = ["oat milk", "quinoa", "kombucha", "avocado", "tofu", "almond butter", "greek yogurt", "sourdough bread", "ragi flour", "jowar atta", "sugar free biscuits", "baby diapers", "cat food", "brown eggs", "a2 milk", "peanut butter", "olive oil", "millet noodles", "coconut water", "paneer tikka", "hing", "kasuri methi"];

/** admin_unmet_demand for the last `days` days. */
export const demandData = (r, stores, days, today, { quiet = false } = {}) => {
  const searches = quiet ? [] : r.sample(SEARCH_WORDS, r.int(2, 6)).map((q) => {
    const times = r.int(2, 80);
    return { query: q, times, people: r.int(1, times), no_results: r.int(0, times), last_at: `${addDays(today, -r.int(0, Math.min(days, 6)))}T${String(r.int(2, 17)).padStart(2, "0")}:${String(r.int(0, 59)).padStart(2, "0")}:00+00:00` };
  }).sort((a, b) => b.times - a.times);
  const items = quiet ? [] : products(r, r.int(1, 5)).map((p) => {
    const s = r.pick(stores);
    const views = r.int(1, 60);
    return { store_id: s.store_id, store: s.name, product_id: p.product_id, item_code: p.item_code, name: p.name, unit_label: p.unit, views_while_out: views, people: r.int(1, views), hours_out: r.int(0, 900) / 10, out_now: r.chance(0.4) };
  }).sort((a, b) => b.views_while_out - a.views_while_out);
  const started = r.int(10, 900);
  return jsonbOrder({
    days,
    searches: searches.map(jsonbOrder),
    items,
    checkouts: { started, ordered: r.int(Math.round(started * 0.4), started) },
    checkout_errors: r.chance(0.4) ? [{ code: r.pick(["PAYMENT_FAILED", "OUT_OF_STOCK", "SLOT_FULL"]), times: r.int(1, 20) }] : [],
    waitlist: r.int(0, 40),
  });
};

const CONTROL = [
  ["late_orders", "Orders late or about to be late", (r) => `#${orderNumber(r)} · ${r.pick(["packing", "ready", "out_for_delivery"])} · late by ${r.int(1, 30)} min`, "/orders/"],
  ["no_riders", "Open 10-minute orders but no rider online", (r, s) => `${r.pick(s).name} · ${r.int(1, 6)} open order(s)`, "/orders"],
  ["wanted_out", "Out of stock and customers looked for it today", (r) => `${r.pick(FOOD).name} · ${r.pick(STORES).name} · ${r.int(1, 30)} view(s)`, "/reports/unmet-demand"],
  ["expiring", "Batches expiring within 2 days", (r) => `${r.pick(FOOD).name} · ${r.int(1, 40)} left · ${r.int(1, 28)} Nov`, "/stock/batches"],
  ["approvals", "Waiting for an admin's approval", () => "Refunds and order changes", "/support/approvals"],
  ["tickets_overdue", "Support tickets past their first-response time", (r) => ticketNumber(r), "/support/"],
  ["po_overdue", "Purchase orders overdue", (r) => `${poNumber(r, "2610")} · ${r.pick(["Sri Balaji Traders", "Deccan Wholesale", "Ganesh Agencies"])} · expected ${r.int(1, 28)} Oct`, "/buying/orders"],
];

/** admin_control_room now. allClear: nothing needs a person. */
export const controlData = (r, stores, todayMs, { allClear = false } = {}) => {
  const items = allClear ? [] : r.sample(CONTROL, r.int(1, 4)).map(([kind, title, label, href]) => {
    const count = r.int(1, 9);
    return { kind, title, count, examples: Array.from({ length: Math.min(count, 3) }, () => ({ label: label(r, stores), href: href.endsWith("/") ? `${href}${uuid(r)}` : href })) };
  });
  return jsonbOrder({ at: new Date(todayMs + r.int(4, 16) * 3600_000).toISOString().replace("Z", "+00:00"), items });
};

export { reportFor };
