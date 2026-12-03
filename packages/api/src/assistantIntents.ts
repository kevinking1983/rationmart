/**
 * The shopping assistant beyond adding items: what to show for each intent the AI recognised, and
 * how a confirmed change is made. The same in the app, the website and B2B ordering.
 *
 * Company rule (CLAUDE.md): the AI only said WHAT the customer wants (voice_order: intent + slots).
 * Everything shown here comes from RATION's database, read with the customer's own session through
 * the functions the apps already use (AssistData), or from fixed sentences (assistantAnswers.ts).
 * None of it goes to the AI. Anything that changes the cart, an order, money, a ticket or an
 * account is a card with Accept / Edit / Reject; Accept calls the same function the customer would
 * use themselves (AssistEffects). Information is served without a decision.
 *
 * Pure logic with injected data and effects: tested in node (scripts/assistant-intents.test.mjs).
 */
import type { FeeRules, OrderStatus } from "@ration/shared";

import type { Address } from "./addresses";
import type { AssistSlots, HelpTopic, OrderCandidate, OrderLine, ProblemKind, VoiceOrder } from "./ai";
import { type Answers, answersFor } from "./assistantAnswers";
import { ASSISTANT_LANGUAGES, OFFERED_LANGUAGES, type AssistantLang, phrasesFor } from "./assistantLanguages";
import type { Product } from "./catalog";
import type { Coupon } from "./coupons";
import type { Order } from "./orders";
import type { CustomerPreferences, RelatedItem, SubstitutionMode } from "./preferences";
import type { WalletTx } from "./profile";
import type { ServingStore, Section } from "./stores";
import type { Ticket, TicketItem } from "./support";
import type { Freshness, PlanSuggestion, SavedPlan } from "./usp";

/**
 * What the shopping assistant's AI may say the customer wants (one of these), with the words it
 * pulled out (AssistSlots, and items in the add_items shape). The AI never answers: RATION does,
 * from its own data and fixed sentences. Same list as supabase/functions/ai-assist/prompts.ts.
 */
export const ASSIST_INTENTS = [
  "add_items", "change_cart", "reorder", "recipe", "budget_basket", "substitute", "search",
  "price", "availability", "cheaper_option", "brands_sizes", "veg_check", "freshness",
  "track_order", "cancel_order", "order_history", "rate_order",
  "report_problem",
  "wallet_balance", "refund_status", "offers", "apply_coupon",
  "choose_address", "delivery_fee", "store_hours", "delivery_area",
  "substitution_preference", "notify_me", "pairing",
  "help", "change_language",
  "checkout",
  "shop_catalogue",
  "small_talk", "unknown",
] as const;
export type AssistIntent = (typeof ASSIST_INTENTS)[number];

// ---------------------------------------------------------------------------------------------
// What the screens give (the customer's own data, read with their session) and do
// ---------------------------------------------------------------------------------------------

export interface CartLineInfo {
  product_id: string;
  name: string;
  unit_label: string;
  quantity: number;
  price: number;
}

export interface AssistData {
  section: Section;
  /** The location being shopped (B2B: the supplier shop); null when the address is not served. */
  store: ServingStore | null;
  /** The customer chose a delivery location. */
  located: boolean;
  cart: CartLineInfo[];
  couponCode: string | null;
  /** The small-order fee (@ration/shared SMALL_ORDER_FEE): used only without feeRules. */
  smallOrderFee: number;
  /**
   * pricing build (0141): the store's fees and minimum (Console > Pricing and margins). Given, the
   * answer names the minimum order, the small cart fee and free delivery from them; not given, the
   * store's three legacy numbers as before.
   */
  feeRules?: () => Promise<FeeRules | null>;
  orders: () => Promise<Order[]>;
  /** Fresh price and stock at the location. */
  products: (ids: string[]) => Promise<Product[]>;
  walletBalance: () => Promise<number>;
  /** The Wallet switch (0114): while Off the assistant never mentions the wallet. Not given: On. */
  walletOn?: () => Promise<boolean>;
  walletTransactions: () => Promise<WalletTx[]>;
  tickets: () => Promise<Ticket[]>;
  coupons: () => Promise<Coupon[]>;
  addresses: () => Promise<Address[]>;
  preferences: () => Promise<CustomerPreferences>;
  plan: () => Promise<SavedPlan | null>;
  planSuggest: (budgetPaise: number, people: number) => Promise<PlanSuggestion>;
  freshness: (productId: string) => Promise<Freshness | null>;
  related: (productIds: string[]) => Promise<RelatedItem[]>;
  /** Hours after delivery during which item problems can be reported (support settings). */
  complaintWindowHours: () => Promise<number>;
  now?: () => number;
}

/** The human path: each is what the customer's own button does. */
export interface AssistEffects {
  /** Sets a cart line's quantity (0 removes it), as the cart's + / − / remove buttons do. */
  setCartQuantity: (productId: string, quantity: number) => Promise<void> | void;
  applyCoupon: (code: string) => Promise<void> | void;
  chooseAddress: (address: Address) => Promise<void> | void;
  savePreferences: (prefs: CustomerPreferences) => Promise<void>;
  stockAlert: (storeId: string, productId: string) => Promise<void>;
  setPairing: (productId: string, suggestId: string) => Promise<void>;
  setLanguage: (lang: AssistantLang) => void;
  rateOrder: (orderId: string, rating: number) => Promise<void>;
  /** Raises the help request (create_support_ticket); returns its id. */
  sendTicket: (input: { order_id: string; category: string; body: string; items: TicketItem[] }) => Promise<string>;
  openCheckout: (pay: PayChoice | null) => void;
}

export type PayChoice = "online" | "cod" | "ration_wallet";

// ---------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------

/** Where a card's links go; each app maps these to its own screens. */
export type AssistRoute =
  | { page: "order"; id: string }
  | { page: "orders" }
  | { page: "help" }
  | { page: "help_new"; order?: string; category?: string }
  | { page: "ticket"; id: string }
  | { page: "wallet" }
  | { page: "memory" }
  | { page: "plan" }
  | { page: "location" }
  | { page: "checkout" }
  | { page: "home" }
  | { page: "refunds" }
  | { page: "search"; q: string };

export interface AssistLink {
  label: string;
  to: AssistRoute;
}

/** A product as the database gave it (name, size, price, stock). */
export interface CardProduct {
  product_id: string;
  name: string;
  unit: string;
  price: number;
  mrp: number;
  available: boolean;
  is_veg: boolean | null;
  /** Paise per kg / litre / piece, when known. */
  unit_price: number | null;
  per: "kg" | "l" | "pc" | null;
}

/** A change waiting for the customer's yes. */
export type AssistChange =
  | { type: "cart_quantity"; product_id: string; name: string; from: number; quantity: number }
  | { type: "coupon"; code: string }
  | { type: "address"; address: Address; label: string }
  | { type: "substitution"; mode: SubstitutionMode; prefs: CustomerPreferences }
  | { type: "stock_alert"; store_id: string; product_id: string; name: string }
  | { type: "pairing"; product_id: string; suggest_id: string; name: string; suggest_name: string }
  | { type: "language"; lang: AssistantLang }
  | { type: "rating"; order_id: string; order_number: string; rating: number }
  | { type: "checkout"; pay: PayChoice | null; address: Address | null };

export interface TicketDraft {
  order_id: string;
  order_number: string;
  category: string;
  items: { order_item_id: string; name: string; unit_label: string; quantity: number; chosen: boolean }[];
  body: string;
}

interface CardBase {
  intent: AssistIntent;
  /** The AI suggestion this came from (decided when the customer accepts, edits or rejects). */
  recommendationId: string | null;
  /** The answer, in the customer's language (also spoken). */
  rows: string[];
  links: AssistLink[];
}
export type AssistCard =
  | (CardBase & { kind: "info" })
  | (CardBase & { kind: "products"; products: CardProduct[]; storeId: string; notify: CardProduct | null })
  | (CardBase & { kind: "confirm"; change: AssistChange; choices: { label: string; change: AssistChange }[]; edited: boolean })
  | (CardBase & { kind: "ticket"; draft: TicketDraft; edited: boolean });

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const rupees = (paise: number): string => {
  const r = paise / 100;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: Number.isInteger(r) ? 0 : 2 }).format(r);
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h)) return hhmm;
  return new Date(Date.UTC(2000, 0, 1, h, m || 0)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
};
const label = (c: { name: string; brand?: string | null }) => (c.brand && !c.name.toLowerCase().startsWith(c.brand.toLowerCase()) ? `${c.brand} ${c.name}` : c.name);
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1).map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
/** Every word of the term is in the name ("toor dal" in "Tata Toor Dal 1 kg"). */
const nameHas = (name: string, term: string) => {
  const n = words(name);
  const t = words(term);
  return t.length > 0 && t.every((w) => n.includes(w));
};
const ACTIVE: OrderStatus[] = ["pending_payment", "awaiting_confirmation", "awaiting_customer", "placed", "accepted", "packing", "ready", "picked_up", "out_for_delivery"];

const cardProduct = (c: OrderCandidate): CardProduct => ({
  product_id: c.product_id,
  name: label(c),
  unit: c.unit,
  price: c.price,
  mrp: c.mrp,
  available: c.available,
  is_veg: c.is_veg,
  unit_price: c.unit_price ?? null,
  per: null,
});

/** "kg", "l" or "pc" for a price per unit, from the pack's label. */
const perOf = (unit: string): "kg" | "l" | "pc" => (/\b(ml|l|ltr|litre|liter)\b/i.test(unit) ? "l" : /\b(g|gm|kg|gram|grams)\b/i.test(unit) ? "kg" : "pc");

const priceText = (a: Answers, p: CardProduct) => `${p.unit}, ${rupees(p.price)}${p.unit_price ? ` (${rupees(p.unit_price)} ${a.per[p.per ?? perOf(p.unit)]})` : ""}`;

/** Reads an item the customer named: the in-stock product that fits best, or the first one. */
const bestOf = (line: OrderLine): OrderCandidate | undefined =>
  line.candidates.find((c) => c.product_id === line.choice) ?? line.candidates.find((c) => c.available) ?? line.candidates[0];

const itemName = (line: OrderLine, lang: AssistantLang) => (lang === "en" ? line.search_terms[0] : line.search_terms[1] ?? line.search_terms[0]) ?? line.as_said;

const info = (intent: AssistIntent, rows: string[], links: AssistLink[] = [], recommendationId: string | null = null): AssistCard => ({ kind: "info", intent, rows, links, recommendationId });

const PROBLEM_CATEGORY: Record<ProblemKind, string> = {
  missing: "missing_item",
  damaged: "damaged_item",
  wrong_item: "wrong_item",
  late: "late_delivery",
  quality: "quality",
  other: "other",
};

/** The customer's orders for this section (B2B: from this shop), newest first. */
const sectionOrders = async (data: AssistData): Promise<Order[]> => {
  const all = await data.orders();
  const mine = all.filter((o) => o.channel === data.section);
  return data.section === "b2b" && data.store ? mine.filter((o) => o.store_id === data.store!.id) : mine;
};

/** An order number without case, spaces or hyphens ("rt26 4829 1036 5571" and "RT26482910365571" are the same). */
const plainNumber = (n: string) => n.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * The order the customer means, among their own orders only (`orders` is what the app read with the
 * customer's session). An order number said picks that order (in full, or its last digits, at least
 * four); a number that is not one of theirs finds nothing, never another order. With no number,
 * the first order that fits.
 */
export const findOrder = (orders: Order[], slots: AssistSlots | null | undefined, pick: (o: Order) => boolean = () => true): Order | undefined => {
  if (slots?.order_number) {
    const n = plainNumber(slots.order_number);
    if (!n) return orders.find(pick);
    return orders.find((o) => plainNumber(o.order_number) === n) ?? (/^\d{4,}$/.test(n) ? orders.find((o) => plainNumber(o.order_number).endsWith(n)) : undefined);
  }
  return orders.find(pick);
};

/** Lines (in the voice-order shape) for products the customer already chose (a past order, a list, a basket). */
export const productLines = (items: { product_id: string; quantity: number; as_said: string }[], products: Product[]): OrderLine[] =>
  items
    .map((it): OrderLine | null => {
      const p = products.find((x) => x.id === it.product_id);
      if (!p) return { as_said: it.as_said, quantity: it.quantity, unit: null, search_terms: [it.as_said], status: "missing", choice: null, why: null, candidates: [], ai: false };
      const available = p.available > 0 && p.orderable;
      const candidate: OrderCandidate = {
        product_id: p.id, slug: p.slug, name: p.name, brand: p.brand_name, unit: p.unit_label, price: p.price, mrp: p.mrp, available,
        image: p.images[0] ?? null, is_veg: p.is_veg, packs: Math.max(1, Math.min(50, Math.round(it.quantity))), size_match: true, usual: true,
      };
      return { as_said: it.as_said, quantity: it.quantity, unit: null, search_terms: [p.name], status: available ? "clear" : "missing", choice: available ? p.id : null, why: available ? "usual" : null, candidates: [candidate], ai: false };
    })
    .filter((l): l is OrderLine => l !== null);

// ---------------------------------------------------------------------------------------------
// Resolving an intent
// ---------------------------------------------------------------------------------------------

/** What resolve gives back: either lines for the add-to-cart flow (with a lead sentence), or a card. */
export type Resolution =
  | { kind: "lines"; order: VoiceOrder; lead: string[]; recommendationId: string | null }
  | { kind: "card"; card: AssistCard; say: string };

const card = (c: AssistCard, say?: string): Resolution => ({ kind: "card", card: c, say: say ?? c.rows.join(" ") });

/** Intents that go straight to the add-to-cart flow with the lines the server matched. */
export const LINE_INTENTS = new Set<AssistIntent>(["add_items", "recipe"]);

export const resolve = async (lang: AssistantLang, read: VoiceOrder, recommendationId: string | null, data: AssistData): Promise<Resolution> => {
  const a = answersFor(lang);
  const intent: AssistIntent = read.kind ?? (read.intent === "search" ? "search" : "add_items");
  const s = read.slots ?? null;
  const rec = recommendationId;
  const storeId = data.store?.id ?? "";
  const lines = read.lines ?? [];
  const first = lines[0];
  const fresh = data.now?.() ?? Date.now();

  switch (intent) {
    // ---------------------------------------------------------------- shopping
    case "add_items":
    case "search":
      return { kind: "lines", order: read, lead: [], recommendationId: rec };
    case "recipe":
      return { kind: "lines", order: { ...read, intent: "add" }, lead: s?.dish ? [a.recipe(s.dish, s.servings ?? s.people)] : [], recommendationId: rec };

    case "reorder": {
      if (s?.order_ref === "monthly_list") {
        const plan = await data.plan();
        if (!plan?.items.length) return card(info(intent, [a.noMonthlyList], [{ label: "Monthly ration", to: { page: "plan" } }], rec));
        const products = await data.products(plan.items.map((i) => i.product_id));
        const order: VoiceOrder = { intent: "add", kind: "reorder", search: null, unclear: [], lines: productLines(plan.items.map((i) => ({ ...i, as_said: products.find((p) => p.id === i.product_id)?.name ?? "" })), products) };
        return { kind: "lines", order, lead: [a.monthlyList], recommendationId: rec };
      }
      const orders = await sectionOrders(data);
      const past = findOrder(orders, s, (o) => o.status !== "cancelled" && o.order_items.length > 0);
      if (!past) return card(info(intent, [a.noPastOrder], [{ label: "Orders", to: { page: "orders" } }], rec));
      const items = past.order_items.filter((i) => i.quantity > 0).map((i) => ({ product_id: i.product_id, quantity: i.quantity, as_said: i.name }));
      const products = await data.products(items.map((i) => i.product_id));
      return { kind: "lines", order: { intent: "add", kind: "reorder", search: null, unclear: [], lines: productLines(items, products) }, lead: [a.reorderFrom(past.order_number)], recommendationId: rec };
    }

    case "budget_basket": {
      if (!s?.amount_rupees || !storeId) return card(info(intent, [a.unknown, a.canDo], [], rec));
      const saved = await data.plan().catch(() => null);
      const people = s.people ?? s.servings ?? saved?.people ?? 1;
      const plan = await data.planSuggest(Math.round(s.amount_rupees * 100), people);
      const products = await data.products(plan.items.map((i) => i.product_id));
      const order: VoiceOrder = { intent: "add", kind: "budget_basket", search: null, unclear: [], lines: productLines(plan.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, as_said: i.name })), products) };
      const lead = [a.basketFor(rupees(Math.round(s.amount_rupees * 100))), ...(plan.left_out.length ? [a.leftOut(plan.left_out.length)] : [])];
      return { kind: "lines", order, lead, recommendationId: rec };
    }

    case "change_cart": {
      const rows: string[] = [];
      for (const line of lines.length ? lines : []) {
        const ids = new Set(line.candidates.map((c) => c.product_id));
        const inCart = data.cart.find((c) => ids.has(c.product_id)) ?? data.cart.find((c) => line.search_terms.some((t) => nameHas(c.name, t)));
        if (!inCart) {
          rows.push(a.notInCart(itemName(line, lang)));
          continue;
        }
        const remove = s?.cart_action === "remove" || line.quantity === 0;
        const want = remove ? 0 : Math.max(1, Math.min(50, Math.round(line.unit === null || line.unit === "pack" || line.unit === "piece" ? line.quantity ?? inCart.quantity : line.candidates.find((c) => c.product_id === inCart.product_id)?.packs ?? line.quantity ?? 1)));
        const change: AssistChange = { type: "cart_quantity", product_id: inCart.product_id, name: inCart.name, from: inCart.quantity, quantity: want };
        const say = remove ? a.removeItem(inCart.name) : a.setQuantity(inCart.name, inCart.quantity, want);
        return card({ kind: "confirm", intent, recommendationId: rec, rows: [...rows, say], links: [], change, choices: [], edited: false });
      }
      return card(info(intent, rows.length ? rows : [a.unknown], [], rec));
    }

    case "substitute":
    case "availability":
    case "notify_me": {
      if (!first) return card(info(intent, [a.unknown], [], rec));
      const asked = first.candidates[0];
      const name = itemName(first, lang);
      const inStock = first.candidates.filter((c) => c.available);
      const wanted = first.candidates.find((c) => !c.available) ?? (inStock.length ? undefined : asked);
      if (!first.candidates.length) return card(info(intent, [a.notSold(name)], [{ label: "Search", to: { page: "search", q: name } }], rec));
      if (intent === "notify_me" && wanted && !inStock.some((c) => c.product_id === wanted.product_id)) {
        const change: AssistChange = { type: "stock_alert", store_id: storeId, product_id: wanted.product_id, name: label(wanted) };
        return card({ kind: "confirm", intent, recommendationId: rec, rows: [a.notifyAsk(label(wanted), data.store?.name ?? "RationMart")], links: [{ label: "What RationMart remembers", to: { page: "memory" } }], change, choices: [], edited: false });
      }
      if (intent === "availability" && asked?.available) {
        return card({ kind: "products", intent, recommendationId: rec, storeId, rows: [a.inStock(label(asked)), a.price(label(asked), priceText(a, cardProduct(asked)))], links: [], products: [cardProduct(asked)], notify: null });
      }
      if (intent === "notify_me" && asked?.available) {
        return card({ kind: "products", intent, recommendationId: rec, storeId, rows: [a.inStockNow(label(asked))], links: [], products: [cardProduct(asked)], notify: null });
      }
      // Out of stock (or asked for something instead): the in-stock options, cheapest per kg first, and "tell me when it is back".
      const out = wanted ?? asked;
      const options = inStock.filter((c) => c.product_id !== out?.product_id).slice(0, 4).map(cardProduct);
      const rows = out && !out.available ? [options.length ? a.insteadOf(label(out)) : a.outOfStock(label(out))] : [options.length ? a.insteadOf(name) : a.noneLike(name)];
      if (!options.length && out) rows.push(a.notifyAsk(label(out), data.store?.name ?? "RationMart"));
      return card({ kind: "products", intent, recommendationId: rec, storeId, rows, links: [], products: options, notify: out && !out.available ? cardProduct(out) : null });
    }

    case "price":
    case "cheaper_option":
    case "brands_sizes":
    case "veg_check":
    case "freshness": {
      if (!first || !first.candidates.length) return card(info(intent, [a.notSold(first ? itemName(first, lang) : "")], [], rec));
      const name = itemName(first, lang);
      const products = first.candidates.map(cardProduct).map((p) => ({ ...p, per: p.unit_price ? perOf(p.unit) : null }));
      const top = bestOf(first)!;
      const topCard = products.find((p) => p.product_id === top.product_id)!;
      let rows: string[];
      if (intent === "price") {
        rows = [a.price(label(top), priceText(a, topCard)), ...(top.mrp > top.price ? [a.mrp(rupees(top.mrp))] : []), ...(top.available ? [] : [a.outOfStock(label(top))])];
      } else if (intent === "cheaper_option") {
        const cheapest = products.find((p) => p.available) ?? products[0];
        rows = [a.cheapest(cheapest.name, priceText(a, cheapest))];
      } else if (intent === "brands_sizes") {
        rows = [a.options(name, products.map((p) => `${p.name} ${p.unit}`).join("; "))];
      } else if (intent === "veg_check") {
        rows = [top.is_veg === true ? a.veg(label(top)) : top.is_veg === false ? a.nonVeg(label(top)) : a.vegUnknown(label(top))];
      } else {
        const f = await data.freshness(top.product_id).catch(() => null);
        rows = f ? [a.fresh(label(top), f.days), ...(f.fresh_until ? [a.freshUntil(day(f.fresh_until))] : [])] : [a.freshUnknown(label(top))];
      }
      const shown = intent === "cheaper_option" ? products.slice(0, 4) : intent === "brands_sizes" ? products : [topCard];
      return card({ kind: "products", intent, recommendationId: rec, storeId, rows, links: [], products: shown, notify: null });
    }

    case "pairing": {
      const chosen = lines.map(bestOf).filter((c): c is OrderCandidate => !!c && c.available);
      if (chosen.length >= 2) {
        const change: AssistChange = { type: "pairing", product_id: chosen[0].product_id, suggest_id: chosen[1].product_id, name: label(chosen[0]), suggest_name: label(chosen[1]) };
        return card({ kind: "confirm", intent, recommendationId: rec, rows: [phrasesFor(lang).pair(label(chosen[1]), label(chosen[0]))], links: [{ label: "What RationMart remembers", to: { page: "memory" } }], change, choices: [], edited: false });
      }
      if (!chosen.length) return card(info(intent, [a.notSold(first ? itemName(first, lang) : "")], [], rec));
      const related = await data.related([chosen[0].product_id]).catch(() => []);
      const products = related.length ? await data.products(related.map((r) => r.product_id)) : [];
      const shown: CardProduct[] = products.filter((p) => p.available > 0).map((p) => ({ product_id: p.id, name: p.name, unit: p.unit_label, price: p.price, mrp: p.mrp, available: true, is_veg: p.is_veg, unit_price: null, per: null }));
      return card({ kind: "products", intent, recommendationId: rec, storeId, rows: [shown.length ? a.goesWith(label(chosen[0])) : a.nothingGoesWith(label(chosen[0]))], links: [], products: shown, notify: null });
    }

    // ---------------------------------------------------------------- orders
    case "track_order": {
      const orders = await data.orders();
      const active = s?.order_number ? findOrder(orders, s) : undefined;
      const list = active ? [active] : orders.filter((o) => ACTIVE.includes(o.status)).slice(0, 3);
      if (!list.length) return card(info(intent, [a.noActiveOrder], [{ label: "Orders", to: { page: "orders" } }], rec));
      const rows = list.flatMap((o) => [
        a.orderStatus(o.order_number, a.status[o.status]),
        ...(ACTIVE.includes(o.status) && o.slot_start && o.slot_end ? [a.slot(`${day(o.slot_start)}, ${time(o.slot_start)}–${time(o.slot_end)}`)] : ACTIVE.includes(o.status) && o.promised_at ? [a.expectedBy(time(o.promised_at))] : []),
      ]);
      return card(info(intent, rows, list.map((o) => ({ label: o.order_number, to: { page: "order", id: o.id } })), rec));
    }

    case "cancel_order": {
      // Once ordered is ordered: no cancelling. Offer to track the order or report a problem instead.
      const orders = await data.orders().catch(() => [] as Order[]);
      const o = findOrder(orders, s, (x) => ACTIVE.includes(x.status)) ?? orders[0];
      const links: AssistLink[] = o
        ? [{ label: o.order_number, to: { page: "order", id: o.id } }, { label: "Help", to: { page: "help_new", order: o.id } }]
        : [{ label: "Help", to: { page: "help" } }];
      return card(info(intent, [a.cannotCancel], links, rec));
    }

    case "order_history": {
      const orders = (await data.orders()).slice(0, 5);
      if (!orders.length) return card(info(intent, [a.noOrders], [], rec));
      const rows = [a.history(orders.length), ...orders.map((o) => `${o.order_number} · ${day(o.created_at)} · ${rupees(o.total)} · ${a.status[o.status]}`)];
      return card(info(intent, rows, [{ label: "Orders", to: { page: "orders" } }], rec), a.history(orders.length));
    }

    case "rate_order": {
      const orders = await data.orders();
      const recent = (o: Order) => o.status === "delivered" && !!o.delivered_at && Date.parse(o.delivered_at) > fresh - 14 * 86400_000;
      const o = findOrder(orders.filter(recent), s, recent);
      if (!o) return card(info(intent, [a.nothingToRate], [], rec));
      const stars = s?.rating ?? 5;
      const change = (r: number): AssistChange => ({ type: "rating", order_id: o.id, order_number: o.order_number, rating: r });
      return card({
        kind: "confirm", intent, recommendationId: rec, rows: [s?.rating ? a.rateConfirm(o.order_number, stars) : a.rateAsk(o.order_number)], links: [],
        change: change(stars), choices: [1, 2, 3, 4, 5].map((r) => ({ label: "★".repeat(r), change: change(r) })), edited: false,
      });
    }

    // ---------------------------------------------------------------- problems
    case "report_problem": {
      const problem: ProblemKind = s?.problem ?? "other";
      const orders = await data.orders();
      // A number said must be one of the customer's orders; with none, the latest delivered one (or the latest).
      const o = findOrder(orders, s, problem === "late" ? () => true : (x) => x.status === "delivered") ?? (problem === "late" || s?.order_number ? undefined : orders[0]);
      if (!o) return card(info(intent, [a.noOrderForProblem], [{ label: "Help", to: { page: "help" } }], rec));
      const named = lines.flatMap((l) => l.search_terms.slice(0, 2));
      const items = o.order_items.filter((i) => i.quantity > 0 && i.change !== "removed").map((i) => ({
        order_item_id: i.id, name: i.name, unit_label: i.unit_label, quantity: i.quantity,
        chosen: problem !== "late" && (named.some((t) => nameHas(i.name, t)) || lines.some((l) => l.candidates.some((c) => c.product_id === i.product_id))),
      }));
      const draft: TicketDraft = { order_id: o.id, order_number: o.order_number, category: PROBLEM_CATEGORY[problem], items, body: "" };
      draft.body = ticketBody(lang, draft, problem);
      const window = await data.complaintWindowHours().catch(() => 24);
      const late = problem !== "late" && problem !== "other" && (o.status !== "delivered" || !o.delivered_at || Date.parse(o.delivered_at) < fresh - window * 3600_000);
      const links: AssistLink[] = [{ label: o.order_number, to: { page: "order", id: o.id } }, { label: "Help", to: { page: "help_new", order: o.id, category: draft.category } }];
      if (late) return card(info(intent, [a.noOrderForProblem], links, rec));
      return card({ kind: "ticket", intent, recommendationId: rec, rows: [a.ticketDraft(o.order_number)], links, draft, edited: false });
    }

    // ---------------------------------------------------------------- money
    case "wallet_balance":
      if (!(await walletIsOn(data))) return card(info(intent, [a.walletOff], [{ label: "Help", to: { page: "help" } }], rec));
      return card(info(intent, [a.wallet(rupees(await data.walletBalance()))], [{ label: "Wallet", to: { page: "wallet" } }], rec));

    case "refund_status": {
      const walletOn = await walletIsOn(data);
      const [tickets, txs] = await Promise.all([data.tickets().catch(() => [] as Ticket[]), walletOn ? data.walletTransactions().catch(() => [] as WalletTx[]) : Promise.resolve([] as WalletTx[])]);
      const status = (t: Ticket) => (t.status === "waiting_approval" ? a.ticketStatus.waiting : t.status === "waiting_customer" ? a.ticketStatus.replied : t.status === "resolved" || t.status === "closed" ? a.ticketStatus.resolved : a.ticketStatus.open);
      const open = tickets.filter((t) => t.status !== "closed").slice(0, 3);
      const refunds = txs.filter((t) => t.kind === "refund" && t.amount > 0).slice(0, 3);
      if (!open.length && !refunds.length) return card(info(intent, [a.noRefunds], [{ label: "Help", to: { page: "help" } }], rec));
      const rows = [a.refundsIntro, ...refunds.map((t) => a.refundToWallet(rupees(t.amount), day(t.created_at))), ...open.map((t) => a.request(t.ticket_number, status(t)))];
      return card(info(intent, rows, [...open.map((t) => ({ label: t.ticket_number, to: { page: "ticket", id: t.id } as AssistRoute })), ...(walletOn ? [{ label: "Wallet", to: { page: "wallet" } as AssistRoute }] : [])], rec));
    }

    case "offers": {
      if (data.section === "b2b") return card(info(intent, [a.noOffers], [], rec));
      const coupons = await data.coupons();
      if (!coupons.length) return card(info(intent, [a.noOffers], [], rec));
      const rows = [a.offersIntro, ...coupons.slice(0, 6).map((c) => [a.offer(c.code, c.title), c.min_order_amount > 0 ? a.minOrderFor(rupees(c.min_order_amount)) : null, c.first_order_only ? a.firstOrderOnly : null].filter(Boolean).join(", "))];
      return card(info(intent, rows, [{ label: "Checkout", to: { page: "checkout" } }], rec), `${a.offersIntro} ${coupons.slice(0, 3).map((c) => c.code).join(", ")}`);
    }

    case "apply_coupon": {
      if (data.section === "b2b") return card(info(intent, [a.noOffers], [], rec));
      const coupons = await data.coupons();
      const code = s?.coupon_code ?? "";
      const c = coupons.find((x) => x.code.toUpperCase() === code) ?? (coupons.length === 1 && !code ? coupons[0] : undefined);
      if (!c) {
        const list = coupons.slice(0, 4).map((x) => x.code).join(", ");
        return card(info(intent, [code ? a.noCoupon(code) : a.unknown, ...(list ? [`${a.offersIntro} ${list}`] : [a.noOffers])], [], rec));
      }
      const subtotal = data.cart.reduce((n, l) => n + l.price * l.quantity, 0);
      const rows = [a.applyCoupon(c.code), ...(subtotal < c.min_order_amount ? [a.couponMore(rupees(c.min_order_amount - subtotal))] : [])];
      return card({
        kind: "confirm", intent, recommendationId: rec, rows, links: [], change: { type: "coupon", code: c.code },
        choices: coupons.map((x) => ({ label: `${x.code}: ${x.title}`, change: { type: "coupon", code: x.code } as AssistChange })), edited: false,
      });
    }

    // ---------------------------------------------------------------- delivery and the store
    case "choose_address": {
      const addresses = await data.addresses();
      if (!addresses.length) return card(info(intent, [a.noAddress], [{ label: "Address", to: { page: "location" } }], rec));
      const name = (x: Address) => (x.label === "other" ? x.line1 : `${x.label.charAt(0).toUpperCase()}${x.label.slice(1)}: ${x.line1}`);
      const hint = (s?.address_hint ?? "").toLowerCase();
      const office = /office|work|daftar|offic/.test(hint);
      const home = /home|house|ghar|illu|veedu|mane|vīṭu|घर|ఇల్లు|ఇంటి|வீடு|ಮನೆ|വീട്|ঘর|ઘર|ਘਰ|ଘର|گھر/.test(hint);
      const hit = addresses.find((x) => (office && x.label === "work") || (home && x.label === "home"))
        ?? addresses.find((x) => hint && `${x.line1} ${x.line2 ?? ""} ${x.landmark ?? ""}`.toLowerCase().includes(hint))
        ?? addresses.find((x) => x.is_default) ?? addresses[0];
      const change = (x: Address): AssistChange => ({ type: "address", address: x, label: name(x) });
      return card({ kind: "confirm", intent, recommendationId: rec, rows: [a.chooseAddress(name(hit))], links: [], change: change(hit), choices: addresses.map((x) => ({ label: name(x), change: change(x) })), edited: false });
    }

    case "delivery_fee": {
      const st = data.store;
      if (!st) return card(info(intent, [data.located ? a.noDelivery : a.noLocation], [{ label: "Location", to: { page: "location" } }], rec));
      const subtotal = data.cart.reduce((n, l) => n + l.price * l.quantity, 0);
      const rules = data.feeRules ? await data.feeRules().catch(() => null) : null;
      if (rules && data.section !== "b2b") {
        const free = rules.delivery_fee <= 0 || rules.free_delivery_from <= 0;
        const ruleRows = [
          free ? a.freeDelivery : a.fees(rupees(rules.delivery_fee), rupees(rules.free_delivery_from)),
          ...(rules.min_order > 0 ? [a.minOrderNow(rupees(rules.min_order))] : []),
          ...(rules.small_cart_fee > 0 && rules.small_cart_below > 0 ? [a.smallCart(rupees(rules.small_cart_below), rupees(rules.small_cart_fee))] : []),
          ...(!free && subtotal > 0 && subtotal < rules.free_delivery_from ? [a.moreForFree(rupees(rules.free_delivery_from - subtotal))] : []),
        ];
        return card(info(intent, ruleRows, [], rec));
      }
      const rows = [
        st.delivery_fee > 0 ? a.fees(rupees(st.delivery_fee), rupees(st.free_delivery_above)) : a.freeDelivery,
        data.section === "b2b" ? a.shopMinOrder(rupees(st.min_order_amount)) : a.minOrder(rupees(st.min_order_amount), rupees(data.smallOrderFee)),
        ...(st.delivery_fee > 0 && subtotal > 0 && subtotal < st.free_delivery_above ? [a.moreForFree(rupees(st.free_delivery_above - subtotal))] : []),
      ];
      return card(info(intent, rows, [], rec));
    }

    case "store_hours": {
      const st = data.store;
      if (!st) return card(info(intent, [data.located ? a.noDelivery : a.noLocation], [{ label: "Location", to: { page: "location" } }], rec));
      const rows = [
        a.hours(clock(st.opens_at), clock(st.closes_at)),
        st.is_open ? a.openNow : a.closedNow,
        data.section === "ten_min" ? a.inMinutes(st.promise_to ?? st.promised_minutes) : data.section === "two_day" ? a.twoDay : a.shopConfirms(st.confirm_minutes ?? 30),
      ];
      return card(info(intent, rows, [], rec));
    }

    case "delivery_area": {
      const st = data.store;
      return card(info(intent, [st ? a.delivers(st.name) : data.located ? a.noDelivery : a.noLocation], st ? [] : [{ label: "Location", to: { page: "location" } }], rec));
    }

    // ---------------------------------------------------------------- preferences
    case "substitution_preference": {
      const prefs = await data.preferences();
      const mode = (s?.substitution ?? prefs.substitution_mode) as SubstitutionMode;
      const change = (m: SubstitutionMode): AssistChange => ({ type: "substitution", mode: m, prefs: { ...prefs, substitution_mode: m } });
      const modes: SubstitutionMode[] = ["call_me", "replace_similar", "remove"];
      return card({ kind: "confirm", intent, recommendationId: rec, rows: [a.subAsk(a.substitution[mode])], links: [{ label: "What RationMart remembers", to: { page: "memory" } }], change: change(mode), choices: modes.map((m) => ({ label: a.substitution[m], change: change(m) })), edited: false });
    }

    // ---------------------------------------------------------------- help, language
    case "help": {
      const topic: HelpTopic = s?.help_topic ?? "assistant";
      const links: AssistLink[] = topic === "returns" ? [{ label: "Refund policy", to: { page: "refunds" } }, { label: "Help", to: { page: "help" } }] : [{ label: "Help", to: { page: "help" } }];
      const text = topic === "how_to_pay" && !(await walletIsOn(data)) ? a.howToPayNoWallet : a.help[topic];
      return card(info(intent, [text, ...(topic === "assistant" ? [a.canDo] : [])], links, rec));
    }

    case "change_language": {
      // Only offered languages (English only for now, OFFERED_LANGUAGES); another is not understood.
      const target = OFFERED_LANGUAGES.find((l) => l.code === s?.language);
      if (!target) return card(info(intent, [a.unknown], [], rec));
      const change = (code: AssistantLang): AssistChange => ({ type: "language", lang: code });
      return card({ kind: "confirm", intent, recommendationId: rec, rows: [a.languageAsk(target.native)], links: [], change: change(target.code), choices: OFFERED_LANGUAGES.map((l) => ({ label: `${l.native} · ${l.name}`, change: change(l.code) })), edited: false });
    }

    // ---------------------------------------------------------------- checkout
    case "checkout": {
      if (!data.cart.length) return card(info(intent, [a.cartEmpty], [], rec));
      const pay: PayChoice | null = s?.payment_method === "cod" ? "cod" : s?.payment_method === "wallet" ? "ration_wallet" : s?.payment_method === "online" ? "online" : null;
      let address: Address | null = null;
      if (s?.address_hint) {
        const addresses = await data.addresses().catch(() => [] as Address[]);
        const hint = s.address_hint.toLowerCase();
        address = addresses.find((x) => hint.includes(x.label) || `${x.line1}`.toLowerCase().includes(hint)) ?? null;
      }
      const payWord = (p: PayChoice | null) => (p === "cod" ? a.pay.cod : p === "ration_wallet" ? a.pay.wallet : a.pay.online);
      const change = (p: PayChoice | null): AssistChange => ({ type: "checkout", pay: p, address });
      const walletOn = data.section !== "b2b" && (await walletIsOn(data));
      const choices: PayChoice[] = walletOn ? ["online", "cod", "ration_wallet"] : ["online", "cod"];
      const asked = pay === "ration_wallet" && !walletOn ? null : pay;
      return card({ kind: "confirm", intent, recommendationId: rec, rows: [a.checkoutAsk(payWord(asked))], links: [], change: change(asked), choices: choices.map((p) => ({ label: payWord(p), change: change(p) })), edited: false });
    }

    // ---------------------------------------------------------------- B2B
    case "shop_catalogue":
      return card(info(intent, [data.section === "b2b" && data.store ? a.catalogue(data.store.name) : a.shopsOnly], data.section === "b2b" ? [{ label: data.store?.name ?? "Shop", to: { page: "home" } }] : [], rec));

    // ---------------------------------------------------------------- anything else
    case "small_talk":
      return card(info(intent, [a.hello, a.canDo], [], rec));
    case "unknown":
    default:
      return card(info(intent, [a.unknown, a.canDo], [{ label: "Help", to: { page: "help" } }], rec));
  }
};

/** The Wallet switch as the screen read it (0114); a screen that does not say is On, as before. */
const walletIsOn = async (data: AssistData): Promise<boolean> => (data.walletOn ? data.walletOn().catch(() => false) : true);

/** The help request's message, in the customer's language, naming the chosen items (from the order). */
export const ticketBody = (lang: AssistantLang, draft: TicketDraft, problem: ProblemKind | null = null): string => {
  const a = answersFor(lang);
  const kind = problem ?? ((Object.entries(PROBLEM_CATEGORY).find(([, c]) => c === draft.category)?.[0] ?? "other") as ProblemKind);
  const items = draft.items.filter((i) => i.chosen).map((i) => `${i.name} (${i.unit_label}) × ${i.quantity}`).join(", ");
  return a.ticketBody[kind](items);
};

// ---------------------------------------------------------------------------------------------
// Editing and accepting a card
// ---------------------------------------------------------------------------------------------

/** Edit: another choice (address, coupon, stars, language, payment, substitution). */
export const chooseIn = (c: AssistCard, index: number): AssistCard => {
  if (c.kind !== "confirm" || !c.choices[index]) return c;
  return { ...c, change: c.choices[index].change, edited: true };
};

/** Edit: a new quantity for a cart change. */
export const setQuantityIn = (c: AssistCard, quantity: number): AssistCard => {
  if (c.kind !== "confirm" || c.change.type !== "cart_quantity") return c;
  return { ...c, change: { ...c.change, quantity: Math.max(0, Math.min(50, Math.round(quantity))) }, edited: true };
};

/** Edit: tick or untick an item, or change the message, of a help request. */
export const editDraft = (c: AssistCard, patch: { toggle?: string; body?: string }, lang: AssistantLang): AssistCard => {
  if (c.kind !== "ticket") return c;
  let draft = c.draft;
  if (patch.toggle) {
    draft = { ...draft, items: draft.items.map((i) => (i.order_item_id === patch.toggle ? { ...i, chosen: !i.chosen } : i)) };
    // The message follows the items until the customer writes their own.
    if (c.draft.body === ticketBody(lang, c.draft)) draft = { ...draft, body: ticketBody(lang, draft) };
  }
  if (patch.body !== undefined) draft = { ...draft, body: patch.body.slice(0, 2000) };
  return { ...c, draft, edited: true };
};

/**
 * Accept: makes the change through the customer's own function, and returns what to say. Nothing
 * here runs without the customer pressing Accept (or saying yes to the card).
 */
export const applyCard = async (c: AssistCard, lang: AssistantLang, fx: AssistEffects): Promise<string> => {
  const a = answersFor(lang);
  if (c.kind === "ticket") {
    const items = c.draft.items.filter((i) => i.chosen).map((i) => ({ order_item_id: i.order_item_id, quantity: i.quantity }));
    await fx.sendTicket({ order_id: c.draft.order_id, category: c.draft.category, body: c.draft.body.trim() || ticketBody(lang, c.draft), items });
    return a.ticketSent;
  }
  if (c.kind !== "confirm") return "";
  const ch = c.change;
  switch (ch.type) {
    case "cart_quantity":
      await fx.setCartQuantity(ch.product_id, ch.quantity);
      return a.cartUpdated;
    case "coupon":
      await fx.applyCoupon(ch.code);
      return a.couponApplied(ch.code);
    case "address":
      await fx.chooseAddress(ch.address);
      return a.addressSet(ch.label);
    case "substitution":
      await fx.savePreferences(ch.prefs);
      return a.saved;
    case "stock_alert":
      await fx.stockAlert(ch.store_id, ch.product_id);
      return a.notifySaved(ch.name);
    case "pairing":
      await fx.setPairing(ch.product_id, ch.suggest_id);
      return phrasesFor(lang).saved;
    case "language": {
      fx.setLanguage(ch.lang);
      const l = ASSISTANT_LANGUAGES.find((x) => x.code === ch.lang)!;
      return answersFor(ch.lang).languageSet(l.native);
    }
    case "rating":
      await fx.rateOrder(ch.order_id, ch.rating);
      return a.rated;
    case "checkout":
      if (ch.address) await fx.chooseAddress(ch.address);
      fx.openCheckout(ch.pay);
      return a.checkoutOpen;
  }
};

/** A product card's "Tell me when it is back": the same confirm as the notify_me intent. */
export const notifyCard = (lang: AssistantLang, c: AssistCard & { kind: "products" }, storeName: string): AssistCard | null => {
  if (!c.notify) return null;
  const a = answersFor(lang);
  return {
    kind: "confirm", intent: "notify_me", recommendationId: c.recommendationId, rows: [a.notifyAsk(c.notify.name, storeName)], links: [{ label: "What RationMart remembers", to: { page: "memory" } }],
    change: { type: "stock_alert", store_id: c.storeId, product_id: c.notify.product_id, name: c.notify.name }, choices: [], edited: false,
  };
};

/** Whether a card waits for a yes or no. */
export const needsDecision = (c: AssistCard | null): boolean => !!c && (c.kind === "confirm" || c.kind === "ticket");

/** The rejected sentence (nothing changed). */
export const rejectedSay = (lang: AssistantLang) => answersFor(lang).rejected;
