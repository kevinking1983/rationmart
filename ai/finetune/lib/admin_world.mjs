/**
 * The admin assistant's made-up world, for the fine-tuning data: RATION's locations (the seed's
 * RC01 and GD01 and more), suppliers, catalogue products, and what each read function returns, in
 * the shapes of migration 0055 (and the reports of 0035, 0037, 0049 and 0052).
 *
 * `runAdmin` runs production's own handler (admin.ts adminAssistant) with these read functions and a
 * stand-in model, and keeps every request admin.ts sends to the model. So the summaries, themes and
 * drafts are framed by production itself: the facts RATION works out, the texts it sends, the
 * request and facts of a draft. No real data and no personal details: every name, number and text
 * here is made up (riders and suppliers included).
 */
import { admin, adminIntents, CATALOGUE, catalogueMatches, fail, frame, jsonbOrder, prompts, words } from "./production.mjs";
import { controlData, demandData, marginData, stockData } from "./reports.mjs";

// ---------------------------------------------------------------------------------------------
// Locations, suppliers, riders, products
// ---------------------------------------------------------------------------------------------

/** RATION's locations: codes as in the seed (RC01, GD01) and the prompt (HYD01). `area` is how people name them. */
export const LOCATIONS = [
  ["RC01", "RATION Central", null, "dark_store"],
  ["RC02", "RATION Indiranagar", "Indiranagar", "dark_store"],
  ["RC03", "RATION Koramangala", "Koramangala", "dark_store"],
  ["HYD01", "RATION Kondapur", "Kondapur", "dark_store"],
  ["HYD02", "RATION Kukatpally", "Kukatpally", "dark_store"],
  ["HYD03", "RATION Madhapur", "Madhapur", "dark_store"],
  ["HYD04", "RATION Gachibowli", "Gachibowli", "dark_store"],
  ["GD01", "RATION Godown Peenya", "Peenya", "godown"],
  ["GD02", "RATION Godown Shamshabad", "Shamshabad", "godown"],
].map(([code, name, area, kind], i) => ({ id: `0000a1d0-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, store_id: `0000a1d0-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, code, name, area, kind }));
/** The location codes an admin has (admin.ts redacts what was said with them: "rc 01" is RC01). */
export const LOCATION_CODES = LOCATIONS.map((s) => s.code);
export const DARK_STORES = LOCATIONS.filter((s) => s.kind === "dark_store");
export const storeById = (id) => LOCATIONS.find((s) => s.id === id) ?? null;

/** Made-up suppliers (none is a real company's contact). */
export const SUPPLIERS = [
  "Sri Balaji Traders", "Deccan Wholesale", "Ganesh Agencies", "Lakshmi Provisions", "Annapurna Distributors", "Sai Krishna Oil Mills",
  "Godavari Rice Mills", "Nandi Dairy Supplies", "Fresh Farms Hyderabad", "Kaveri Spices", "Venkateswara Pulses", "Metro Packaged Foods",
  "Coastal Dry Fruits", "Green Valley Vegetables", "Shree Ram Flour Mills", "Pragati Agro Foods",
];

/** Made-up riders' names (the read functions fall back to "Rider" and the id's last four characters). */
const RIDER_NAMES = ["Ravi K", "Imran S", "Venkat R", "Arjun M", "Salim P", "Naresh B", "Kiran D", "Prakash T", "Mahesh G", "Anil V", "Rakesh N", "Srinu Y"];

export const uuid = (r) => {
  const h = () => r.int(0, 15).toString(16);
  const s = (n) => Array.from({ length: n }, h).join("");
  return `${s(8)}-${s(4)}-4${s(3)}-${["8", "9", "a", "b"][r.int(0, 3)]}${s(3)}-${s(12)}`;
};
const itemCode = (r) => `${r.pick(["GK", "SD", "BP", "HE"])}${String(r.int(1, 12)).padStart(2, "0")}-${String(r.int(1, 400)).padStart(4, "0")}`;
const FOOD = CATALOGUE.filter((p) => p.price >= 1500 && p.price <= 60000 && /^(atta|oil|dairy|vegetables|bakery|chips|dry|chicken|drinks|tea|instant|sauces|sweets)/.test(p.category));
if (FOOD.length < 200) fail(`only ${FOOD.length} food products in the catalogue for the admin data`);
const product = (r, p = r.pick(FOOD)) => ({ product_id: uuid(r), name: p.name, item_code: itemCode(r), unit_label: p.unit, mrp: p.mrp, price: p.price, brand: p.brand, category: p.category, tags: p.tags, veg: p.veg });
const products = (r, n) => r.sample(FOOD, n).map((p) => product(r, p));

/** The catalogue product a request names ("toor dal": "Toor Dal" or a brand's toor dal), the shortest name first. */
export const productFor = (r, word, { named = false } = {}) => {
  let found = catalogueMatches(word).filter((p) => FOOD.includes(p) || p.price > 0);
  if (!found.length) fail(`no catalogue product for "${word}"`);
  // named: a product whose name ends with the word ("Tata Sampann Toor Dal", not "Banana Leaf"), when there is one.
  const w = words(word).join(" ");
  const ends = found.filter((p) => ` ${words(p.name).join(" ")}`.endsWith(` ${w}`));
  if (named && ends.length) found = ends;
  const short = [...found].sort((a, b) => a.name.length - b.name.length || (a.name < b.name ? -1 : 1));
  return product(r, r.chance(0.6) ? short[0] : r.pick(short.slice(0, 4)));
};

// Category names as the console shows them (from the catalogue's category keys).
const PARENT_NAMES = {
  "atta-rice-dal": "Atta, Rice and Dal", "oil-ghee-masala": "Oil, Ghee and Masala", "dairy-bread-eggs": "Dairy, Bread and Eggs", "vegetables-fruits": "Vegetables and Fruits",
  "bakery-biscuits": "Bakery and Biscuits", "chips-namkeen": "Chips and Namkeen", "dry-fruits-cereals": "Dry Fruits and Cereals", "chicken-meat-fish": "Chicken, Meat and Fish",
  "drinks-juices": "Drinks and Juices", "tea-coffee-milk-drinks": "Tea, Coffee and Milk Drinks", "instant-food": "Instant Food", "sauces-spreads": "Sauces and Spreads", "sweets-chocolates": "Sweets and Chocolates",
};
export const categoryNames = (slug) => {
  const parent = Object.keys(PARENT_NAMES).find((k) => slug.startsWith(`${k}-`));
  const rest = parent ? slug.slice(parent.length + 1) : slug;
  const name = rest.split("-").map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(" ");
  return { category: name, parent_category: parent ? PARENT_NAMES[parent] : null };
};

// ---------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dayCount = (from, to) => Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1);
/** A day in 2026 at midnight India time (the "today" of an example). */
export const someToday = (r, split) => (split === "test" ? `2026-${String(r.int(9, 12)).padStart(2, "0")}-${String(r.int(1, 28)).padStart(2, "0")}` : `2026-${String(r.int(1, 12)).padStart(2, "0")}-${String(r.int(1, 28)).padStart(2, "0")}`);

// ---------------------------------------------------------------------------------------------
// Texts customers wrote (support tickets and order-rating notes), by theme. Made up, no personal details.
// ---------------------------------------------------------------------------------------------
export const TICKET_THEMES = {
  missing: {
    theme: "Items missing from the order", category: "missing_item",
    texts: ["The atta packet was not in my bag", "I ordered 2 milk packets but got only 1", "Curd is missing from my order", "Coriander was not delivered, the bill shows it",
      "One item missing, the eggs never came", "Paneer missing in today's order", "half the vegetables are not in the bag", "My order came without the bread",
      "toor dal packet missing", "order mein sugar nahi aaya", "biscuits packet missing from the delivery", "the ghee jar was not there in the bag", "order lo palu packet raaledu"],
  },
  damaged: {
    theme: "Damaged or leaking items", category: "damaged_item",
    texts: ["The oil bottle was leaking all over the bag", "6 eggs were broken", "tomatoes came crushed", "Milk packet burst in the bag", "The biscuit box was torn open",
      "curd cup was broken and leaking", "atta bag was torn, flour everywhere", "ketchup bottle cap broken", "anda toota hua aaya", "the chips packet was crushed flat", "nune bottle leak ayyindi"],
  },
  late: {
    theme: "Late delivery", category: "late_delivery",
    texts: ["Order came 40 minutes late", "Still not delivered after an hour", "Delivery was very late today", "The 10 minute delivery took almost an hour",
      "order late aaya, 45 minute laga", "Delivery slot was missed completely", "my order is late again this week", "order chala late ga vachindi", "waited a long time, the order showed out for delivery forever"],
  },
  wrong: {
    theme: "Wrong item delivered", category: "wrong_item",
    texts: ["I ordered toor dal but got moong dal", "Wrong brand of ghee was sent", "Got salted butter instead of unsalted", "received a different size of rice bag",
      "Ordered full cream milk, got toned milk", "galat item aaya, maine besan manga tha", "sent sunflower oil instead of groundnut oil", "wrong item vachindi, nenu chana dal order chesanu"],
  },
  stale: {
    theme: "Stale or expired items", category: "quality",
    texts: ["The bread was past its date", "Paneer smelled sour", "milk was already expired", "the bananas were rotten", "Curd tasted sour on the day of delivery",
      "spinach leaves were yellow and old", "expired biscuits were delivered", "atta had insects in it", "doodh kharab tha", "kuragayalu fresh ga levu"],
  },
  refund: {
    theme: "Refund not received", category: "refund_status",
    texts: ["Refund for the missing item is not in my account yet", "Where is my refund", "It's been a week and no refund", "refund kab aayega", "Refund was promised but not received",
      "the wallet refund is not showing", "refund inka raaledu"],
  },
  payment: {
    theme: "Payment problems", category: "payment",
    texts: ["Money was deducted twice for one order", "UPI payment failed but the amount was debited", "I paid online but the order says unpaid", "charged extra delivery fee",
      "paisa kat gaya par order nahi bana", "card payment failed two times"],
  },
  rider: {
    theme: "Rider behaviour", category: "rider_behaviour",
    texts: ["The rider was rude on the phone", "rider asked me to come down to the gate", "Delivery boy threw the bag at the door", "rider did not wear a mask and was impolite",
      "rider ne badtameezi ki", "rider call cheyyakunda vellipoyadu"],
  },
};
/** Texts that fit no theme. */
export const TICKET_OTHER = ["thank you", "ok", "please call me back", "need help with my account", "Is the store open on Sunday?"];

export const REVIEW_THEMES = {
  fresh: {
    theme: "Fresh vegetables and fruit",
    texts: ["Vegetables were really fresh", "very fresh fruits, loved the mangoes", "Good quality tomatoes and onions", "fresh coriander and green chillies", "Sabzi bahut fresh thi",
      "kuragayalu chala fresh ga unnayi", "the spinach was fresh and clean", "fruits were sweet and fresh"],
  },
  fast: {
    theme: "Quick delivery",
    texts: ["Delivered in 10 minutes, superb", "very quick delivery", "Super fast, thank you", "came before time", "jaldi delivery hui", "fast delivery as always", "order vegam ga vachindi"],
  },
  polite: {
    theme: "Polite delivery staff",
    texts: ["The rider was very polite", "delivery person was courteous", "Rider helped carry the bags upstairs", "bahut achha delivery boy", "rider manchiga matladadu"],
  },
  late: {
    theme: "Late delivery",
    texts: ["Came late again", "delivery took too long", "Late by half an hour", "order late aaya", "very slow delivery today"],
  },
  packing: {
    theme: "Packing and damaged items",
    texts: ["Eggs were broken", "packing was poor, the milk leaked", "Bag was torn", "items were crushed in the bag", "oil bottle leaked in the bag"],
  },
  prices: {
    theme: "Prices",
    texts: ["Prices are a bit high compared to the market", "Good offers this week", "dal is costlier than the shop near me", "Prices are fair", "daam thoda zyada hai"],
  },
  missing: {
    theme: "Items missing",
    texts: ["One item was missing", "Bread was not in the bag", "missing curd again", "half my order did not come"],
  },
};
export const REVIEW_OTHER = ["ok", "good", "nice app", "will order again"];

// ---------------------------------------------------------------------------------------------
// The read functions' data (migration 0055 and the reports), made up for one request
// ---------------------------------------------------------------------------------------------

const scopeStores = (r, storeId, { godown = 0.2, min = 2, max = 5 } = {}) => {
  if (storeId) return [storeById(storeId)];
  const s = r.sample(DARK_STORES, r.int(min, max));
  if (r.chance(godown)) s.push(r.pick(LOCATIONS.filter((x) => x.kind === "godown")));
  return s;
};

/**
 * The read functions for one request: `call(fn, args)` answers each as the database would, with
 * made-up data. `opts.quiet`: nothing happened (no orders, no tickets, nothing expiring...).
 * `opts.texts`: the texts for themes ({ n, text, category|rating }).
 */
export const readFunctions = (r, today, opts = {}) => {
  const quiet = !!opts.quiet;
  const memo = {};
  const fns = {
    ai_admin_sales: ({ p_from, p_to, p_store_id }) => {
      const days = Math.min(31, dayCount(p_from, p_to));
      const stores = quiet ? [] : scopeStores(r, p_store_id, { godown: 0.1 });
      const rows = stores.map((s) => {
        const perDay = s.kind === "godown" ? r.int(2, 25) : r.int(15, 140);
        const orders = Math.max(1, Math.round(perDay * days * (0.8 + r.float() * 0.4)));
        const cancelled = r.int(0, Math.max(1, Math.round(orders * 0.06)));
        const delivered = Math.max(0, orders - r.int(0, Math.max(1, Math.round(orders * 0.05))));
        const sales = orders * r.int(250, 900) * 100 + r.int(0, 99) * 100;
        return { store_id: s.id, code: s.code, name: s.name, orders, delivered, cancelled, sales, avg_order: Math.round(sales / orders) };
      }).sort((a, b) => b.sales - a.sales || (a.code < b.code ? -1 : 1));
      const t = rows.reduce((m, x) => ({ orders: m.orders + x.orders, delivered: m.delivered + x.delivered, cancelled: m.cancelled + x.cancelled, sales: m.sales + x.sales }), { orders: 0, delivered: 0, cancelled: 0, sales: 0 });
      if (quiet && r.chance(0.5)) t.cancelled = r.int(1, 3);
      return jsonbOrder({ from: p_from, to: p_to, stores: rows, totals: { ...t, avg_order: t.orders ? Math.round(t.sales / t.orders) : null } });
    },
    admin_margin_report: ({ p_from, p_to, p_store_id }) => marginData(r, p_store_id ? [storeById(p_store_id)] : scopeStores(r, null), p_from, p_to, { empty: quiet, uncosted: r.chance(0.1) }),
    admin_stock_health: ({ p_days, p_store_id }) => stockData(r, p_store_id ? [storeById(p_store_id)] : scopeStores(r, null), p_days, { nothingOut: quiet, noWaste: quiet }),
    admin_unmet_demand: ({ p_days, p_store_id }) => demandData(r, p_store_id ? [storeById(p_store_id)] : scopeStores(r, null), p_days, today, { quiet }),
    admin_control_room: () => controlData(r, scopeStores(r, null), Date.parse(`${today}T00:00:00Z`), { allClear: quiet }),
    ai_admin_low_stock: ({ p_store_id, p_below, p_limit }) => {
      if (quiet) return [];
      const stores = scopeStores(r, p_store_id, { godown: 0.3 });
      const below = Math.max(0, p_below ?? 5);
      const list = products(r, Math.min(p_limit ?? 30, r.int(1, 14))).map((p) => {
        const s = r.pick(stores);
        return { store_id: s.id, store_code: s.code, product_id: p.product_id, name: p.name, unit_label: p.unit_label, available: r.chance(0.35) ? 0 : r.int(0, below), sold_28d: r.int(0, 180) };
      });
      return list.sort((a, b) => a.available - b.available || (a.store_code < b.store_code ? -1 : a.store_code > b.store_code ? 1 : a.name < b.name ? -1 : 1));
    },
    ai_admin_expiring: ({ p_store_id, p_days }) => {
      if (quiet) return [];
      const stores = scopeStores(r, p_store_id, { godown: 0.3 });
      const d = Math.max(0, Math.min(p_days ?? 7, 90));
      const list = products(r, r.int(1, 12)).map((p) => {
        const s = r.pick(stores);
        const daysLeft = r.chance(0.15) ? -r.int(1, 3) : r.int(0, d);
        const price = r.chance(0.8) ? p.price : Math.max(100, p.price - r.int(1, 10) * 100);
        return {
          batch_id: uuid(r), store_id: s.id, store_code: s.code, product_id: p.product_id, name: p.name, unit_label: p.unit_label,
          batch_code: r.chance(0.8) ? `B${r.int(10, 99)}${String.fromCharCode(65 + r.int(0, 25))}${r.int(100, 999)}` : null,
          expiry_date: addDays(today, daysLeft), days_left: daysLeft, quantity_left: r.int(2, 60), unit_cost: Math.round(p.price * (0.65 + r.float() * 0.2)),
          mrp: p.mrp, ration_price: p.price, price, own_price: price !== p.price, available: r.int(0, 80), sold_28d: r.int(0, 120),
        };
      });
      return list.sort((a, b) => (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : a.store_code < b.store_code ? -1 : a.store_code > b.store_code ? 1 : a.name < b.name ? -1 : 1));
    },
    admin_failed_deliveries: ({ p_from, p_to, p_store_id }) => {
      const stores = quiet ? [] : scopeStores(r, p_store_id, { godown: 0, min: 1, max: 4 });
      const days = Math.min(31, dayCount(p_from, p_to));
      const per = stores.map((s) => {
        const orders = r.int(1, Math.max(1, Math.round(days * 1.5)));
        const value = orders * r.int(200, 900) * 100;
        const lost = r.int(0, orders);
        return { store_id: s.id, name: s.name, code: s.code, orders, order_value: value, refunds: Math.round(value * r.float()), lost, lost_value: lost * r.int(50, 400) * 100 };
      }).sort((a, b) => b.orders - a.orders || (a.name < b.name ? -1 : 1));
      const orders = per.reduce((n, x) => n + x.orders, 0);
      const value = per.reduce((n, x) => n + x.order_value, 0);
      const refunds = per.reduce((n, x) => n + x.refunds, 0);
      const lost = per.reduce((n, x) => n + x.lost, 0);
      const a = orders ? r.int(0, orders) : 0;
      const reasons = [["customer_not_responding", "Customer not responding", a], ["problem_on_the_way", "Problem on the way", orders - a]].filter(([, , n]) => n > 0)
        .map(([reason, label, n]) => ({ reason, label, orders: n, order_value: Math.round((value * n) / Math.max(1, orders)) })).sort((x, y) => y.orders - x.orders);
      const wallet = Math.round(refunds * r.float());
      return jsonbOrder({
        from: p_from, to: p_to,
        totals: { orders, order_value: value, refunds, refunds_online: refunds - wallet, refunds_wallet: wallet, back_in_stock: orders - lost, lost, lost_units: lost * r.int(1, 4), lost_value: per.reduce((n, x) => n + x.lost_value, 0) },
        reasons, stores: per, riders: [], orders: [],
      });
    },
    ai_admin_register_mismatches: ({ p_store_id, p_limit }) => {
      if (quiet) return [];
      const stores = scopeStores(r, p_store_id, { godown: 0.3 });
      return products(r, Math.min(p_limit ?? 50, r.int(1, 9))).map((p) => {
        const s = r.pick(stores);
        const register = r.int(0, 120);
        const diff = r.pick([-1, 1]) * r.int(1, 12);
        return { store_id: s.id, store_code: s.code, product_id: p.product_id, item_code: p.item_code, name: p.name, unit_label: p.unit_label, register, held: Math.max(0, register + diff), difference: Math.max(0, register + diff) - register };
      }).filter((x) => x.difference !== 0).sort((a, b) => (a.store_code < b.store_code ? -1 : a.store_code > b.store_code ? 1 : a.name < b.name ? -1 : 1));
    },
    ai_admin_rider_performance: ({ p_from, p_to, p_store_id }) => {
      const days = Math.min(31, dayCount(p_from, p_to));
      const riders = quiet ? [] : r.sample(RIDER_NAMES, r.int(1, 7)).map((name) => {
        const delivered = r.int(2, 18) * days;
        return { rider_id: uuid(r), name: r.chance(0.15) ? `Rider ${uuid(r).slice(-4)}` : name, delivered, on_time: delivered - r.int(0, Math.round(delivered * 0.25)), avg_minutes: r.int(9, 38), failed: r.int(0, Math.max(1, days)) };
      }).sort((a, b) => b.delivered - a.delivered || a.failed - b.failed);
      const sum = (k) => riders.reduce((n, x) => n + x[k], 0);
      void p_store_id;
      return jsonbOrder({ from: p_from, to: p_to, riders, totals: { riders: riders.length, delivered: sum("delivered"), on_time: sum("on_time"), failed: sum("failed") } });
    },
    ai_admin_tickets: ({ p_from, p_to }) => {
      const days = Math.min(31, dayCount(p_from, p_to));
      const texts = opts.texts ?? [];
      const opened = quiet ? 0 : Math.max(texts.length, r.int(2, 25) * Math.min(days, 10));
      const cats = r.sample(Object.values(TICKET_THEMES).map((t) => t.category), r.int(2, 6));
      let left = opened;
      const byCat = cats.map((c, i) => {
        const n = i === cats.length - 1 ? left : r.int(0, left);
        left -= n;
        return { category: c, tickets: n };
      }).filter((x) => x.tickets > 0).sort((a, b) => b.tickets - a.tickets || (a.category < b.category ? -1 : 1));
      const byDay = [];
      let rest = opened;
      for (let i = 0; i < Math.min(days, 7) && rest > 0; i++) {
        const n = i === Math.min(days, 7) - 1 ? rest : r.int(0, rest);
        rest -= n;
        if (n) byDay.push({ day: addDays(p_to, -i), tickets: n });
      }
      const openNow = r.int(0, 40);
      return jsonbOrder({
        from: p_from, to: p_to, opened, resolved: quiet ? 0 : r.int(0, opened + 5), open_now: openNow, overdue_now: r.int(0, Math.min(openNow, 9)),
        waiting_approval_now: r.int(0, 5), avg_first_response_minutes: opened ? r.int(3, 95) : null,
        by_category: byCat, by_status: [], by_priority: [], by_day: byDay.sort((a, b) => (a.day < b.day ? -1 : 1)),
        snippets: texts.map((t) => ({ n: t.n, category: t.category ?? "other", text: t.text })),
      });
    },
    ai_admin_ratings: ({ p_from, p_to }) => {
      const texts = opts.texts ?? [];
      const ratings = quiet ? 0 : Math.max(texts.length, r.int(5, 400));
      const avg = ratings ? Math.round((3 + r.float() * 1.9) * 100) / 100 : null;
      const low = ratings ? r.int(0, Math.round(ratings * 0.2)) : 0;
      const stores = ratings ? r.sample(DARK_STORES, r.int(1, 4)).map((s) => ({ code: s.code, name: s.name, ratings: r.int(1, ratings), average: Math.round((3 + r.float() * 2) * 100) / 100 })).sort((a, b) => b.ratings - a.ratings) : [];
      return jsonbOrder({
        from: p_from, to: p_to, ratings, average: avg, low,
        by_rating: ratings ? [5, 4, 3, 2, 1].map((n) => ({ rating: n, ratings: r.int(0, ratings) })) : [], stores,
        notes: texts.map((t) => ({ n: t.n, rating: t.rating ?? 4, text: t.text })),
      });
    },
    ai_admin_register_explain: ({ p_store_id, p_product, p_from, p_to }) => {
      const s = storeById(p_store_id);
      const p = productFor(r, p_product);
      const opening = r.int(0, 80);
      const inward = r.int(10, 200);
      const outward = r.int(5, opening + inward);
      const closing = opening + inward - outward;
      const diff = r.pick([-1, 1]) * r.int(1, 15);
      const held = Math.max(0, closing + diff);
      const total = closing;
      const kinds = ["intake", "sale", "return", "damage", "adjustment"];
      const hasBreak = r.chance(0.8);
      const at = `${addDays(p_to, -r.int(0, Math.max(0, dayCount(p_from, p_to) - 1)))}T${String(r.int(3, 16)).padStart(2, "0")}:${String(r.int(0, 59)).padStart(2, "0")}:${String(r.int(0, 59)).padStart(2, "0")}.${r.int(100, 999)}+00:00`;
      const kind = r.pick(kinds);
      const addsUp = r.int(5, 120);
      return jsonbOrder({
        product: { product_id: p.product_id, name: p.name, item_code: p.item_code, unit_label: p.unit_label }, candidates: [{ product_id: p.product_id, name: p.name, item_code: p.item_code, unit_label: p.unit_label }],
        from: p_from, to: p_to, store: { id: s.id, code: s.code, name: s.name },
        net: { opening, inward, outward, closing, held, matches: held === closing }, held_now: held, lines_total: total,
        first_break: hasBreak ? { at, kind, quantity: kind === "sale" || kind === "damage" ? -r.int(1, 6) : r.int(1, 24), recorded_after: Math.max(0, addsUp + diff), lines_add_up_to: addsUp, reference: kind === "sale" ? `RT1${String(r.int(0, 99999)).padStart(5, "0")}` : kind === "intake" ? `PO${today.slice(2, 4)}${today.slice(5, 7)}-${String(r.int(1, 400)).padStart(5, "0")}` : null } : null,
        by_kind: r.sample(kinds, r.int(2, 4)).sort().map((k) => ({ kind: k, lines: r.int(1, 40), quantity: k === "sale" || k === "damage" ? -r.int(1, 150) : r.int(1, 150) })),
        lines: [],
      });
    },
    admin_supplier_scorecard: () => {
      const suppliers = r.sample(SUPPLIERS, r.int(2, 8)).map((name) => {
        const deliveries = quiet ? 0 : r.int(0, 30);
        const ordered = deliveries * r.int(20, 200);
        return {
          id: uuid(r), name, lead_time_days: r.int(1, 5), is_active: true, orders: quiet ? 0 : deliveries + r.int(0, 4), deliveries, on_time: deliveries ? r.int(Math.round(deliveries * 0.5), deliveries) : 0,
          avg_days_late: deliveries ? Math.round(r.float() * 30) / 10 : null, ordered_units: ordered, received_units: ordered - r.int(0, Math.round(ordered * 0.1)), rejected_units: r.int(0, 20),
          claims_open: r.chance(0.3) ? r.int(1, 90) * 10000 : 0, credited: 0, price_changes: r.int(0, 4),
        };
      }).sort((a, b) => (a.name < b.name ? -1 : 1));
      const changes = quiet ? [] : Array.from({ length: r.int(0, 3) }, () => {
        const p = r.pick(FOOD);
        const from = Math.round(p.price * 0.7);
        return { supplier: r.pick(suppliers).name, product: p.name, item_code: itemCode(r), from, to: Math.round(from * (1.06 + r.float() * 0.2)), at: `${addDays(today, -r.int(1, 60))}T10:00:00+00:00` };
      });
      return jsonbOrder({ suppliers, price_changes: changes, single_supplier_categories: [] });
    },
    ai_admin_stock_lost: ({ p_store_id }) => {
      if (quiet) return jsonbOrder({ totals: { lines: 0, units: 0, value: 0 }, stores: [], by_weekday: [], items: [] });
      const stores = scopeStores(r, p_store_id, { godown: 0.3, min: 1, max: 4 });
      const rows = stores.flatMap((s) => r.sample(["damage", "stock_lost", "delivery_lost"], r.int(1, 3)).map((kind) => ({ code: s.code, name: s.name, kind, lines: r.int(1, 25), units: r.int(1, 90), value: r.int(5, 900) * 100 })))
        .sort((a, b) => b.value - a.value || (a.code < b.code ? -1 : 1));
      const units = rows.reduce((n, x) => n + x.units, 0);
      const value = rows.reduce((n, x) => n + x.value, 0);
      const wd = r.sample([1, 2, 3, 4, 5, 6, 7], r.int(2, 7)).sort().map((d) => ({ weekday: d, units: r.int(1, 40), value: r.int(2, 400) * 100 }));
      const items = products(r, r.int(1, 6)).map((p) => ({ name: p.name, store_code: r.pick(stores).code, units: r.int(1, 30), value: r.int(2, 300) * 100 })).sort((a, b) => b.value - a.value || b.units - a.units);
      return jsonbOrder({ totals: { lines: rows.reduce((n, x) => n + x.lines, 0), units, value }, stores: rows, by_weekday: wd, items });
    },
    ai_admin_period_figures: ({ p_from, p_to }) => {
      const days = Math.min(31, dayCount(p_from, p_to));
      const n = (lo, hi) => (quiet ? 0 : r.int(lo, hi) * days);
      const orders = n(40, 300);
      const ratings = n(0, 30);
      return jsonbOrder({
        from: p_from, to: p_to, orders, delivered: Math.max(0, orders - r.int(0, Math.round(orders * 0.06))), cancelled: Math.round(orders * r.float() * 0.05),
        sales: orders * r.int(250, 700) * 100, failed_deliveries: n(0, 4), tickets_opened: n(0, 12), lost_units: n(0, 8), lost_value: n(0, 40) * 100, stock_outs: n(0, 6),
        ratings, rating_average: ratings ? Math.round((3.2 + r.float() * 1.7) * 100) / 100 : null,
      });
    },
    ai_admin_item_margins: ({ p_from }) => {
      memo.items ??= products(r, r.int(4, 10)).map((p) => ({ ...p, units: r.int(10, 300), cost: Math.round(p.price * (0.7 + r.float() * 0.15)) }));
      memo.firstFrom ??= p_from;
      const now = p_from >= memo.firstFrom;
      if (p_from > memo.firstFrom) memo.firstFrom = p_from;
      return memo.items.map((it) => {
        const units = Math.max(1, Math.round(it.units * (0.8 + r.float() * 0.4)));
        const price = now && r.chance(0.3) ? Math.round(it.price * 0.92) : it.price;
        const cost = now && r.chance(0.35) ? Math.round(it.cost * 1.08) : it.cost;
        const sales = units * price;
        return { product_id: it.product_id, name: it.name, units, sales, cost: units * cost, margin: sales - units * cost, avg_price: price, avg_cost: cost };
      }).sort((a, b) => b.sales - a.sales);
    },
    admin_reorder_suggestions: ({ p_store_id, p_budget }) => {
      if (quiet) return [];
      const s = storeById(p_store_id);
      return products(r, r.int(0, 8)).map((p) => {
        const suggested = r.int(1, 12) * (r.chance(0.5) ? 6 : 1);
        const unit = Math.round(p.price * (0.65 + r.float() * 0.2));
        const supplier = r.chance(0.9) ? r.pick(SUPPLIERS.slice(0, 8)) : null;
        return {
          product_id: p.product_id, name: p.name, unit_label: p.unit_label, suggested, unit_price: unit, cost: suggested * unit,
          reason: `Sells about ${r.int(1, 30) / 2} a day at ${s.code}; ${r.int(0, 10)} in stock, lead time ${r.int(1, 4)} day(s)`,
          supplier_id: supplier ? `5a${String(SUPPLIERS.indexOf(supplier)).padStart(6, "0")}-0000-4000-8000-000000000000` : null, supplier, within_budget: p_budget === null ? true : r.chance(0.8),
        };
      });
    },
    ai_admin_price_facts: ({ p_store_id, p_query, p_limit }) => {
      const list = p_query ? [productFor(r, p_query)] : products(r, Math.min(p_limit ?? 30, r.int(2, 10)));
      void p_store_id;
      return list.map((p) => {
        const kind = r.weighted([["thin", 3], ["slow", 2], ["fine", 3]]);
        const price = Math.min(p.mrp, p.price);
        const cost = kind === "thin" ? Math.round(price * (0.93 + r.float() * 0.06)) : Math.round(price * (0.6 + r.float() * 0.2));
        return {
          product_id: p.product_id, name: p.name, item_code: p.item_code, unit_label: p.unit_label, mrp: p.mrp, ration_price: p.price, price, own_price: false,
          unit_cost: r.chance(0.9) ? cost : null, available: kind === "slow" ? r.int(21, 90) : r.int(0, 60), sold_28d: kind === "slow" ? 0 : r.int(1, 200),
        };
      }).sort((a, b) => b.sold_28d - a.sold_28d || (a.name < b.name ? -1 : 1));
    },
    // The price-change context (0078, price_rules.ts contextSuggestions): the same items as ai_admin_price_facts,
    // with the context the rules weigh. Only the margin floor and slow stock give reasons here (no forecast, cost
    // trend, expiry, similar items or market rate), with the owner's default limits; nothing when nothing happened.
    ai_admin_price_context: ({ p_store_id, p_query, p_limit }) => {
      const s = storeById(p_store_id);
      // Drawn even when nothing happened, so the other examples' random numbers stay as they were.
      const drawn = fns.ai_admin_price_facts({ p_store_id, p_query, p_limit });
      const items = (quiet ? [] : drawn).map((p) => ({
        product_id: p.product_id, name: p.name, unit_label: p.unit_label, item_code: p.item_code, group_name: null, branded: false,
        mrp: p.mrp, ration_price: p.ration_price, price: p.price, own_price: p.own_price, unit_cost: p.unit_cost, cost_recent: null, cost_before: null,
        available: p.available, sold_7d: Math.round(p.sold_28d / 4), sold_28d: p.sold_28d, forecast_past_7d: null, forecast_next_7d: null,
        wanted_while_out: 0, hours_out_28d: 0, expiring_qty: 0, expiring_days: null, staple: false, elasticity: null, elasticity_confidence: null,
        per_unit: null, similar_per_unit: null, similar_items: 0, size_unit: null, market: null, last_change_at: null,
      }));
      return jsonbOrder({
        store: { id: s.id, code: s.code, name: s.name, kind: s.kind, price_area: null, follows_list: true },
        guard: { max_step_pct: 10, min_days_between: 7, profit_floor_pct: 8, clearing_days: 7, staples_never_surged: true },
        today, items,
      });
    },
    // Past price changes beside a price-change suggestion (information; a table only, not in the summary's facts).
    ai_admin_price_sensitivity: () => [],
    ai_admin_ticket_queue: () => {
      if (quiet) return [];
      return Array.from({ length: r.int(1, 14) }, () => {
        const cat = r.pick(Object.values(TICKET_THEMES)).category;
        const responded = r.chance(0.4);
        return {
          ticket_id: uuid(r), ticket_number: `RTT${today.slice(2, 4)}-${String(r.int(1, 999)).padStart(7, "0")}`, category: cat, status: r.weighted([["open", 5], ["waiting_customer", 1], ["waiting_approval", 1], ["in_progress", 2]]),
          priority: r.weighted([["normal", 4], ["high", 1], ["urgent", 1]]), source: "app", created_at: `${addDays(today, -r.int(0, 3))}T0${r.int(1, 9)}:00:00+00:00`,
          age_minutes: r.int(5, 3000), responded, due_in_minutes: responded ? null : r.int(-120, 60), assigned: r.chance(0.5), customer_messages_waiting: r.int(0, 3),
          order_total: r.chance(0.8) ? r.int(100, 3000) * 100 : null,
        };
      }).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    },
    ai_admin_duplicate_products: () => {
      if (quiet) return [];
      return Array.from({ length: r.int(1, 4) }, () => {
        const p = r.pick(FOOD);
        const reason = r.chance(0.5) ? "barcode" : "name_and_size";
        const barcode = `890${r.int(1000000000, 9999999999)}`;
        return {
          reason, key: reason === "barcode" ? barcode : `${p.name.toLowerCase()}|${p.unit.replace(/\s+/g, "").toLowerCase()}`,
          products: Array.from({ length: r.int(2, 3) }, (_, i) => ({ product_id: uuid(r), name: i && r.chance(0.3) ? `${p.name} ` : p.name, item_code: itemCode(r), unit_label: p.unit, brand: p.brand, barcode: reason === "barcode" ? barcode : null, mrp: p.mrp, price: p.price, created_at: `2026-0${r.int(1, 9)}-1${r.int(0, 9)}T10:00:00+00:00`, sold_90d: r.int(0, 300), stock: r.int(0, 80) })),
        };
      });
    },
    ai_admin_busy_hours: ({ p_store_id, p_days }) => {
      const s = storeById(p_store_id);
      const days = Math.max(7, Math.min(p_days ?? 28, 90));
      const hours = quiet ? [] : Array.from({ length: 16 }, (_, i) => i + 7).map((hour) => {
        const peak = hour >= 18 && hour <= 21 ? 3 : hour >= 8 && hour <= 10 ? 2 : 1;
        const perDay = Math.round((r.int(1, 12) * peak + r.float()) * 10) / 10;
        return { hour, orders_per_day: perDay, busiest_day: Math.ceil(perDay * (1.2 + r.float())) };
      });
      return jsonbOrder({ days, store: { id: s.id, code: s.code, name: s.name, opens_at: "07:00:00", closes_at: "23:00:00" }, orders: Math.round(hours.reduce((n, h) => n + h.orders_per_day, 0) * days), hours, by_weekday: [], staff: r.int(1, 8), riders: r.int(1, 12) });
    },
    // A store with no measured pick and delivery times yet (0078): the plan uses the fixed rates and says so.
    // No random draws, so the other read functions' data stays as it was.
    ai_admin_staffing_rates: ({ p_store_id }) => jsonbOrder({
      store_id: p_store_id, orders_measured: 0, needed: 50, weeks: 4, learned: false, pick_minutes: null, delivery_minutes: null,
      packer: 12, rider: 4, fixed_packer: 12, fixed_rider: 4,
    }),
    ai_admin_product_facts: ({ p_query }) => {
      const p = memo.productFacts ?? productFor(r, p_query);
      return [jsonbOrder({ product_id: p.product_id, name: p.name, item_code: p.item_code, unit_label: p.unit_label, brand: p.brand, ...categoryNames(p.category), is_veg: p.veg, tags: p.tags, description: null, mrp: p.mrp, price: p.price, names: {} })];
    },
    ai_admin_supplier_facts: ({ p_query }) => {
      const name = SUPPLIERS.find((x) => x.toLowerCase().includes(String(p_query).toLowerCase())) ?? p_query;
      const s = memo.supplier;
      return [jsonbOrder({ supplier_id: uuid(r), name, ...s, products: [] })];
    },
  };
  return {
    memo,
    call: async (fn, args = {}) => {
      if (!fns[fn]) fail(`admin_world: no made-up data for the read function ${fn}`);
      return structuredClone(fns[fn](args));
    },
  };
};

/** A supplier's record for a message (ai_admin_supplier_facts, without products). */
export const supplierRecord = (r, today) => {
  const open = Array.from({ length: r.int(0, 3) }, () => {
    const expected = addDays(today, r.int(-6, 5));
    return { purchase_order_id: uuid(r), po_number: `PO${today.slice(2, 4)}${today.slice(5, 7)}-${String(r.int(1, 400)).padStart(5, "0")}`, status: r.pick(["sent", "partly_received", "draft"]), expected_at: expected, overdue: expected < today, lines: r.int(1, 14) };
  });
  return { lead_time_days: r.int(1, 5), payment_terms_days: r.pick([0, 7, 15, 30]), min_order_value: r.int(0, 20) * 50000, is_active: true, open_orders: open, deliveries_90d: r.int(0, 30), late_90d: r.int(0, 8), claims_open: r.int(0, 3), claims_open_amount: r.int(0, 40) * 10000 };
};

// ---------------------------------------------------------------------------------------------
// Running production's admin.ts with them
// ---------------------------------------------------------------------------------------------
const DRAFT_HEAD = prompts.ADMIN_DRAFT_SYSTEM("@@KIND@@").split("@@KIND@@")[0];
const kindOf = (system, today) =>
  system === prompts.ADMIN_SYSTEM(today) ? "read" : system === prompts.ADMIN_SUMMARY_SYSTEM ? "summary" : system === prompts.ADMIN_THEMES_SYSTEM ? "themes" : system.startsWith(DRAFT_HEAD) ? "draft" : "other";

/** An ADMIN_SCHEMA answer: the intent, topic and slots given (every slot, nulls for the others). */
export const adminRead = (intent, topic, slots = {}, unclear = []) => ({
  intent, topic: topic ?? null, slots: Object.fromEntries(Object.keys(prompts.ADMIN_SCHEMA.properties.slots.properties).map((k) => [k, slots[k] ?? null])), unclear,
});

/**
 * Runs admin.ts adminAssistant as an admin who may see every location: the stand-in model reads the
 * request as `read` and answers the summary, themes and draft requests with `answer(kind, input)`.
 * Returns every request admin.ts sent to the model ({ kind, system, user, schema, maxTokens,
 * answer }) and the output it showed.
 */
export const runAdmin = async ({ said, today, read, call, answer }) => {
  const requests = [];
  const provider = {
    name: "local", model: "stand-in", readsImages: false, contextChars: 12_000, usage: { input: 0, output: 0 }, costUsd: () => 0,
    async extract(input, schema, maxTokens) {
      const kind = kindOf(input.system, today);
      const value = kind === "read" ? read : await answer(kind, input);
      requests.push({ kind, system: input.system, user: input.text, schema, maxTokens, answer: value });
      return structuredClone(value);
    },
  };
  const who = { role: "admin", admin: true, support: true, stores: LOCATIONS.map(({ id, code, name, kind }) => ({ id, code, name, kind })) };
  const out = await admin.adminAssistant({
    call: (fn, args) => (fn === "ai_admin_context" ? Promise.resolve(structuredClone(who)) : call(fn, args)),
    providers: [provider], skipped: [], body: { text: said }, today, begin: async () => ({ providers: [provider], skipped: [] }),
  });
  // The classifier's request is the one the admin_intents data frames itself: they must agree.
  const first = requests[0];
  const want = frame.admin(said, today, LOCATION_CODES);
  if (!first || first.kind !== "read" || first.system !== want.system || first.user !== want.user) fail("admin.ts sent the classifier a request that differs from frame.admin; update lib/production.mjs");
  const cleaned = adminIntents.cleanAdminRead(structuredClone(read));
  return { requests, output: out.output, read: cleaned };
};
