/**
 * The admin assistant (feature admin_assistant): what a person types or says in the Business
 * Console becomes one intent, a topic and slots (the AI, ADMIN_SCHEMA); RATION then answers from
 * its own read functions and fixed rules (admin_rules.ts). The AI may phrase a short summary of the
 * figures RATION worked out: every number in it must be one of them, or the fixed sentences are
 * shown instead. Drafts are texts to edit and use. Recommendations are stored (ai_recommendations,
 * under their own feature where they have an owner and budget) and wait for a person: the console
 * shows them labelled AI with Accept / Edit / Reject, and Accept calls the same function a person
 * would (packages/api, apps/admin assistant), with the person's own login.
 *
 * Admins may ask everything; store staff and support only what their role and locations allow
 * (admin_intents.ts topicAllowed); every read function checks again in the database. No customer
 * names, phone numbers or addresses are read for a prompt; riders' names are shown on screen only.
 */
import { HttpError } from "../_shared/http.ts";
import {
  type AdminRead,
  adminRuleRead,
  cleanAdminRead,
  DATED_PAGES,
  EMPTY_ADMIN_SLOTS,
  findStore,
  PAGE_PATHS,
  pageAllowed,
  periodRange,
  previousRange,
  type Range,
  type Store,
  TOPIC_INTENT,
  topicAllowed,
  type Who,
} from "./admin_intents.ts";
import {
  changeFacts,
  countThemes,
  duplicateMerges,
  expiryCuts,
  type Facts,
  type Figure,
  marginDropFacts,
  marginFacts,
  num,
  planReorder,
  priceFacts,
  rankRiders,
  registerFacts,
  reorderFacts,
  rows,
  type Row,
  rs,
  salesFacts,
  staffingPlan,
  type Table,
  ticketOrder,
} from "./admin_rules.ts";
import { demandSummary, stockSummary } from "./digests.ts";
import { contextSuggestions } from "./price_rules.ts";
import { ratesInUse } from "./staffing_rules.ts";
import { inReports, numbersIn, numbersInValue, uncheckedFigures } from "./figures.ts";
import { NameLabels } from "./names.ts";
import {
  ADMIN_DRAFT_SCHEMA,
  ADMIN_DRAFT_SYSTEM,
  ADMIN_PAGES,
  ADMIN_SCHEMA,
  ADMIN_SUMMARY_SCHEMA,
  ADMIN_SUMMARY_SYSTEM,
  ADMIN_SYSTEM,
  ADMIN_THEMES_SCHEMA,
  ADMIN_THEMES_SYSTEM,
  BILL_SCHEMA,
  BILL_SYSTEM,
  PRICE_LIST_SCHEMA,
  PRICE_LIST_SYSTEM,
  SLIP_SCHEMA,
  SLIP_SYSTEM,
  SUPPORT_SCHEMA,
  SUPPORT_SYSTEM,
} from "./prompts.ts";
import { ask, type Attempt, NoProviderAnswered, type Provider, route } from "./providers.ts";
import { type Call, type ModelInput, type Outcome, readImage } from "./shopping.ts";
import { documentNumber, hasIndicScript, type Json, redact } from "./util.ts";
import { documentText, forProvider, type Vision, visionFromEnv, withDocumentText } from "./vision.ts";

export type AdminCtx = {
  /** The read functions, run as the AI service's role with the person's login. */
  call: Call;
  /** admin_assistant's route. */
  providers: Provider[];
  skipped: Attempt[];
  body: Json;
  today: string;
  /** Opens another feature (its own switch, budget, allowance and route): ai_begin. */
  begin: (feature: string) => Promise<{ providers: Provider[]; skipped: Attempt[] }>;
  /** RATION's vision service (default: VISION_URL), when it is on: the text of document photos goes to the model too (vision.ts). */
  vision?: Vision | null;
};

export type Draft = { label: string; language: "en" | "te" | "hi"; text: string };
export type AdminOutput = {
  kind: "navigate" | "answer" | "drafts" | "recommendation" | "help" | "refusal" | "unknown";
  intent: string;
  topic: string | null;
  slots: AdminRead["slots"];
  title: string;
  /** A short answer in English: the AI's summary (figures checked) or RATION's fixed sentences. */
  reply: string;
  summary_by_ai: boolean;
  /** The figures the reply rests on, worked out by RATION. */
  figures: Figure[];
  tables: Table[];
  links: { label: string; href: string }[];
  navigate: { href: string; store_id: string | null; label: string } | null;
  drafts: Draft[] | null;
  check_before_using: string[];
  /** A suggestion to accept, edit or reject (the feature that owns it is in `feature`). */
  recommendation: (Row & { type: string; feature: string }) | null;
  /** What a draft is about (a product's text or names, a ticket's reply), for the console's Save buttons. */
  subject: { kind: "product" | "ticket"; id: string; name: string } | null;
  notes: string[];
  unclear: string[];
};

const SERVICE_FEATURE: Record<string, string> = {
  reorder: "admin_reorder", expiry_price_cut: "admin_pricing", price_change: "admin_pricing",
  delivery_slip: "admin_documents", price_list: "admin_documents", supplier_bill: "bill_reader",
};
const PAGE_LABEL = (page: string) => ADMIN_PAGES[page]?.replace(/^the /, "").replace(/ \(.*\)$/, "") ?? page;

/** What the assistant can do, per role (help). */
export const HELP: Record<string, string[]> = {
  admin: [
    "Open a page with filters: \"show today's failed deliveries at RC01\"",
    "Figures: sales, orders, margins, stock, low stock, expiring batches, unmet demand, failed deliveries, register mismatches, riders, tickets, demand forecasts",
    "Explain: why an item's register does not match, why the margin fell, what changed versus last week",
    "Summaries: a daily brief, ticket themes, supplier performance, stock lost per store, customer ratings",
    "Drafts to edit, in English: support replies, product descriptions, offer and announcement texts, supplier messages",
    "Suggestions you accept or reject: purchase orders, price cuts near expiry, price changes, tickets first, duplicate products, a rider, staffing",
    "Read a photo: a supplier bill, a delivery slip, a supplier price list",
  ],
  store_staff: ["Open your pages: dashboard, orders, photo orders, cash, store support", "Orders and sales at your location", "Riders' deliveries at your location", "A rider for an order (you accept it)"],
  support: ["Open the inbox and orders", "Ticket counts and themes", "Draft a reply to a ticket", "Which tickets to handle first (you accept it)"],
};

const blank = (read: AdminRead): AdminOutput => ({
  kind: "answer", intent: read.intent, topic: read.topic, slots: read.slots, title: "", reply: "", summary_by_ai: false, figures: [], tables: [], links: [],
  navigate: null, drafts: null, check_before_using: [], recommendation: null, subject: null, notes: [], unclear: read.unclear,
});

const fromFacts = (read: AdminRead, f: Facts, links: AdminOutput["links"] = []): AdminOutput => ({
  ...blank(read), title: f.title, reply: f.sentences.join(" "), figures: f.figures, tables: f.tables, links, notes: f.notes ?? [],
});

// ---------------------------------------------------------------------------------------------
// The AI's summary of RATION's figures (checked), and themes (the AI groups; RATION counts)
// ---------------------------------------------------------------------------------------------

/** Numbers in a text that are not in the facts (money in rupees or paise, rounding allowed). */
const strayNumbers = (text: string, facts: unknown): number[] => {
  const known = numbersIn(facts);
  return numbersInValue(text).filter((x) => !inReports(x, known));
};

export const phrase = async (providers: Provider[], skipped: Attempt[], facts: Facts): Promise<{ reply: string; by_ai: boolean; provider: Provider | null; attempts: Attempt[]; used: Figure[] }> => {
  const fixed = { reply: facts.sentences.join(" "), by_ai: false, provider: null, attempts: [] as Attempt[], used: facts.figures };
  if (!providers.length || !facts.figures.length) return fixed;
  // People's names in the tables (riders) reach the model only as labels; the reply shows the names.
  const people = new NameLabels();
  people.tables(facts.tables);
  const known = people.hide({ figures: facts.figures, sentences: facts.sentences });
  const input = { system: ADMIN_SUMMARY_SYSTEM, text: `<facts title="${facts.title}">\n${JSON.stringify(known)}\n</facts>` };
  try {
    const r = await route(providers, skipped, (p) => ask<{ summary: string; figures_used: Figure[] }>(p, input, ADMIN_SUMMARY_SCHEMA, 600), {
      check: (v) => {
        const bad = [...uncheckedFigures(v.figures_used, known), ...strayNumbers(v.summary, known).map(String)];
        return !v.summary.trim() ? "empty summary" : bad.length ? `numbers not in the facts: ${bad.join("; ")}` : null;
      },
    });
    if (r.problem) return { ...fixed, provider: r.provider, attempts: r.attempts };
    return { reply: people.show(r.value.summary.trim().slice(0, 800)), by_ai: true, provider: r.provider, attempts: r.attempts, used: people.show(r.value.figures_used) };
  } catch (e) {
    if (!(e instanceof NoProviderAnswered)) throw e;
    return { ...fixed, attempts: e.attempts };
  }
};

const themes = async (providers: Provider[], skipped: Attempt[], texts: Row[]) => {
  const list = texts.map((t) => ({ n: num(t.n), text: redact(String(t.text ?? "")) })).filter((t) => t.text.trim());
  if (!list.length || !providers.length) return null;
  try {
    const r = await route(providers, skipped, (p) => ask<{ themes: { theme: string; items: number[] }[]; summary: string }>(p,
      { system: ADMIN_THEMES_SYSTEM, text: `<texts>\n${JSON.stringify(list)}\n</texts>` }, ADMIN_THEMES_SCHEMA, 1200), {
      check: (v) => (/\d/.test(v.summary) ? "numbers in the themes summary" : null),
    });
    return { counted: countThemes(r.value.themes, list.map((t) => t.n)), summary: r.problem ? null : r.value.summary.trim(), provider: r.provider, attempts: r.attempts };
  } catch (e) {
    if (!(e instanceof NoProviderAnswered)) throw e;
    return null;
  }
};

// ---------------------------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------------------------
type Step = { output: AdminOutput; provider?: Provider | null; attempts?: Attempt[]; feature?: string; subjectType?: string; subjectId?: string | null; keep?: boolean };

export const adminAssistant = async (ctx: AdminCtx): Promise<Outcome> => {
  const { call, body, today } = ctx;
  const typed = String(body.text ?? "").slice(0, 800);
  const image = readImage(body.image);
  const docChoice = typeof body.document === "string" && TOPIC_INTENT[body.document] === "read_document" ? body.document : null;
  if (!typed.trim() && !image) throw new HttpError(400, "BAD_REQUEST");
  const who = await call<Who>("ai_admin_context");
  if (!who.admin && who.role !== "store_staff" && who.role !== "support") throw new HttpError(403, "FORBIDDEN");
  // Personal details removed; RATION's order, ticket and purchase order numbers and the person's own
  // location codes kept, as RATION writes them ("rtt 26 12" is RTT260000012, "rc 01" is RC01).
  const said = redact(typed, { locations: who.stores.map((s) => s.code) }).trim();

  // 1. What they want: the AI (or fixed phrases when no AI answers); a photo with no words is a document.
  let read: AdminRead;
  let classifier: Provider | null = null;
  let attempts: Attempt[] = [];
  let modelInput: ModelInput | undefined;
  if (!said) {
    read = { intent: "read_document", topic: docChoice ?? "supplier_bill", slots: { ...EMPTY_ADMIN_SLOTS }, unclear: [] };
  } else {
    try {
      const r = await route(ctx.providers, ctx.skipped, (p) => ask<Record<string, unknown>>(p, { system: ADMIN_SYSTEM(today), text: `<request>\n${said}\n</request>` }, ADMIN_SCHEMA, 800));
      read = cleanAdminRead(r.value);
      classifier = r.provider;
      attempts = r.attempts;
      // console build (R28): the request as the model saw it, for the owner's training-data switch.
      modelInput = { prompt: "ADMIN_SYSTEM", params: [today], user: `<request>\n${said}\n</request>`, answer: r.value };
    } catch (e) {
      if (!(e instanceof NoProviderAnswered)) throw e;
      read = adminRuleRead(said);
      attempts = e.attempts;
    }
  }
  read = { ...read, slots: withDocumentNumbers(read.slots) };
  if (image && read.intent !== "read_document") read = { ...read, intent: "read_document", topic: docChoice ?? "supplier_bill" };
  if (image && docChoice) read.topic = docChoice;

  const step = await answer(ctx, who, read, said, image);
  const used = step.provider ?? classifier;
  const output = step.output;
  return {
    feature: step.feature,
    subjectType: step.subjectType ?? (output.recommendation ? String(output.recommendation.type) : "assistant"),
    subjectId: step.subjectId ?? null,
    inputSummary: {
      request: said.slice(0, 300), characters: said.length, intent: read.intent, topic: read.topic,
      ...(read.slots.location ? { location: read.slots.location } : {}), ...(image ? { photo: true, photo_bytes: Math.round((image.data.length * 3) / 4) } : {}),
      ...(classifier ? {} : { read_by: "rules" }),
    },
    output: output as unknown as Json,
    provider: used,
    attempts: [...attempts, ...(step.attempts ?? [])],
    // A recommendation is stored even when fixed rules read the request, so a person decides on it.
    keep: !!(output.recommendation || step.keep),
    // Only when it is recorded as the admin assistant's (another feature's suggestion has its own prompt).
    ...(modelInput && !step.feature ? { modelInput } : {}),
  };
};

/** Order, ticket and purchase order numbers as RATION writes them, however the AI wrote them ("RTT260000012"). */
export const withDocumentNumbers = (slots: AdminRead["slots"]): AdminRead["slots"] => ({
  ...slots,
  order_number: documentNumber(slots.order_number) ?? slots.order_number,
  ticket_number: documentNumber(slots.ticket_number) ?? slots.ticket_number,
  po_number: documentNumber(slots.po_number) ?? slots.po_number,
});

const refuse = (read: AdminRead, reply: string): Step => ({ output: { ...blank(read), kind: "refusal", title: "Not available", reply } });

const answer = async (ctx: AdminCtx, who: Who, read: AdminRead, said: string, image: ReturnType<typeof readImage>): Promise<Step> => {
  if (!topicAllowed(who, read)) {
    return refuse(read, who.role === "store_staff"
      ? "That is not something store staff can see here. Ask an admin, or try: orders and sales at your location, riders' deliveries, a rider for an order."
      : "That is not something your role can see here. Ask an admin.");
  }
  // The location said, among the person's own.
  const store = findStore(read.slots.location, who.stores);
  if (store === "not_found" && read.intent !== "draft") {
    return refuse(read, `I could not find the location "${read.slots.location}" among ${who.admin ? "RATION's locations" : "your locations"}.`);
  }
  const loc = store === "not_found" ? null : store;
  switch (read.intent) {
    case "navigate":
      return navigate(who, read, loc, ctx.today);
    case "ask_data":
      return askData(ctx, read, loc);
    case "explain":
      return explain(ctx, read, loc);
    case "summarise":
      return summarise(ctx, read, loc);
    case "draft":
      return draft(ctx, read, said);
    case "recommend":
      return recommend(ctx, who, read, loc, said);
    case "read_document":
      return readDocument(ctx, read, image);
    case "help":
      return { output: { ...blank(read), kind: "help", title: "What I can do", reply: `I can help with:\n- ${(HELP[who.admin ? "admin" : who.role] ?? []).join("\n- ")}` } };
    default:
      return {
        output: {
          ...blank(read), kind: "unknown", title: "Not sure what you need",
          reply: "I did not understand that. Try \"show today's failed deliveries\", \"sales this week at RC01\" or \"what should we reorder\". Say \"help\" to hear what I can do.",
        },
      };
  }
};

// ---------------------------------------------------------------------------------------------
// navigate
// ---------------------------------------------------------------------------------------------
const navigate = (who: Who, read: AdminRead, store: Store | null, today: string): Step => {
  const page = read.slots.page;
  if (!page) return { output: { ...blank(read), kind: "unknown", title: "Which page?", reply: "Which page should I open?" } };
  if (!pageAllowed(who, page)) return refuse(read, `Your role does not open ${PAGE_LABEL(page)} here.`);
  const dated = DATED_PAGES.has(page) && (read.slots.period || read.slots.from || read.slots.to);
  const range = dated ? periodRange(read.slots, "today", today) : null;
  const q = new URLSearchParams();
  if (range) (q.set("from", range.from), q.set("to", range.to));
  if (store) q.set("store", store.id);
  const href = PAGE_PATHS[page] + (q.size ? `?${q}` : "");
  const label = `${PAGE_LABEL(page)[0].toUpperCase()}${PAGE_LABEL(page).slice(1)}${store ? ` at ${store.code}` : ""}${range ? `, ${range.label}` : ""}`;
  return { output: { ...blank(read), kind: "navigate", title: label, reply: `Opening ${label}.`, navigate: { href, store_id: store?.id ?? null, label }, links: [{ label: `Open ${label}`, href }] } };
};

// ---------------------------------------------------------------------------------------------
// ask_data: figures RATION works out, a table, and a short summary
// ---------------------------------------------------------------------------------------------
const DEFAULT_PERIOD: Record<string, "today" | "last_7_days" | "last_30_days"> = {
  sales: "today", orders: "today", failed_deliveries: "today", margin: "last_7_days", tickets: "last_7_days", rider_performance: "last_7_days",
};

export const figuresFor = async (call: Call, topic: string, read: AdminRead, store: Store | null, today: string): Promise<{ facts: Facts; links: AdminOutput["links"] }> => {
  const range = periodRange(read.slots, DEFAULT_PERIOD[topic] ?? "last_7_days", today);
  const days = read.slots.days ?? Math.max(1, Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1);
  const at = store ? ` at ${store.code}` : "";
  switch (topic) {
    case "sales":
    case "orders": {
      const data = await call<Row>("ai_admin_sales", { p_from: range.from, p_to: range.to, p_store_id: store?.id ?? null });
      return { facts: salesFacts(data, `${range.label}${at}`), links: [{ label: "Open Orders", href: "/orders" }] };
    }
    case "margin": {
      const data = await call<Row>("admin_margin_report", { p_from: range.from, p_to: range.to, p_store_id: store?.id ?? null });
      return { facts: marginFacts(data, `${range.label}${at}`), links: [{ label: "Open Profit by location", href: `/reports/margin?from=${range.from}&to=${range.to}` }] };
    }
    case "stock": {
      const data = await call<Row>("admin_stock_health", { p_days: days, p_store_id: store?.id ?? null });
      const avail = rows(data.availability);
      return {
        facts: {
          title: `Stock health, last ${days} days${at}`, sentences: [stockSummary(data, days)],
          figures: avail.map((a) => ({ label: `${a.name} in stock`, value: `${num(a.in_stock)} of ${num(a.listed)}` })),
          tables: [{ title: "Longest out of stock", columns: ["Item", "Location", "Hours out", "Out now"], rows: rows(data.hours_out).slice(0, 15).map((h) => [String(h.name), String(h.store), num(h.hours), h.out_now ? "yes" : "no"]) }],
        },
        links: [{ label: "Open Stock health", href: "/reports/stock-health" }],
      };
    }
    case "low_stock": {
      const list = await call<Row[]>("ai_admin_low_stock", { p_store_id: store?.id ?? null, p_below: 5, p_limit: 50 });
      const out = list.filter((r) => num(r.available) <= 0).length;
      return {
        facts: {
          title: `Items running low${at}`,
          figures: [{ label: "Items at 5 or fewer", value: String(list.length) }, { label: "Out of stock", value: String(out) }],
          sentences: [list.length ? `${list.length} item(s)${at} have 5 or fewer free units; ${out} are out.` : `Nothing${at} is at 5 or fewer free units.`],
          tables: [{ title: "Running low", columns: ["Location", "Item", "Free units", "Sold in 28 days"], rows: list.map((r) => [String(r.store_code), `${r.name} ${r.unit_label ?? ""}`.trim(), num(r.available), num(r.sold_28d)]) }],
        },
        links: [{ label: "Open Reorder suggestions", href: "/buying/suggestions" }, { label: "Open Inventory", href: "/inventory" }],
      };
    }
    case "expiring_batches": {
      const d = read.slots.days ?? 7;
      const list = await call<Row[]>("ai_admin_expiring", { p_store_id: store?.id ?? null, p_days: d });
      const expired = list.filter((b) => num(b.days_left) < 0);
      const value = list.reduce((n, b) => n + num(b.quantity_left) * num(b.unit_cost), 0);
      return {
        facts: {
          title: `Batches expiring within ${d} days${at}`,
          figures: [{ label: "Batches", value: String(list.length) }, { label: "Units", value: String(list.reduce((n, b) => n + num(b.quantity_left), 0)) },
                    { label: "Value at cost", value: rs(value) }, { label: "Already expired", value: String(expired.length) }],
          sentences: [list.length ? `${list.length} batch(es)${at} expire within ${d} days (${expired.length} already expired), worth ${rs(value)} at cost.` : `No batch${at} expires within ${d} days.`],
          tables: [{ title: "Expiring", columns: ["Location", "Item", "Batch", "Expiry", "Days left", "Units left", "Sold in 28 days"],
                     rows: list.map((b) => [String(b.store_code), String(b.name), (b.batch_code as string) ?? null, String(b.expiry_date), num(b.days_left), num(b.quantity_left), num(b.sold_28d)]) }],
        },
        links: [{ label: "Open Batches and expiry", href: "/stock/batches" }],
      };
    }
    case "unmet_demand": {
      const data = await call<Row>("admin_unmet_demand", { p_days: days, p_store_id: store?.id ?? null });
      const c = (data.checkouts ?? {}) as Row;
      return {
        facts: {
          title: `Unmet demand, last ${days} days${at}`, sentences: [demandSummary(data, days)],
          figures: [{ label: "Checkouts started", value: String(num(c.started)) }, { label: "Became orders", value: String(num(c.ordered)) },
                    ...rows(data.searches).slice(0, 5).map((s) => ({ label: `Searched "${s.query}"`, value: `${num(s.times)} times` }))],
          tables: [{ title: "Searches that found nothing in stock", columns: ["Search", "Times"], rows: rows(data.searches).slice(0, 20).map((s) => [String(s.query), num(s.times)]) }],
        },
        links: [{ label: "Open Unmet customer demand", href: "/reports/unmet-demand" }],
      };
    }
    case "failed_deliveries": {
      const data = await call<Row>("admin_failed_deliveries", { p_from: range.from, p_to: range.to, p_store_id: store?.id ?? null });
      const t = (data.totals ?? {}) as Row;
      const q = `?from=${range.from}&to=${range.to}${store ? `&store=${store.id}` : ""}`;
      return {
        facts: {
          title: `Failed deliveries, ${range.label}${at}`,
          figures: [{ label: "Failed deliveries", value: String(num(t.orders)) }, { label: "Order value", value: rs(t.order_value) },
                    { label: "Refunded", value: rs(t.refunds) }, { label: "Goods lost", value: String(num(t.lost)) }, { label: "Back in stock", value: String(num(t.back_in_stock)) }],
          sentences: [num(t.orders) ? `${num(t.orders)} failed deliveries ${range.label}${at}, worth ${rs(t.order_value)}; ${num(t.back_in_stock)} came back in stock, ${num(t.lost)} lost.` : `No failed deliveries ${range.label}${at}.`],
          tables: [{ title: "By reason", columns: ["Reason", "Orders", "Order value"], rows: rows(data.reasons).map((r) => [String(r.label), num(r.orders), rs(r.order_value)]) },
                   { title: "By location", columns: ["Location", "Orders", "Order value", "Lost"], rows: rows(data.stores).map((s) => [String(s.code), num(s.orders), rs(s.order_value), num(s.lost)]) }],
        },
        links: [{ label: "Open Failed deliveries", href: `/orders/failed${q}` }],
      };
    }
    case "register_mismatches": {
      const list = await call<Row[]>("ai_admin_register_mismatches", { p_store_id: store?.id ?? null, p_limit: 50 });
      return {
        facts: {
          title: `Register mismatches${at}`,
          figures: [{ label: "Items that do not match", value: String(list.length) }],
          sentences: [list.length ? `${list.length} item(s)${at} have a register that does not add up to the stock held. Ask "why does the register not match for <item> at <location>" for one.` : `Every register${at} adds up to the stock held.`],
          tables: [{ title: "Do not match", columns: ["Location", "Item", "Register says", "Held", "Difference"], rows: list.map((r) => [String(r.store_code), String(r.name), num(r.register), num(r.held), num(r.difference)]) }],
        },
        links: [{ label: "Open Registers", href: "/inventory/registers?view=net" }],
      };
    }
    case "rider_performance": {
      const data = await call<Row>("ai_admin_rider_performance", { p_from: range.from, p_to: range.to, p_store_id: store?.id ?? null });
      const t = (data.totals ?? {}) as Row;
      const onTime = num(t.delivered) ? Math.round((num(t.on_time) * 1000) / num(t.delivered)) / 10 : null;
      return {
        // Riders' names are in the table on screen only; the summary works from the totals, and Ask your data sends the table with labels.
        facts: {
          title: `Riders, ${range.label}${at}`,
          figures: [{ label: "Riders", value: String(num(t.riders)) }, { label: "Delivered", value: String(num(t.delivered)) },
                    ...(onTime !== null ? [{ label: "On time", value: `${onTime}%` }] : []), { label: "Failed deliveries", value: String(num(t.failed)) }],
          sentences: [num(t.riders) ? `${num(t.riders)} rider(s) delivered ${num(t.delivered)} orders ${range.label}${at}${onTime !== null ? `, ${onTime}% on time` : ""}; ${num(t.failed)} failed.` : `No rider deliveries ${range.label}${at}.`],
          tables: [{ title: "By rider", columns: ["Rider", "Delivered", "On time", "Average minutes", "Failed"], names: [{ column: 0, as: "Rider" }],
                     rows: rows(data.riders).map((r) => [String(r.name), num(r.delivered), num(r.on_time), r.avg_minutes === null ? null : num(r.avg_minutes), num(r.failed)]) }],
        },
        links: [],
      };
    }
    case "tickets": {
      const data = await call<Row>("ai_admin_tickets", { p_from: range.from, p_to: range.to });
      return {
        facts: {
          title: `Tickets, ${range.label}`,
          figures: [{ label: "Opened", value: String(num(data.opened)) }, { label: "Resolved", value: String(num(data.resolved)) },
                    { label: "Open now", value: String(num(data.open_now)) }, { label: "First reply overdue now", value: String(num(data.overdue_now)) },
                    ...(data.avg_first_response_minutes !== null ? [{ label: "Average first reply", value: `${num(data.avg_first_response_minutes)} min` }] : [])],
          sentences: [`${num(data.opened)} ticket(s) opened ${range.label}, ${num(data.resolved)} resolved; ${num(data.open_now)} open now, ${num(data.overdue_now)} with the first reply overdue.`],
          tables: [{ title: "By category", columns: ["Category", "Tickets"], rows: rows(data.by_category).map((c) => [String(c.category), num(c.tickets)]) }],
        },
        links: [{ label: "Open the inbox", href: "/support" }],
      };
    }
    case "forecast": {
      // The demand forecast (its own AI feature, demand_forecast): served information, worked out by RATION each night.
      const data = await call<Row>("ai_admin_forecast", { p_store_id: store?.id ?? null, p_product: read.slots.product, p_limit: 30 });
      const link = { label: "Open Forecast", href: `/reports/forecast${store ? `?store=${store.id}` : ""}` };
      if (data.off) {
        return { facts: { title: "Demand forecast", figures: [], sentences: ["The demand forecast is switched off (AI features > Demand forecast)."], tables: [] }, links: [{ label: "Open AI features", href: "/ai" }] };
      }
      const items = rows(data.items);
      const one = (x: unknown) => Math.round(num(x) * 10) / 10;
      const total = one(items.reduce((n, i) => n + num(i.next_7), 0));
      const what = read.slots.product ? ` for "${read.slots.product}"` : "";
      return {
        facts: {
          title: `Demand forecast, next 7 days${at}${what}`,
          figures: items.length
            ? [{ label: "Items forecast", value: String(items.length) }, { label: "Units expected in the next 7 days", value: String(total) },
               ...items.slice(0, 3).map((i) => ({ label: `${i.name} at ${i.store_code}, next 7 days`, value: String(one(i.next_7)) }))]
            : [],
          sentences: items.length
            ? [`${items.length} item(s)${at}${what} have a forecast (as of ${data.as_of}): about ${total} units in the next 7 days.`,
               `Most expected: ${items.slice(0, 3).map((i) => `${i.name} at ${i.store_code} (${one(i.next_7)})`).join(", ")}.`,
               "Forecasts are estimates from order history; their error over the last two weeks is in the table."]
            : [`No forecast${at}${what} yet: forecasts are made each night for items that sold in the last 8 weeks.`],
          tables: [{ title: "Forecast", columns: ["Location", "Item", "Next 7 days", "Next 14 days", "A day", "Error %", "Bias %"],
                     rows: items.map((i) => [String(i.store_code), `${i.name} ${i.unit_label ?? ""}`.trim(), one(i.next_7), one(i.next_14), one(i.per_day),
                                             i.wape === null || i.wape === undefined ? null : Math.round(num(i.wape) * 100), i.bias === null || i.bias === undefined ? null : Math.round(num(i.bias) * 100)]) }],
        },
        links: [link],
      };
    }
    default:
      throw new HttpError(400, "BAD_REQUEST");
  }
};

const askData = async (ctx: AdminCtx, read: AdminRead, store: Store | null): Promise<Step> => {
  if (!read.topic) return { output: { ...blank(read), kind: "unknown", title: "Which figures?", reply: "Which figures do you want: sales, orders, margin, stock, expiring batches, failed deliveries, riders, tickets or the demand forecast?" } };
  const { facts, links } = await figuresFor(ctx.call, read.topic, read, store, ctx.today);
  const said = await phrase(ctx.providers, ctx.skipped, facts);
  return { output: { ...fromFacts(read, facts, links), reply: said.reply, summary_by_ai: said.by_ai }, provider: said.provider, attempts: said.attempts };
};

// ---------------------------------------------------------------------------------------------
// explain
// ---------------------------------------------------------------------------------------------
const explain = async (ctx: AdminCtx, read: AdminRead, store: Store | null): Promise<Step> => {
  const { call, today } = ctx;
  let facts: Facts;
  let links: AdminOutput["links"] = [];
  if (read.topic === "register_mismatch") {
    if (!store || !read.slots.product) {
      return { output: { ...blank(read), kind: "unknown", title: "Which item and location?", reply: "Which item and which location? For example: \"why does the register not match for toor dal at RC01\"." } };
    }
    const range = periodRange(read.slots, "last_30_days", today);
    const x = await call<Row>("ai_admin_register_explain", { p_store_id: store.id, p_product: read.slots.product, p_from: range.from, p_to: range.to });
    if (!x.product) {
      const c = rows(x.candidates);
      return {
        output: {
          ...blank(read), kind: "unknown", title: "Which item?",
          reply: c.length ? `Several items at ${store.code} fit "${read.slots.product}". Say the item code or the full name.` : `No item called "${read.slots.product}" is recorded at ${store.code}.`,
          tables: c.length ? [{ title: "Items that fit", columns: ["Item", "Code", "Pack"], rows: c.map((p) => [String(p.name), (p.item_code as string) ?? null, String(p.unit_label)]) }] : [],
        },
      };
    }
    facts = registerFacts(x);
    links = [{ label: "Open the net register", href: `/inventory/registers?view=net&from=${range.from}&to=${range.to}&store=${store.id}` }];
  } else if (read.topic === "margin_drop") {
    const now = periodRange(read.slots, "last_7_days", today);
    const before = previousRange(now);
    const args = (r: Range) => ({ p_from: r.from, p_to: r.to, p_store_id: store?.id ?? null });
    const [a, b, ia, ib] = await Promise.all([
      call<Row>("admin_margin_report", args(now)), call<Row>("admin_margin_report", args(before)),
      call<Row[]>("ai_admin_item_margins", args(now)), call<Row[]>("ai_admin_item_margins", args(before)),
    ]);
    facts = marginDropFacts(a, b, ia, ib, [now.label, before.label]);
    links = [{ label: "Open Profit by location", href: `/reports/margin?from=${now.from}&to=${now.to}` }];
  } else if (read.topic === "week_change") {
    const now = periodRange(read.slots, "last_7_days", today);
    const before = previousRange(now);
    const [a, b] = await Promise.all([
      call<Row>("ai_admin_period_figures", { p_from: now.from, p_to: now.to, p_store_id: store?.id ?? null }),
      call<Row>("ai_admin_period_figures", { p_from: before.from, p_to: before.to, p_store_id: store?.id ?? null }),
    ]);
    facts = changeFacts(a, b, [now.label, before.label]);
    links = [{ label: "Open the control room", href: "/control-room" }];
  } else {
    return { output: { ...blank(read), kind: "unknown", title: "Explain what?", reply: "I can explain why an item's register does not match, why the margin fell, or what changed versus last week." } };
  }
  const said = await phrase(ctx.providers, ctx.skipped, facts);
  return { output: { ...fromFacts(read, facts, links), reply: said.reply, summary_by_ai: said.by_ai }, provider: said.provider, attempts: said.attempts };
};

// ---------------------------------------------------------------------------------------------
// summarise
// ---------------------------------------------------------------------------------------------
const summarise = async (ctx: AdminCtx, read: AdminRead, store: Store | null): Promise<Step> => {
  const { call, today } = ctx;
  const at = store ? ` at ${store.code}` : "";
  let facts: Facts;
  let links: AdminOutput["links"] = [];
  let themeTexts: Row[] | null = null;
  switch (read.topic) {
    case "daily_brief": {
      const t = periodRange({ period: "today", from: null, to: null, days: null }, "today", today);
      const y = periodRange({ period: "yesterday", from: null, to: null, days: null }, "today", today);
      const [a, b, room, expiring, low] = await Promise.all([
        call<Row>("ai_admin_period_figures", { p_from: t.from, p_to: t.to, p_store_id: store?.id ?? null }),
        call<Row>("ai_admin_period_figures", { p_from: y.from, p_to: y.to, p_store_id: store?.id ?? null }),
        call<Row>("admin_control_room"),
        call<Row[]>("ai_admin_expiring", { p_store_id: store?.id ?? null, p_days: 3 }),
        call<Row[]>("ai_admin_low_stock", { p_store_id: store?.id ?? null, p_below: 0, p_limit: 200 }),
      ]);
      const change = changeFacts(a, b, ["today", "yesterday"]);
      const items = rows(room.items);
      facts = {
        title: `Daily brief, ${today}${at}`,
        figures: [...change.figures.filter((f) => /today/.test(f.label)), { label: "Batches expiring within 3 days", value: String(expiring.length) },
                  { label: "Items out of stock", value: String(low.length) }, ...items.map((i) => ({ label: String(i.title), value: String(num(i.count)) }))],
        sentences: [
          `Today so far${at}: ${num(a.orders)} orders, sales ${rs(a.sales)}, ${num(a.failed_deliveries)} failed deliveries, ${num(a.tickets_opened)} tickets opened.`,
          `Yesterday: ${num(b.orders)} orders, sales ${rs(b.sales)}.`,
          items.length ? `Needs a person now: ${items.map((i) => `${i.title} (${num(i.count)})`).join("; ")}.` : "The control room is clear.",
          `${expiring.length} batch(es) expire within 3 days; ${low.length} item(s) are out of stock.`,
        ],
        tables: change.tables,
      };
      links = [{ label: "Open the control room", href: "/control-room" }];
      break;
    }
    case "ticket_themes": {
      const r = periodRange(read.slots, "last_7_days", today);
      const data = await call<Row>("ai_admin_tickets", { p_from: r.from, p_to: r.to });
      facts = {
        title: `Tickets, ${r.label}`,
        figures: [{ label: "Opened", value: String(num(data.opened)) }, { label: "Open now", value: String(num(data.open_now)) }, { label: "First reply overdue now", value: String(num(data.overdue_now)) },
                  ...rows(data.by_category).slice(0, 5).map((c) => ({ label: `Category ${c.category}`, value: String(num(c.tickets)) }))],
        sentences: [`${num(data.opened)} ticket(s) opened ${r.label}${rows(data.by_category).length ? `, most about ${rows(data.by_category)[0].category} (${num(rows(data.by_category)[0].tickets)})` : ""}; ${num(data.open_now)} open now.`],
        tables: [{ title: "By day", columns: ["Day", "Tickets"], rows: rows(data.by_day).map((d) => [String(d.day), num(d.tickets)]) },
                 { title: "By category", columns: ["Category", "Tickets"], rows: rows(data.by_category).map((c) => [String(c.category), num(c.tickets)]) }],
      };
      themeTexts = rows(data.snippets);
      links = [{ label: "Open the inbox", href: "/support" }];
      break;
    }
    case "supplier_performance": {
      const days = read.slots.days ?? 90;
      const data = await call<Row>("admin_supplier_scorecard", { p_days: days });
      const list = rows(data.suppliers).filter((s) => num(s.orders) > 0 || num(s.deliveries) > 0).map((s) => ({
        name: String(s.name), orders: num(s.orders), deliveries: num(s.deliveries),
        on_time: num(s.deliveries) ? Math.round((num(s.on_time) * 1000) / num(s.deliveries)) / 10 : null,
        fill: num(s.ordered_units) ? Math.round((num(s.received_units) * 1000) / num(s.ordered_units)) / 10 : null,
        rejected: num(s.rejected_units), price_changes: num(s.price_changes), claims_open: num(s.claims_open),
      }));
      const ranked = list.filter((s) => s.on_time !== null).sort((a, b) => (a.on_time as number) - (b.on_time as number));
      facts = {
        title: `Suppliers, last ${days} days`,
        figures: list.flatMap((s) => [...(s.on_time !== null ? [{ label: `${s.name} on time`, value: `${s.on_time}%` }] : []), ...(s.fill !== null ? [{ label: `${s.name} fill rate`, value: `${s.fill}%` }] : [])]).slice(0, 12),
        sentences: list.length
          ? [`${list.length} supplier(s) delivered in the last ${days} days.`, ranked.length ? `Least on time: ${ranked[0].name} (${ranked[0].on_time}%); most on time: ${ranked[ranked.length - 1].name} (${ranked[ranked.length - 1].on_time}%).` : "",
             rows(data.price_changes).length ? `${rows(data.price_changes).length} price change(s) above 5%.` : ""].filter(Boolean)
          : [`No supplier orders in the last ${days} days.`],
        tables: [{ title: "Suppliers", columns: ["Supplier", "Orders", "Deliveries", "On time %", "Fill rate %", "Units rejected", "Price changes", "Claims open (Rs)"],
                   rows: list.map((s) => [s.name, s.orders, s.deliveries, s.on_time, s.fill, s.rejected, s.price_changes, rs(s.claims_open)]) }],
      };
      links = [{ label: "Open Supplier scorecard", href: "/buying/scorecard" }];
      break;
    }
    case "stock_lost": {
      const r = periodRange(read.slots, "last_30_days", today);
      const data = await call<Row>("ai_admin_stock_lost", { p_from: r.from, p_to: r.to, p_store_id: store?.id ?? null });
      const t = (data.totals ?? {}) as Row;
      const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      const worstDay = [...rows(data.by_weekday)].sort((a, b) => num(b.value) - num(a.value) || num(b.units) - num(a.units))[0];
      const perStore = new Map<string, number>();
      for (const s of rows(data.stores)) perStore.set(String(s.code), (perStore.get(String(s.code)) ?? 0) + num(s.value));
      const worstStore = [...perStore.entries()].sort((a, b) => b[1] - a[1])[0];
      facts = {
        title: `Stock lost, ${r.label}${at}`,
        figures: [{ label: "Units lost or damaged", value: String(num(t.units)) }, { label: "Value at cost", value: rs(t.value) },
                  ...[...perStore.entries()].map(([k, v]) => ({ label: `${k} lost`, value: rs(v) }))],
        sentences: num(t.units)
          ? [`${num(t.units)} unit(s) lost or damaged ${r.label}${at}, ${rs(t.value)} at cost.`,
             worstStore ? `Most at ${worstStore[0]} (${rs(worstStore[1])}).` : "",
             worstDay ? `The worst day of the week: ${DAYS[num(worstDay.weekday)]} (${num(worstDay.units)} units).` : "",
             rows(data.items).length ? `Lost most: ${rows(data.items).slice(0, 3).map((i) => `${i.name} at ${i.store_code} (${num(i.units)} units)`).join(", ")}.` : ""].filter(Boolean)
          : [`No stock lost or damaged ${r.label}${at}.`],
        tables: [{ title: "By location and kind", columns: ["Location", "Kind", "Lines", "Units", "Value"], rows: rows(data.stores).map((s) => [String(s.code), String(s.kind), num(s.lines), num(s.units), rs(s.value)]) },
                 { title: "Items lost most", columns: ["Item", "Location", "Units", "Value"], rows: rows(data.items).map((i) => [String(i.name), String(i.store_code), num(i.units), rs(i.value)]) }],
      };
      links = [{ label: "Open Stock health", href: "/reports/stock-health" }];
      break;
    }
    case "review_themes": {
      const r = periodRange(read.slots, "last_30_days", today);
      const data = await call<Row>("ai_admin_ratings", { p_from: r.from, p_to: r.to });
      facts = {
        title: `Ratings, ${r.label}`,
        figures: [{ label: "Ratings", value: String(num(data.ratings)) }, ...(data.average !== null ? [{ label: "Average rating", value: String(num(data.average)) }] : []),
                  { label: "Ratings of 1 or 2", value: String(num(data.low)) }],
        sentences: num(data.ratings) ? [`${num(data.ratings)} rating(s) ${r.label}, average ${num(data.average)} out of 5; ${num(data.low)} of 1 or 2.`] : [`No ratings ${r.label}.`],
        tables: [{ title: "By location", columns: ["Location", "Ratings", "Average"], rows: rows(data.stores).map((s) => [String(s.code), num(s.ratings), num(s.average)]) },
                 { title: "By stars", columns: ["Stars", "Ratings"], rows: rows(data.by_rating).map((s) => [num(s.rating), num(s.ratings)]) }],
      };
      themeTexts = rows(data.notes);
      break;
    }
    default:
      return { output: { ...blank(read), kind: "unknown", title: "Summarise what?", reply: "I can summarise today (a daily brief), ticket themes, suppliers, stock lost per store, or customer ratings." } };
  }
  const said = await phrase(ctx.providers, ctx.skipped, facts);
  const output = { ...fromFacts(read, facts, links), reply: said.reply, summary_by_ai: said.by_ai };
  let attempts = said.attempts;
  let provider = said.provider;
  if (themeTexts) {
    const t = await themes(ctx.providers, ctx.skipped, themeTexts);
    if (t?.counted.length) {
      output.tables = [{ title: "Themes (grouped by AI, counted by RATION)", columns: ["Theme", "Texts"], rows: t.counted.map((x) => [x.theme, x.count]) }, ...output.tables];
      if (t.summary) output.reply = `${output.reply} ${t.summary}`.trim();
      output.notes = [...output.notes, `Themes are from the ${themeTexts.length} most recent texts, with phone numbers and e-mail addresses removed.`];
      provider = provider ?? t.provider;
      attempts = [...attempts, ...t.attempts];
    }
  }
  return { output, provider, attempts };
};

// ---------------------------------------------------------------------------------------------
// draft: texts to edit and use, in English (English only until the language upgrade, 25 Nov 2026:
// packages/api OFFERED_LANGUAGES). Names in other languages (topic regional_names) are not drafted.
// ---------------------------------------------------------------------------------------------
const ENGLISH_ONLY = "Drafts are written in English only for now.";
const DRAFT_KIND: Record<string, string> = {
  product_description: "a product description for the RATION catalogue (two or three short sentences: what it is and how it is used; no health claims)",
  offer_text: "a short offer text for customers (app banner or message)",
  announcement: "a short announcement",
  supplier_message: "a short, polite message to the supplier (WhatsApp or e-mail)",
};

const draft = async (ctx: AdminCtx, read: AdminRead, said: string): Promise<Step> => {
  const { call } = ctx;
  if (read.topic === "support_reply") {
    if (!read.slots.ticket_number) return { output: { ...blank(read), kind: "unknown", title: "Which ticket?", reply: "Which ticket? Say its number, for example RTT260000012." } };
    const id = await call<string | null>("ai_admin_ticket_id", { p_ticket_number: read.slots.ticket_number });
    if (!id) return refuse(read, `No ticket ${read.slots.ticket_number}.`);
    const t = await call<Row & { ticket_number: string; messages: { text: string }[] }>("ai_ticket_context", { p_ticket_id: id });
    const indic = t.messages.some((m) => hasIndicScript(m.text ?? ""));
    const r = await route(ctx.providers, ctx.skipped, (p) => ask<Row>(p, { system: SUPPORT_SYSTEM, text: `<ticket>\n${JSON.stringify(t)}\n</ticket>\n\nDraft the agent's next reply to the customer.` }, SUPPORT_SCHEMA), {
      skip: (p) => (indic && p.name === "local" ? "Telugu or Hindi ticket" : null),
    });
    const v = r.value;
    const language = (["te", "hi"].includes(String(v.language)) ? v.language : "en") as Draft["language"];
    return {
      output: {
        ...blank(read), kind: "drafts", title: `Reply to ${t.ticket_number}`, reply: `A reply to ${t.ticket_number} to edit and send from the ticket.`,
        drafts: [{ label: "Reply", language, text: String(v.reply) }], check_before_using: (v.check_before_sending as string[]) ?? [],
        notes: v.suggested_remedy && v.suggested_remedy !== "none" ? [`Suggested remedy: ${v.suggested_remedy} (${v.remedy_reason}). The usual rules and approvals apply.`] : [],
        links: [{ label: `Open ${t.ticket_number}`, href: `/support/${id}` }], subject: { kind: "ticket", id, name: t.ticket_number },
      },
      provider: r.provider, attempts: r.attempts, subjectType: "ticket", subjectId: id,
    };
  }
  if (read.topic === "regional_names") return refuse(read, `${ENGLISH_ONLY} I can draft a product description, an offer or announcement text, a supplier message or a support reply.`);
  if (!read.topic || !DRAFT_KIND[read.topic]) return { output: { ...blank(read), kind: "unknown", title: "Draft what?", reply: "I can draft a support reply, a product description, an offer or announcement text, or a supplier message." } };
  let facts: Row = {};
  let product: Row | null = null;
  if (read.topic === "product_description" || (read.topic === "offer_text" && read.slots.product)) {
    const found = await call<Row[]>("ai_admin_product_facts", { p_query: read.slots.product ?? "" });
    product = found[0] ?? null;
    if (!product && read.topic !== "offer_text") return refuse(read, read.slots.product ? `No product called "${read.slots.product}".` : "Which product?");
    // Prices stay out of product texts; an offer may quote what the admin said.
    if (product) facts = { product: { ...product, mrp: undefined, price: undefined, product_id: undefined } };
  }
  if (read.topic === "supplier_message") {
    const found = await call<Row[]>("ai_admin_supplier_facts", { p_query: read.slots.supplier ?? "" });
    const s = found[0];
    if (!s) return refuse(read, read.slots.supplier ? `No supplier called "${read.slots.supplier}".` : "Which supplier?");
    facts = { supplier: { name: s.name, lead_time_days: s.lead_time_days, open_orders: s.open_orders, late_deliveries_90d: s.late_90d, claims_open: s.claims_open, claims_open_amount_rupees: Math.round(num(s.claims_open_amount) / 100) } };
  }
  const request = { asked: said, details: read.slots.details };
  const allowed = { request, facts };
  const r = await route(ctx.providers, ctx.skipped, (p) => ask<{ drafts: Draft[]; check_before_using: string[] }>(p,
    { system: ADMIN_DRAFT_SYSTEM(DRAFT_KIND[read.topic!]), text: `<request>\n${JSON.stringify(request)}\n</request>\n<facts>\n${JSON.stringify(facts)}\n</facts>` }, ADMIN_DRAFT_SCHEMA, 1500), {
    // In English, and no number the request and the facts do not have (prices, discounts, dates).
    check: (v) => {
      if (v.drafts.some((d) => d.language !== "en" || hasIndicScript(d.text))) return "a draft not in English";
      const stray = v.drafts.flatMap((d) => strayNumbers(d.text, allowed));
      return !v.drafts.length ? "no draft" : stray.length ? `numbers not in the request: ${stray.join(", ")}` : null;
    },
  });
  // Asked for another language: English all the same, and said so.
  const notes = [
    ...(read.slots.language && read.slots.language !== "en" ? [ENGLISH_ONLY] : []),
    ...(r.problem?.startsWith("numbers") ? ["Some numbers in the draft were not in your request: check them before using it."] : []),
  ];
  return {
    output: {
      ...blank(read), kind: "drafts", title: `Draft: ${read.topic.replace(/_/g, " ")}${product ? ` (${product.name})` : ""}`,
      reply: "A draft to edit and use. Nothing is sent or saved until you do.",
      drafts: r.value.drafts.map((d) => ({ label: d.label.slice(0, 60), language: d.language, text: d.text.slice(0, 2000) })),
      check_before_using: r.value.check_before_using.slice(0, 6), notes,
      // What the console's Save buttons need (the product's own edit, Rules > product names).
      subject: product ? { kind: "product", id: String(product.product_id), name: String(product.name) } : null,
      links: product ? [{ label: `Open products (${product.name})`, href: "/products" }] : [],
      ...(product ? { tables: [{ title: "Product", columns: ["Name", "Code", "Pack"], rows: [[String(product.name), (product.item_code as string) ?? null, String(product.unit_label)]] }] } : {}),
    },
    provider: r.provider, attempts: r.attempts, subjectType: read.topic === "product_description" ? "product" : "assistant",
    subjectId: product ? String(product.product_id) : null,
  };
};

// ---------------------------------------------------------------------------------------------
// recommend: stored, decided by a person
// ---------------------------------------------------------------------------------------------
const featureOff = (read: AdminRead, feature: string, e: unknown): Step => {
  const code = e instanceof Error ? e.message.split(":")[0] : String(e);
  return refuse(read, code === "AI_OFF" ? `This kind of suggestion is switched off (AI features > ${feature}).`
    : code === "AI_BUDGET_REACHED" ? "This kind of suggestion has used its budget for the month."
    : code === "AI_LIMIT_REACHED" || code === "AI_TOO_FAST" ? "Too many suggestions of this kind for now. Try again later." : `Not available (${code}).`);
};

const openFeature = async (ctx: AdminCtx, read: AdminRead, feature: string): Promise<{ providers: Provider[]; skipped: Attempt[] } | Step> => {
  try {
    return await ctx.begin(feature);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    return featureOff(read, feature, e);
  }
};
const isStep = (x: unknown): x is Step => !!x && typeof x === "object" && "output" in (x as Row);

const recommend = async (ctx: AdminCtx, who: Who, read: AdminRead, store: Store | null, said: string): Promise<Step> => {
  const { call } = ctx;
  const feature = SERVICE_FEATURE[read.topic ?? ""] ?? "admin_assistant";
  let providers = ctx.providers;
  let skipped = ctx.skipped;
  if (feature !== "admin_assistant") {
    const opened = await openFeature(ctx, read, feature);
    if (isStep(opened)) return opened;
    ({ providers, skipped } = opened);
  }
  const ration = who.stores.filter((s) => s.kind === "dark_store" || s.kind === "godown");
  const rec = (type: string, data: Row) => ({ ...data, type, feature });
  let facts: Facts;
  let recommendation: AdminOutput["recommendation"];
  let links: AdminOutput["links"] = [];
  let subjectId: string | null = store?.id ?? null;
  switch (read.topic) {
    case "reorder": {
      const stores = store ? [store] : ration.slice(0, 6);
      const budget = read.slots.budget_rupees ? Math.round(read.slots.budget_rupees * 100) : null;
      const perStore = await Promise.all(stores.map(async (s) => ({ store: s, rows: await call<Row[]>("admin_reorder_suggestions", { p_store_id: s.id, p_budget: budget }) })));
      const plan = planReorder(perStore);
      facts = reorderFacts(plan);
      recommendation = rec("reorder", plan);
      links = [{ label: "Open Reorder suggestions", href: "/buying/suggestions" }];
      break;
    }
    case "expiry_price_cut": {
      const batches = await call<Row[]>("ai_admin_expiring", { p_store_id: store?.id ?? null, p_days: read.slots.days ?? 5 });
      const cuts = expiryCuts(batches);
      facts = priceFacts("Price cuts for batches near expiry", cuts.items, [
        ...(cuts.expired.length ? [`${cuts.expired.length} batch(es) have already expired: block or write them off in Batches and expiry.`] : []),
        "A cut changes the item's price at that location for every batch; set it back after the batch is sold.",
      ]);
      recommendation = rec("expiry_price_cut", cuts);
      links = [{ label: "Open Batches and expiry", href: "/stock/batches" }];
      break;
    }
    case "price_change": {
      const s = store ?? (ration.length === 1 ? ration[0] : null);
      if (!s || s.kind === "retailer") return refuse(read, "Which RATION location? For example: \"price changes at RC01\".");
      // Context, not a fixed target (price_rules.ts): demand against the forecast, stock and expiry, price sensitivity,
      // cost trend, staples, similar items, unmet demand and market rates, within the owner's guard limits.
      const context = await call<Row>("ai_admin_price_context", { p_store_id: s.id, p_query: read.slots.product, p_limit: 60 });
      const direction = /\b(raise|increase|up|higher|badha|badhao|penchu|perugu)/i.test(said) ? 1 : -1;
      const changes = contextSuggestions(context, { percent: read.slots.percent, direction, product: read.slots.product });
      facts = priceFacts(`Price changes at ${s.code}`, changes.items, [
        ...(read.slots.percent === null ? ["Each suggestion comes from the item's own figures: demand against the forecast, stock and expiry, price sensitivity, cost trend, similar items, unmet demand and market rates."] : []),
        `Within your limits: at most ${changes.guard.max_step_pct}% a step, one change every ${changes.guard.min_days_between} days, ${changes.guard.profit_floor_pct}% over cost (stock near expiry excepted), never above MRP${changes.guard.staples_never_surged ? ", staples never raised for a surge" : ""}.`,
      ]);
      if (changes.items.length) {
        facts.tables.push({ title: "Suggested prices and why", columns: ["Item", "Price now", "Suggested", "Why and expected effect"],
                            rows: changes.items.map((i) => [`${i.name} ${i.unit_label}`.trim(), rs(i.price_now), rs(i.new_price), i.why]) });
      }
      if (changes.skipped.length) facts.notes = [...(facts.notes ?? []), ...changes.skipped.slice(0, 5).map((x) => `${x.name}: ${x.why}`)];
      // Price sensitivity (its own AI feature): how units moved after past price changes, as information beside the suggestion. It changes nothing.
      const sensitivity = await call<Row[]>("ai_admin_price_sensitivity", { p_store_id: s.id, p_query: read.slots.product }).catch(() => [] as Row[]);
      if (sensitivity.length) {
        facts.tables.push({ title: "How units changed after past price changes (information only)", columns: ["Item", "Changed on", "Price before", "Price after", "Units a day before", "Units a day after", "Change in units %", "Confidence"],
                            rows: sensitivity.map((c) => [String(c.name), String(c.changed_on), rs(c.price_before), rs(c.price_after), num(c.units_before), num(c.units_after),
                                                          c.units_change_pct === null || c.units_change_pct === undefined ? null : num(c.units_change_pct), String(c.confidence)]) });
        facts.notes = [...(facts.notes ?? []), "Past price changes are shown as information only; the suggestions use the measured sensitivity where there is one."];
      }
      // The lines are stored as price suggestions (one per item) and decided one by one, here or in Inventory.
      recommendation = rec("price_change", { items: changes.items, price_lines: changes.price_lines });
      subjectId = s.id;
      links = [{ label: "Open Inventory (price suggestions)", href: `/inventory?store=${s.id}` }];
      break;
    }
    case "ticket_priority": {
      const queue = await call<Row[]>("ai_admin_ticket_queue", { p_limit: 300 });
      const picks = ticketOrder(queue);
      facts = {
        title: "Tickets to handle first",
        figures: [{ label: "Open tickets", value: String(queue.length) }, ...picks.tickets.slice(0, 3).map((t) => ({ label: t.ticket_number, value: t.priority }))],
        sentences: picks.tickets.length ? [`Of ${queue.length} open ticket(s), handle first: ${picks.tickets.slice(0, 3).map((t) => `${t.ticket_number} (${t.why})`).join("; ")}.`] : ["No open tickets."],
        tables: [],
      };
      recommendation = rec("ticket_priority", picks);
      links = [{ label: "Open the inbox", href: "/support" }];
      break;
    }
    case "merge_duplicates": {
      const groups = await call<Row[]>("ai_admin_duplicate_products", { p_limit: 20 });
      const merges = duplicateMerges(groups);
      facts = {
        title: "Duplicate products",
        figures: [{ label: "Groups", value: String(merges.groups.length) }],
        sentences: merges.groups.length ? [`${merges.groups.length} group(s) of products look like the same item. Accept hides the duplicates from sale; their history stays.`] : ["No duplicate products found (same barcode, or same name and pack size)."],
        tables: [],
      };
      recommendation = rec("merge_duplicates", merges);
      links = [{ label: "Open Products", href: "/products" }];
      break;
    }
    case "rider_for_order": {
      if (!read.slots.order_number) return { output: { ...blank(read), kind: "unknown", title: "Which order?", reply: "Which order? Say its number, for example RT26482910365571." } };
      let options: Row;
      try {
        options = await call<Row>("ai_admin_rider_options", { p_order_number: read.slots.order_number });
      } catch (e) {
        const m = e instanceof Error ? e.message : "";
        if (/ORDER_NOT_FOUND|FORBIDDEN/.test(m)) return refuse(read, `No order ${read.slots.order_number} at your locations.`);
        throw e;
      }
      const pick = rankRiders(options);
      facts = {
        title: `A rider for ${pick.order_number}`,
        figures: [{ label: "Riders free nearby", value: String(pick.options.length) }],
        sentences: [pick.rider_name ? `Suggested: ${pick.rider_name}. ${pick.why}` : pick.why,
                    pick.auto_assign ? "Auto-assign is on at this location and stays as configured." : "Auto-assign is off at this location."],
        tables: [{ title: "Riders", columns: ["Rider", "On hand", "Metres away", "Delivered today", "Failed in 30 days"], names: [{ column: 0, as: "Rider" }],
                   rows: pick.options.map((r) => [String(r.name), num(r.active_orders), Math.round(num(r.distance_m)), num(r.delivered_today), num(r.failed_30d)]) }],
      };
      recommendation = rec("rider_for_order", pick);
      subjectId = pick.order_id;
      links = [{ label: `Open ${pick.order_number}`, href: `/orders/${pick.order_id}` }];
      // Riders' names stay on screen: no AI summary for this one.
      return { output: { ...fromFacts(read, facts, links), kind: "recommendation", recommendation }, subjectId, feature, keep: true };
    }
    case "staffing": {
      const s = store ?? (ration.length === 1 ? ration[0] : null);
      if (!s) return refuse(read, "Which location? For example: \"staffing for busy hours at RC01\".");
      const busy = await call<Row>("ai_admin_busy_hours", { p_store_id: s.id, p_days: read.slots.days ?? 28 });
      // The store's own rates once enough orders have pick and delivery times; else the fixed ones (staffing_rules.ts).
      const rates = ratesInUse(await call<Row>("ai_admin_staffing_rates", { p_store_id: s.id }).catch(() => null));
      const plan = staffingPlan(busy, rates);
      facts = {
        title: `Staffing for busy hours at ${s.code}`,
        figures: [{ label: "Store staff now", value: String(plan.staff_now) }, { label: "Riders serving it", value: String(plan.riders_now) },
                  { label: "Rates in use", value: `${rates.packer} orders an hour per packer, ${rates.rider} per rider (${rates.learned ? "learned" : "fixed"})` },
                  ...plan.hours.filter((h) => plan.busy_hours.includes(h.hour)).map((h) => ({ label: `${h.hour}:00 packers and riders`, value: `${h.packers} and ${h.riders}` }))],
        sentences: [plan.why, rates.why, "RATION keeps no rota: Accept records your decision; arrange the shifts yourself."],
        tables: [{ title: "Per hour", columns: ["Hour", "Orders a day", "Busiest day", "Packers", "Riders"], rows: plan.hours.map((h) => [`${h.hour}:00`, h.orders_per_day, h.busiest_day, h.packers, h.riders]) }],
      };
      recommendation = rec("staffing", plan);
      subjectId = s.id;
      break;
    }
    default:
      return { output: { ...blank(read), kind: "unknown", title: "Suggest what?", reply: "I can suggest purchase orders, price cuts near expiry, price changes, tickets to handle first, duplicate products, a rider for an order, or staffing." } };
  }
  const ph = await phrase(providers, skipped, facts);
  return {
    output: { ...fromFacts(read, facts, links), kind: "recommendation", reply: ph.reply, summary_by_ai: ph.by_ai, recommendation },
    provider: ph.provider, attempts: ph.attempts, feature, subjectId, keep: true,
  };
};

// ---------------------------------------------------------------------------------------------
// read_document: supplier bills, delivery slips, price lists (photos), then a person checks
// ---------------------------------------------------------------------------------------------
type DocLine = { line_id: string | null; as_printed: string; quantity: number | null; unit_price_paise?: number | null; batch_code: string | null; expiry: string | null; notes: string | null };
const validDay = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null);

const readDocument = async (ctx: AdminCtx, read: AdminRead, image: ReturnType<typeof readImage>): Promise<Step> => {
  const { call, body } = ctx;
  const topic = read.topic ?? "supplier_bill";
  if (!image) return { output: { ...blank(read), kind: "help", title: "Add the photo", reply: "Add a photo of the bill, delivery slip or price list (the camera button), then send." } };
  const feature = SERVICE_FEATURE[topic];
  const opened = await openFeature(ctx, read, feature);
  if (isStep(opened)) return opened;
  // With the vision service on, the text read from the photo goes with it: the local model can then
  // structure a document it cannot see.
  const printed = await documentText(ctx.vision === undefined ? visionFromEnv(Deno.env) : ctx.vision, image);
  if (topic === "price_list") {
    const query = typeof body.supplier === "string" ? body.supplier : read.slots.supplier ?? "";
    const found = await call<Row[]>("ai_admin_supplier_facts", { p_query: query });
    const s = typeof body.supplier_id === "string" ? found.find((x) => x.supplier_id === body.supplier_id) ?? found[0] : found[0];
    if (!s || (!query && !body.supplier_id)) return refuse(read, "Which supplier is the price list from? Say it with the photo, for example \"price list from Test Dairy\".");
    const products = rows(s.products);
    const r = await route(opened.providers, opened.skipped, (p) => ask<{ supplier_name: string | null; valid_from: string | null; lines: (DocLine & { product_id: string | null; supplier_code: string | null; case_size: number | null })[]; notes: string | null }>(p,
      forProvider(p, withDocumentText({ system: PRICE_LIST_SYSTEM, text: `<supplier_products>\n${JSON.stringify({ supplier: s.name, products: products.map((x) => ({ product_id: x.product_id, supplier_code: x.supplier_code, name: x.name, unit: x.unit_label, case_size: x.case_size })) })}\n</supplier_products>\n\nRead the price list in the photo.`, image }, printed)),
      PRICE_LIST_SCHEMA, 4000), { needsImage: !printed });
    const byId = new Map(products.map((x) => [String(x.product_id), x]));
    const byCode = new Map(products.filter((x) => x.supplier_code).map((x) => [String(x.supplier_code).toLowerCase(), x]));
    const lines: Row[] = [];
    const unmatched: Row[] = [];
    for (const l of r.value.lines.slice(0, 200)) {
      const p = (l.product_id && byId.get(l.product_id)) || (l.supplier_code && byCode.get(l.supplier_code.toLowerCase())) || null;
      const price = typeof l.unit_price_paise === "number" && l.unit_price_paise > 0 ? l.unit_price_paise : null;
      if (!p || price === null) {
        unmatched.push({ as_printed: l.as_printed, unit_price: price, notes: l.notes ?? (p ? "price not readable" : "not one of this supplier's products") });
        continue;
      }
      const old = p.last_price === null || p.last_price === undefined ? null : num(p.last_price);
      lines.push({ product_id: p.product_id, name: p.name, unit_label: p.unit_label, supplier_code: l.supplier_code ?? p.supplier_code ?? null, case_size: l.case_size ?? p.case_size,
                   min_order_qty: p.min_order_qty, is_preferred: p.is_preferred, old_price: old, new_price: price,
                   change_pct: old ? Math.round(((price - old) * 1000) / old) / 10 : null, as_printed: l.as_printed });
    }
    const big = lines.filter((l) => l.change_pct !== null && Math.abs(num(l.change_pct)) > 5);
    const recommendation = { type: "supplier_costs", feature, supplier_id: String(s.supplier_id), supplier: String(s.name), valid_from: validDay(r.value.valid_from), lines, unmatched };
    return {
      output: {
        ...blank(read), kind: "recommendation", title: `Price list from ${s.name}`, recommendation,
        reply: `${lines.length} price(s) read for ${s.name}${big.length ? `, ${big.length} changed by more than 5%` : ""}; ${unmatched.length} line(s) not matched. Check each line, then accept to update the supplier's prices.`,
        figures: [{ label: "Prices read", value: String(lines.length) }, { label: "Changed by more than 5%", value: String(big.length) }, { label: "Not matched", value: String(unmatched.length) }],
        notes: r.value.notes ? [r.value.notes] : [], links: [{ label: "Open Suppliers", href: "/buying/suppliers" }],
      },
      provider: r.provider, attempts: r.attempts, feature, subjectType: "supplier_costs", subjectId: String(s.supplier_id), keep: true,
    };
  }
  // A bill or a delivery slip: goods to receive against a purchase order.
  const poArg = typeof body.purchase_order_id === "string" && body.purchase_order_id ? body.purchase_order_id : null;
  let po = poArg ? await call<Row | null>("ai_po_context", { p_id: poArg }) : read.slots.po_number ? await call<Row | null>("ai_admin_po_context", { p_po_number: read.slots.po_number }) : null;
  if (po && poArg) po = { ...po, purchase_order_id: poArg };
  const system = topic === "delivery_slip" ? SLIP_SYSTEM : BILL_SYSTEM;
  const schema = topic === "delivery_slip" ? SLIP_SCHEMA : BILL_SCHEMA;
  const r = await route(opened.providers, opened.skipped, (p) => ask<{ po_number?: string | null; slip_number?: string | null; bill_number?: string | null; lines: DocLine[]; notes: string | null }>(p,
    forProvider(p, withDocumentText({ system, text: `<purchase_order>\n${JSON.stringify(po ?? { lines: [], note: "not known: read the purchase order number from the photo" })}\n</purchase_order>\n\nRead the ${topic === "delivery_slip" ? "delivery slip" : "bill"} in the photo.`, image }, printed)),
    schema, 4000), { needsImage: !printed });
  // The purchase order printed on a slip, when none was chosen.
  if (!po && r.value.po_number) po = await call<Row | null>("ai_admin_po_context", { p_po_number: r.value.po_number });
  if (!po) {
    return {
      output: { ...blank(read), kind: "refusal", title: "Which purchase order?", reply: "I could not tell which purchase order this is for. Choose it (Buying > Purchase orders) or say its number with the photo." },
      provider: r.provider, attempts: r.attempts, feature,
    };
  }
  const poLines = rows(po.lines);
  const known = new Map(poLines.map((l) => [String(l.line_id), l]));
  const matched: Row[] = [];
  const unmatched: Row[] = [];
  for (const l of r.value.lines.slice(0, 100)) {
    const line = l.line_id ? known.get(l.line_id) : undefined;
    const qty = l.quantity !== null && l.quantity >= 0 ? l.quantity : null;
    if (!line || qty === null) {
      unmatched.push({ as_printed: l.as_printed, quantity: qty, notes: l.notes ?? (line ? "quantity not readable" : "not on the purchase order") });
      continue;
    }
    matched.push({
      line_id: line.line_id, name: line.name, unit: line.unit, ordered: num(line.ordered), received_so_far: num(line.received_so_far), received: qty, rejected: 0,
      unit_price: l.unit_price_paise !== undefined && l.unit_price_paise !== null && l.unit_price_paise > 0 ? l.unit_price_paise : null,
      expected_unit_price: line.expected_unit_price_paise ?? null, batch_code: l.batch_code, expiry: validDay(l.expiry), as_printed: l.as_printed,
    });
  }
  const reference = r.value.slip_number ?? r.value.bill_number ?? null;
  const recommendation = { type: "receive_goods", feature, document: topic, purchase_order_id: String(po.purchase_order_id), po_number: String(po.po_number), status: String(po.status), bill_reference: reference, lines: matched, unmatched };
  return {
    output: {
      ...blank(read), kind: "recommendation", title: `${topic === "delivery_slip" ? "Delivery slip" : "Bill"} for ${po.po_number}`, recommendation,
      reply: `${matched.length} line(s) of ${po.po_number} read, ${unmatched.length} not matched. Check the quantities, then accept to record the goods received.`,
      figures: [{ label: "Lines read", value: String(matched.length) }, { label: "Not matched", value: String(unmatched.length) }],
      notes: [...(r.value.notes ? [r.value.notes] : []), ...(po.status !== "sent" && po.status !== "partly_received" ? [`${po.po_number} is ${po.status}: only sent orders can be received.`] : [])],
      links: [{ label: `Open ${po.po_number}`, href: "/buying/orders" }],
    },
    provider: r.provider, attempts: r.attempts, feature, subjectType: "receive_goods", subjectId: String(po.purchase_order_id), keep: true,
  };
};
