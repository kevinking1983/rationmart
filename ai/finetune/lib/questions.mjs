/**
 * Managers' questions for Ask your data, shared by its two requests: the plan (which fixed reports
 * answer the question, with dates or days; features/ask_data.mjs) and the answer from the reports
 * (features/report_digest.mjs). Each question comes with the plan production should get, and a
 * builder that makes the reports' data and the answer that uses only the reports' figures.
 */
import { readFunctions } from "./admin_world.mjs";
import { whenOf } from "./admin_summaries.mjs";
import { adminIntents, clampDays, fetchFigureReport, FIGURE_REPORTS, figureSlots, isDay, names, reportFor } from "./production.mjs";
import { addDays, controlData, day, demandData, marginData, pickStores, stockData } from "./reports.mjs";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const rs = (paise) => `Rs ${Math.round(Number(paise) / 100).toLocaleString("en-IN")}`;
const rsRupees = (rupees) => `Rs ${Number(rupees).toLocaleString("en-IN")}`;

// ---------------------------------------------------------------------------------------------
// Periods as managers say them, and the dates or days production should use
// ---------------------------------------------------------------------------------------------

/** A date range: { say: {en, hi, te}, from, to } or none (the report's default: the last 30 days). */
const datePeriod = (r, today, split) => {
  const [y, m, d] = today.split("-").map(Number);
  const first = `${today.slice(0, 8)}01`;
  const prevLast = addDays(first, -1);
  const prevFirst = `${prevLast.slice(0, 8)}01`;
  const opts = [
    ["this_month", { en: "this month", hi: "is mahine", te: "ee nela" }, first, today],
    ["last_month", { en: "last month", hi: "pichle mahine", te: "poyina nela" }, prevFirst, prevLast],
    ["last_7", { en: r.pick(["in the last 7 days", "over the past 7 days"]), hi: "pichle 7 din mein", te: "gatha 7 rojullo" }, addDays(today, -6), today],
    ["last_30", { en: "in the last 30 days", hi: "pichle 30 din mein", te: "gatha 30 rojullo" }, addDays(today, -29), today],
    ["yesterday", { en: "yesterday", hi: "kal", te: "ninna" }, addDays(today, -1), addDays(today, -1)],
    ["today", { en: "today", hi: "aaj", te: "ivala" }, today, today],
  ];
  if (m > 2) {
    const mm = r.int(1, m - 1);
    const last = addDays(`${y}-${String(mm + 1).padStart(2, "0")}-01`, -1);
    opts.push(["named_month", { en: `in ${MONTHS[mm - 1]}`, hi: `${MONTHS[mm - 1]} mein`, te: `${MONTHS[mm - 1]} lo` }, `${y}-${String(mm).padStart(2, "0")}-01`, last]);
    const a = r.int(1, 10);
    const b = r.int(a + 5, 28);
    opts.push(["range", { en: `from ${a} to ${b} ${MONTHS[mm - 1]}`, hi: `${a} se ${b} ${MONTHS[mm - 1]} tak`, te: `${MONTHS[mm - 1]} ${a} nundi ${b} varaku` }, `${y}-${String(mm).padStart(2, "0")}-${String(a).padStart(2, "0")}`, `${y}-${String(mm).padStart(2, "0")}-${String(b).padStart(2, "0")}`]);
  }
  if (d === 1) opts.splice(0, 1);
  if (r.chance(0.12)) return { key: "none", say: { en: "", hi: "", te: "" }, from: null, to: null };
  const [key, say, from, to] = r.pick(opts);
  return { key, say, from, to };
};

/** A number of days: { say, days } or none (production uses 30). */
const daysPeriod = (r) => {
  if (r.chance(0.15)) return { key: "none", say: { en: "", hi: "", te: "" }, days: null };
  const n = r.pick([3, 7, 14, 30, 60, 90]);
  return r.weighted([
    [{ key: `last_${n}`, say: { en: r.pick([`in the last ${n} days`, `over the last ${n} days`]), hi: `pichle ${n} din mein`, te: `gatha ${n} rojullo` }, days: n }, 6],
    [{ key: "this_week", say: { en: r.pick(["this week", "in the past week"]), hi: "is hafte", te: "ee vaaram" }, days: 7 }, 2],
    [{ key: "today", say: { en: "today", hi: "aaj", te: "ivala" }, days: 1 }, 1],
  ]);
};

/** Days ahead for expiring batches: { say, days } or none (production then uses 7). */
const expiryPeriod = (r) => {
  if (r.chance(0.2)) return { key: "none", say: { en: "", hi: "", te: "" }, days: null };
  const n = r.pick([2, 3, 5, 7, 10, 14, 30]);
  return { key: `next_${n}`, say: { en: r.pick([`in the next ${n} days`, `within ${n} days`]), hi: `agle ${n} din mein`, te: `vachhe ${n} rojullo` }, days: n };
};

// ---------------------------------------------------------------------------------------------
// Question types: phrasings (with {p} for the period, {s} for a location), the reports, and the answer
// ---------------------------------------------------------------------------------------------

const join = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const f = (label, value, report) => ({ label, value, report });
const pl = (n, one, many) => (String(n) === "1" ? one : many);
const rupeesOf = (v) => Number(String(v).replace(/[^\d]/g, ""));
/** A figure of a report made from the admin assistant's figures (ask_data.ts: { meaning, figures, tables }). */
const fig = (report, label) => report.figures.find((x) => x.label === label)?.value ?? null;

/** The location with the highest sales, from the margin report. */
const topStoreMargin = ({ margin }) => {
  const s = margin.data.stores;
  if (!s.length) return { answer: `There were no delivered orders between ${margin.from} and ${margin.to}, so there are no sales by location to compare.`, figures: [], key: [] };
  const t = s[0];
  return { answer: `${t.name} had the highest sales between ${margin.from} and ${margin.to}: ${rs(t.item_sales)} from ${t.orders} orders.`, figures: [f(`${t.name} sales`, rs(t.item_sales), "margin_report"), f(`${t.name} orders`, String(t.orders), "margin_report")], key: [Math.round(t.item_sales / 100)] };
};

const TYPES = {
  top_store: {
    w: 4, reports: ["sales"], also: { sales: ["margin_report"] }, period: "dates",
    say: { en: ["Which location had the highest sales {p}?", "Which store sold the most {p}?", "Where did we sell the most {p}?", "Top store by sales {p}?"], hi: ["{p} sabse zyada sales kis store ki thi?", "{p} kaunsa store sabse aage tha?"], te: ["{p} ekkuva sales e store lo vachayi?", "{p} e store ekkuva ammindi?"] },
    answer: ({ sales, label }) => {
      const most = sales.meaning.match(/Most sales: (.+?) \((Rs [\d,]+)\)\./);
      if (/^No orders/.test(sales.meaning)) return { answer: `There were no orders ${whenOf(label)}, so no location to compare.`, figures: [], key: [] };
      if (most) return { answer: `${most[1]} had the highest sales ${whenOf(label)}: ${most[2]}.`, figures: [f(`${most[1]} sales`, most[2], "sales")], key: [rupeesOf(most[2])] };
      const code = sales.tables[0].rows[0][0];
      const total = fig(sales, "Sales");
      return { answer: `Only ${code} had orders ${whenOf(label)}, with sales of ${total}.`, figures: [f("Sales", total, "sales")], key: [rupeesOf(total)] };
    },
  },
  margin_all: {
    w: 4, reports: ["margin_report"], period: "dates", uncosted: 0.3,
    say: { en: ["What was our gross margin {p}?", "How much margin did each store make {p}?", "Show me margins by location {p}"], hi: ["{p} har store ka margin kitna tha?", "{p} gross margin kitna raha?"], te: ["{p} prathi store margin entha?", "{p} gross margin entha vachindi?"] },
    answer: ({ margin }) => {
      const s = margin.data.stores;
      if (!s.length) return { answer: `There were no delivered orders between ${margin.from} and ${margin.to}, so there is no margin to report.`, figures: [], key: [] };
      const costed = s.filter((x) => x.margin_pct !== null);
      const none = s.filter((x) => x.margin_pct === null);
      const parts = costed.map((x) => `${x.name} ${rs(x.gross_margin)} (${x.margin_pct}%)`);
      return {
        answer: costed.length ? `Gross margin between ${margin.from} and ${margin.to}: ${parts.join("; ")}.` : `No location has purchase costs recorded between ${margin.from} and ${margin.to}, so margins cannot be given.`,
        figures: costed.flatMap((x) => [f(`${x.name} gross margin`, rs(x.gross_margin), "margin_report"), f(`${x.name} margin %`, `${x.margin_pct}%`, "margin_report")]),
        caveats: none.length ? `No purchase costs are recorded for ${join(none.map((x) => x.name))}, so its margin is unknown.` : null,
        key: costed.slice(0, 1).map((x) => Math.round(x.gross_margin / 100)),
      };
    },
  },
  lowest_margin: {
    w: 2, reports: ["margin_report"], period: "dates",
    say: { en: ["Which store has the lowest margin {p}?", "Where is our margin percentage worst {p}?"], hi: ["{p} sabse kam margin kis store ka hai?"], te: ["{p} takkuva margin e store ki?"] },
    answer: ({ margin }) => {
      const costed = [...margin.data.stores].filter((x) => x.margin_pct !== null).sort((a, b) => a.margin_pct - b.margin_pct);
      if (!costed.length) return { answer: `No location has purchase costs recorded between ${margin.from} and ${margin.to}, so margins cannot be compared.`, figures: [], key: [] };
      const lo = costed[0];
      const hi = costed[costed.length - 1];
      return {
        answer: costed.length > 1 ? `${lo.name} has the lowest margin, ${lo.margin_pct}%, and ${hi.name} the highest, ${hi.margin_pct}%.` : `${lo.name} is the only location with costs recorded: ${lo.margin_pct}%.`,
        figures: [f(`${lo.name} margin %`, `${lo.margin_pct}%`, "margin_report"), ...(costed.length > 1 ? [f(`${hi.name} margin %`, `${hi.margin_pct}%`, "margin_report")] : [])],
        key: [lo.margin_pct],
      };
    },
  },
  top_items: {
    w: 3, reports: ["margin_report"], period: "dates",
    say: { en: ["Which items made the most margin {p}?", "What were our most profitable products {p}?", "Top items by margin {p}"], hi: ["{p} sabse zyada margin kis item pe aaya?"], te: ["{p} ekkuva margin e items ki vachindi?"] },
    answer: ({ margin }) => {
      const t = margin.data.top_items.slice(0, 3);
      if (!t.length) return { answer: `There were no delivered orders between ${margin.from} and ${margin.to}, so there are no items to rank.`, figures: [], key: [] };
      return { answer: `The items with the most margin were ${join(t.map((i) => `${i.name} (${rs(i.margin)})`))}.`, figures: t.map((i) => f(`${i.name} margin`, rs(i.margin), "margin_report")), key: [Math.round(t[0].margin / 100)] };
    },
  },
  longest_out: {
    w: 3, reports: ["stock_health"], period: "days",
    say: { en: ["What was out of stock the longest {p}?", "Which items ran out the most {p}?", "Longest stock-outs {p}?"], hi: ["{p} sabse zyada der tak kya out of stock raha?"], te: ["{p} ekkuva sepu stock lo lenivi emiti?"] },
    answer: ({ stock }) => {
      const o = stock.data.hours_out.slice(0, 3);
      if (!o.length) return { answer: `Nothing ran out of stock in the last ${stock.days} days.`, figures: [], key: [] };
      return { answer: `Longest out of stock in the last ${stock.days} days: ${o.map((h) => `${h.name} at ${h.store}, ${h.hours} hours${h.out_now ? " (out now)" : ""}`).join("; ")}.`, figures: o.map((h) => f(`${h.name} at ${h.store}`, `${h.hours} hours`, "stock_health")), key: [o[0].hours] };
    },
  },
  waste: {
    w: 3, reports: ["stock_health"], period: "days",
    say: { en: ["How much stock did we waste {p}?", "What did we throw away {p}?", "Waste {p}, by reason?"], hi: ["{p} kitna maal waste hua?", "{p} kitna saman phenkna pada?"], te: ["{p} entha stock waste ayyindi?", "{p} entha saamaanu paaresamu?"] },
    answer: ({ stock }) => {
      const w = stock.data.waste_by_reason;
      if (!w.length) return { answer: `No waste was recorded in the last ${stock.days} days.`, figures: [], key: [] };
      return { answer: `Waste in the last ${stock.days} days: ${w.map((x) => `${x.reason}: ${x.units} units, ${rs(x.value)}`).join("; ")}.`, figures: w.flatMap((x) => [f(`${x.reason} value`, rs(x.value), "stock_health"), f(`${x.reason} units`, `${x.units} units`, "stock_health")]), key: [Math.round(w[0].value / 100)] };
    },
  },
  in_stock: {
    w: 2, reports: ["stock_health"], period: "none", store: true,
    say: { en: ["How many items are in stock at {s} right now?", "What is the availability at {s}?"], hi: ["{s} mein abhi kitne items stock mein hain?"], te: ["{s} lo ippudu enni items stock lo unnayi?"] },
    answer: ({ stock, store }) => {
      const a = stock.data.availability.find((x) => x.name === store.name);
      if (!a) return { answer: `The stock report has no availability for ${store.name}.`, figures: [], key: [] };
      return { answer: `${a.name} has ${a.in_stock} of ${a.listed} listed items in stock (${a.pct}%).`, figures: [f(`${a.name} items in stock`, `${a.in_stock} of ${a.listed}`, "stock_health"), f(`${a.name} availability`, `${a.pct}%`, "stock_health")], key: [a.in_stock] };
    },
  },
  searches: {
    w: 3, reports: ["unmet_demand"], period: "days",
    say: { en: ["What are customers searching for that we don't have {p}?", "Which searches found nothing {p}?", "What do people want that we don't stock {p}?"], hi: ["{p} customers kya dhundh rahe hain jo hamare paas nahi hai?"], te: ["{p} customers vetikinavi mana daggara levu, avi emiti?"] },
    answer: ({ demand }) => {
      const s = demand.data.searches.slice(0, 3);
      if (!s.length) return { answer: `No searches came up empty in the last ${demand.days} days.`, figures: [], key: [] };
      return { answer: `Searches that found nothing in stock in the last ${demand.days} days: ${s.map((x) => `"${x.query}" (${x.times} times)`).join(", ")}.`, figures: s.map((x) => f(`"${x.query}" searches`, `${x.times} times`, "unmet_demand")), key: [s[0].times] };
    },
  },
  checkouts: {
    w: 2, reports: ["unmet_demand"], period: "days",
    say: { en: ["How many checkouts became orders {p}?", "How many people started checkout {p}, and how many ordered?"], hi: ["{p} kitne checkout order bane?"], te: ["{p} enni checkouts orders ayyayi?"] },
    answer: ({ demand }) => {
      const c = demand.data.checkouts;
      return { answer: `In the last ${demand.days} days, ${c.started} checkouts were started and ${c.ordered} became orders.`, figures: [f("Checkouts started", String(c.started), "unmet_demand"), f("Became orders", String(c.ordered), "unmet_demand")], key: [c.started, c.ordered] };
    },
  },
  wanted_out: {
    w: 2, reports: ["unmet_demand"], period: "days",
    say: { en: ["Which out-of-stock items did customers look at most {p}?", "What were people trying to buy while it was out of stock {p}?"], hi: ["{p} out of stock items mein se log kya sabse zyada dekh rahe the?"], te: ["{p} stock lenappudu customers ekkuva chusinavi emiti?"] },
    answer: ({ demand }) => {
      const it = demand.data.items.slice(0, 3);
      if (!it.length) return { answer: `No out-of-stock items were looked at in the last ${demand.days} days.`, figures: [], key: [] };
      return { answer: `Items customers looked at while out of stock: ${it.map((i) => `${i.name} at ${i.store} (${i.views_while_out} views)`).join("; ")}.`, figures: it.map((i) => f(`${i.name} at ${i.store}`, `${i.views_while_out} views`, "unmet_demand")), key: [it[0].views_while_out] };
    },
  },
  control: {
    w: 4, reports: ["control_room"], period: "none",
    say: { en: ["Does anything need my attention right now?", "Is everything okay at the stores now?", "Any problems right now?", "What should I look at first right now?", "Any late orders or approvals waiting?", "Is there anything urgent at the moment?", "What is going wrong right now?", "Anything stuck that needs a person?", "Quick check: are all stores running fine?"], hi: ["Abhi kuch dekhna zaroori hai kya?", "Sab theek chal raha hai abhi?", "Koi urgent problem hai abhi?"], te: ["Ippudu emaina chudali aa?", "Ippudu antha baagundaa?", "Ippudu emaina urgent problem unda?"] },
    answer: ({ control }) => {
      const it = control.data.items;
      if (!it.length) return { answer: "All clear: nothing needs a person right now.", figures: [], key: [] };
      return { answer: `${it.length} kind(s) of problem need a person now: ${it.map((i) => `${i.title} (${i.count})`).join("; ")}.`, figures: it.map((i) => f(i.title, String(i.count), "control_room")), key: [it[0].count] };
    },
  },
  sales_and_waste: {
    w: 2, reports: ["margin_report", "stock_health"], also: { margin_report: ["sales"] }, period: "both",
    say: { en: ["How did sales and waste look {p}?", "Give me sales and waste {p}"], hi: ["{p} sales aur waste kaisa raha?"], te: ["{p} sales mariyu waste ela unnayi?"] },
    answer: (x) => {
      const a = topStoreMargin(x);
      const b = TYPES.waste.answer(x);
      return { answer: `${a.answer} ${b.answer}`, figures: [...a.figures, ...b.figures], key: [...a.key, ...b.key] };
    },
  },
  restock: {
    w: 2, reports: ["unmet_demand", "stock_health"], period: "days",
    say: { en: ["What should we restock first {p}?", "Which items do people want that keep running out {p}?"], hi: ["{p} pehle kya restock karein?"], te: ["{p} mundu emi restock cheyyali?"] },
    answer: (x) => {
      const a = TYPES.wanted_out.answer(x);
      const b = TYPES.longest_out.answer(x);
      return { answer: `${a.answer} ${b.answer}`, figures: [...a.figures, ...b.figures], key: [...a.key, ...b.key] };
    },
  },
  // Reports from the admin assistant's figures (ask_data.ts fetchReport through admin.ts figuresFor).
  store_sales: {
    w: 3, reports: ["sales"], period: "dates",
    say: { en: ["How many orders and how much in sales did we have {p}?", "What were our total sales {p}?", "How much did we sell {p}?", "How many orders were delivered {p}?"], hi: ["{p} kitne orders aur kitni sales hui?", "{p} total sales kitni thi?"], te: ["{p} enni orders, entha sales vachayi?", "{p} total sales entha?"] },
    answer: ({ sales, label }) => {
      const m = sales.meaning.match(/^(\d+) orders .*? \((\d+) delivered, (\d+) cancelled\), sales (Rs [\d,]+)\./);
      if (!m) return { answer: `There were no orders ${whenOf(label)}.`, figures: [], key: [] };
      return { answer: `${m[1]} orders ${whenOf(label)} (${m[2]} delivered, ${m[3]} cancelled), with sales of ${m[4]}.`, figures: [f("Orders", m[1], "sales"), f("Delivered", m[2], "sales"), f("Sales", m[4], "sales")], key: [Number(m[1]), rupeesOf(m[4])] };
    },
  },
  cancelled: {
    w: 2, reports: ["sales"], period: "dates",
    say: { en: ["How many orders were cancelled {p}?", "How many cancellations did we have {p}?"], hi: ["{p} kitne orders cancel hue?"], te: ["{p} enni orders cancel ayyayi?"] },
    answer: ({ sales, label }) => {
      const m = sales.meaning.match(/^(\d+) orders .*? \((\d+) delivered, (\d+) cancelled\)/);
      if (!m) return { answer: `No orders went through ${whenOf(label)}.`, figures: [], key: [] };
      return { answer: `${m[3]} ${pl(m[3], "order was", "orders were")} cancelled ${whenOf(label)}, while ${m[1]} went through.`, figures: [f("Cancelled", m[3], "sales"), f("Orders", m[1], "sales")], key: [Number(m[3])] };
    },
  },
  failed: {
    w: 3, reports: ["failed_deliveries"], period: "dates",
    say: { en: ["How many deliveries failed {p}?", "Why did deliveries fail {p}?", "How many orders could not be delivered {p}?"], hi: ["{p} kitni deliveries fail hui?", "{p} deliveries kyun fail hui?"], te: ["{p} enni deliveries fail ayyayi?", "{p} deliveries enduku fail ayyayi?"] },
    answer: ({ failed_deliveries: fd, label }) => {
      const m = fd.meaning.match(/^(\d+) failed deliveries .*?, worth (Rs [\d,]+); (\d+) came back in stock, (\d+) lost\./);
      if (!m) return { answer: `No deliveries failed ${whenOf(label)}.`, figures: [], key: [] };
      const reasons = fd.tables[0].rows.map((x) => `${x[0]} (${x[1]})`);
      return { answer: `${m[1]} ${pl(m[1], "delivery", "deliveries")} failed ${whenOf(label)}, worth ${m[2]}; ${m[3]} came back into stock and ${m[4]} ${pl(m[4], "was", "were")} lost.${reasons.length ? ` By reason: ${reasons.join(", ")}.` : ""}`, figures: [f("Failed deliveries", m[1], "failed_deliveries"), f("Order value", m[2], "failed_deliveries")], key: [Number(m[1])] };
    },
  },
  expiring: {
    w: 3, reports: ["expiring_batches"], period: "expiry",
    say: { en: ["Which batches expire {p}?", "What stock is expiring {p}?", "How many batches expire {p}?"], hi: ["{p} kaun se batches expire honge?", "{p} kitna maal expire hoga?"], te: ["{p} e batches expire avutayi?", "{p} entha stock expire avutundi?"] },
    answer: ({ expiring_batches: eb }) => {
      const m = eb.meaning.match(/^(\d+) batch\(es\) expire within (\d+) days \((\d+) already expired\), worth (Rs [\d,]+) at cost\./);
      if (!m) {
        const d = eb.meaning.match(/within (\d+) days/)[1];
        return { answer: `No batch expires within ${d} days.`, figures: [], key: [] };
      }
      return { answer: `${m[1]} ${pl(m[1], "batch expires", "batches expire")} within ${m[2]} days, ${m[3]} of them already expired; ${pl(m[1], "it is", "they are")} worth ${m[4]} at cost.`, figures: [f("Batches", m[1], "expiring_batches"), f("Value at cost", m[4], "expiring_batches")], key: [Number(m[1])] };
    },
  },
  low: {
    w: 2, reports: ["low_stock"], period: "none",
    say: { en: ["Which items are running low right now?", "What is about to run out of stock?", "How many items are almost out of stock?"], hi: ["abhi kaun se items khatam hone wale hain?", "kitne items ka stock kam hai?"], te: ["ippudu e items aipotunnayi?", "enni items stock takkuva ga unnayi?"] },
    answer: ({ low_stock: ls }) => {
      const m = ls.meaning.match(/^(\d+) item\(s\) have 5 or fewer free units; (\d+) are out\./);
      if (!m) return { answer: "Nothing is at 5 or fewer free units right now.", figures: [], key: [] };
      return { answer: `${m[1]} ${pl(m[1], "item has", "items have")} 5 or fewer free units right now; ${m[2]} of them ${pl(m[2], "is", "are")} out of stock.`, figures: [f("Items at 5 or fewer", m[1], "low_stock"), f("Out of stock", m[2], "low_stock")], key: [Number(m[1])] };
    },
  },
  mismatch: {
    w: 2, reports: ["register_mismatches"], period: "none",
    say: { en: ["Which items have stock register mismatches?", "Where does the register not match the stock held?", "Are there any register mismatches?"], hi: ["kis item ka register stock se match nahi karta?"], te: ["e items register match avvatledu?"] },
    answer: ({ register_mismatches: rm }) => {
      const m = rm.meaning.match(/^(\d+) item\(s\) have a register/);
      if (!m) return { answer: "Every register adds up to the stock held: there are no mismatches.", figures: [], key: [] };
      return { answer: `${m[1]} ${pl(m[1], "item has a stock register that does", "items have stock registers that do")} not add up to the stock held.`, figures: [f("Items that do not match", m[1], "register_mismatches")], key: [Number(m[1])] };
    },
  },
  riders: {
    w: 2, reports: ["rider_performance"], period: "dates",
    say: { en: ["How did our riders do {p}?", "How many deliveries were on time {p}?", "What was the riders' on-time rate {p}?"], hi: ["{p} riders ne kitni deliveries ki?", "{p} kitni deliveries time pe hui?"], te: ["{p} riders enni deliveries chesaru?", "{p} enni deliveries time ki ayyayi?"] },
    answer: ({ rider_performance: rp, label }) => {
      const m = rp.meaning.match(/^(\d+) rider\(s\) delivered (\d+) orders .*?(?:, ([\d.]+)% on time)?; (\d+) failed\./);
      if (!m) return { answer: `There were no rider deliveries ${whenOf(label)}.`, figures: [], key: [] };
      return { answer: `${m[1]} ${pl(m[1], "rider", "riders")} delivered ${m[2]} orders ${whenOf(label)}${m[3] ? `, ${m[3]}% on time` : ""}; ${m[4]} ${pl(m[4], "delivery", "deliveries")} failed.`, figures: [f("Delivered", m[2], "rider_performance"), ...(m[3] ? [f("On time", `${m[3]}%`, "rider_performance")] : [])], key: [Number(m[2])] };
    },
  },
  tickets_count: {
    w: 2, reports: ["tickets"], period: "dates",
    say: { en: ["How many support tickets were opened {p}?", "How many tickets did we resolve {p}?", "How many tickets came in {p}?"], hi: ["{p} kitne tickets aaye?", "{p} kitne tickets resolve hue?"], te: ["{p} enni tickets vachayi?", "{p} enni tickets resolve ayyayi?"] },
    answer: ({ tickets: t, label }) => {
      const m = t.meaning.match(/^(\d+) ticket\(s\) opened .*?, (\d+) resolved; (\d+) open now, (\d+) with the first reply overdue\./);
      return { answer: `${m[1]} ${pl(m[1], "ticket was", "tickets were")} opened ${whenOf(label)} and ${m[2]} resolved; ${m[3]} ${pl(m[3], "is", "are")} open now, ${m[4]} with the first reply overdue.`, figures: [f("Opened", m[1], "tickets"), f("Resolved", m[2], "tickets"), f("Open now", m[3], "tickets")], key: [Number(m[1])] };
    },
  },
  not_in_reports: {
    w: 2, reports: ["margin_report"], period: "dates",
    say: { en: ["What was our net profit after rent and salaries {p}?", "How much did we spend on electricity {p}?", "What was our profit after all expenses {p}?"], hi: ["{p} rent aur salary ke baad net profit kitna hua?"], te: ["{p} rent, salaries tarvatha net profit entha?"] },
    answer: () => ({ answer: "The reports show sales and gross margin by location, but not rent, salaries or other expenses, so I cannot answer that from them.", figures: [], caveats: "Expenses such as rent and salaries are not in the reports.", key: [] }),
  },
};

/** A question: its text, the plan production should get, and how to build the reports and the answer. */
/** In a list of three or more phrasings, every third one from the third on is kept for the test set. */
const choose = (r, list, split) => {
  const keep = list.map((_, i) => i).filter((i) => (list.length >= 3 && i % 3 === 2) === (split === "test"));
  return list[r.pick(keep.length ? keep : list.map((_, i) => i))];
};

export const makeQuestion = (r, todayMs, { lang = "en", uniform = false, split = "train" } = {}) => {
  const today = day(todayMs);
  // Test cases: every kind of question about equally often.
  const [type, spec] = r.weighted(Object.entries(TYPES).map(([k, t]) => [[k, t], uniform ? 1 : t.w]));
  const stores = pickStores(r);
  const store = r.pick(stores.filter((s) => s.kind !== "godown"));
  const dp = spec.period === "dates" ? datePeriod(r, today) : null;
  const yp = spec.period === "days" ? daysPeriod(r) : spec.period === "expiry" ? expiryPeriod(r) : null;
  // Both: one "last N days" for the dates and the days.
  const both = spec.period === "both" ? r.pick([7, 14, 30]) : null;
  const phrase = both
    ? { en: `in the last ${both} days`, hi: `pichle ${both} din mein`, te: `gatha ${both} rojullo` }[lang]
    : (dp?.say ?? yp?.say ?? { en: "", hi: "", te: "" })[lang];
  const text = choose(r, spec.say[lang] ?? spec.say.en, split).replace("{p}", phrase).replace("{s}", store.area).replace(/\s+/g, " ").replace(/\s+\?/, "?").trim();
  const question = text.charAt(0).toUpperCase() + text.slice(1);

  const plan = spec.reports.map((name) => {
    if (name === "margin_report") return both ? { name, from: addDays(today, -(both - 1)), to: today, days: null } : { name, from: dp?.from ?? null, to: dp?.to ?? null, days: null };
    if (name === "stock_health" || name === "unmet_demand" || name === "expiring_batches") return { name, from: null, to: null, days: both ?? yp?.days ?? null };
    if (["sales", "failed_deliveries", "rider_performance", "tickets"].includes(name)) return { name, from: dp?.from ?? null, to: dp?.to ?? null, days: null };
    return { name, from: null, to: null, days: null };
  });
  // What the scorer checks: the reports (or another that answers it too), and the dates or days only when the question gave them.
  const expect = plan.map((p) => ({ name: p.name, ...(spec.also?.[p.name] ? { any_of: [p.name, ...spec.also[p.name]] } : {}), ...(p.from ? { from: p.from, to: p.to } : {}), ...(p.days ? { days: p.days } : {}) }));

  /**
   * The reports production would fetch for this plan (ask_data.ts fetchReport), and the answer.
   * `people`: the request's labels for riders' names ("Rider A"), which the question is sent with too.
   */
  const build = async (rr, opts = {}) => {
    const reports = {};
    const ctx = { store };
    const people = new names.NameLabels();
    for (const p of plan) {
      if (FIGURE_REPORTS.includes(p.name)) {
        // ask_data.ts: admin.ts figuresFor with the read functions' data, the dates or the last 7 days.
        const { call } = readFunctions(rr, today, { quiet: opts.empty });
        reports[p.name] = ctx[p.name] = await fetchFigureReport(p, call, today, people);
        ctx.label = adminIntents.periodRange(figureSlots(p), "last_7_days", today).label;
      } else if (p.name === "margin_report") {
        const to = isDay(p.to) ? p.to : today;
        const from = isDay(p.from) ? p.from : addDays(to, -29);
        const data = marginData(rr, stores, from, to, { empty: opts.empty, uncosted: spec.uncosted ? rr.chance(spec.uncosted) : rr.chance(0.1) });
        reports.margin_report = ctx.margin = reportFor("margin_report", data, { from, to });
      } else if (p.name === "stock_health") {
        const days = clampDays(p.days);
        reports.stock_health = ctx.stock = reportFor("stock_health", stockData(rr, stores, days, { nothingOut: opts.empty, noWaste: opts.empty }), { days });
      } else if (p.name === "unmet_demand") {
        const days = clampDays(p.days);
        reports.unmet_demand = ctx.demand = reportFor("unmet_demand", demandData(rr, stores, days, today, { quiet: opts.empty }), { days });
      } else {
        reports.control_room = ctx.control = reportFor("control_room", controlData(rr, stores, todayMs, { allClear: opts.empty }));
      }
    }
    const a = spec.answer(ctx);
    return {
      reports,
      people,
      answer: { answer: a.answer, figures: a.figures, reports_used: Object.keys(reports), caveats: a.caveats ?? null },
      key: a.key,
    };
  };
  return { type, question, today, plan, expect, build, periodKey: dp?.key ?? yp?.key ?? (both ? "both" : "none") };
};

/** A day in 2026 (train) or late 2026 (test) at midnight India time, as epoch ms of that UTC date. */
export const someDay = (r) => Date.UTC(2026, r.int(1, 11), r.int(1, 28));
