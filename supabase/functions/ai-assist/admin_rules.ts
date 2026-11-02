/**
 * The admin assistant's fixed rules (not AI): figures and sentences from the read functions'
 * results, and the recommendations (what to order, price cuts and changes, tickets first,
 * duplicates, a rider, staffing). Every number here is worked out by RATION; the AI at most
 * phrases a summary of them. Pure functions, tested in admin_test.ts.
 */
export type Row = Record<string, unknown>;
export type Figure = { label: string; value: string };
/** `names`: columns holding people's names (riders); a model is sent labels instead (names.ts). */
export type Table = { title: string; columns: string[]; rows: (string | number | null)[][]; names?: { column: number; as: string }[] };
export type Facts = { title: string; figures: Figure[]; sentences: string[]; tables: Table[]; notes?: string[] };

export const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
export const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
/** Rupees from paise, Indian grouping: "Rs 1,23,456". */
export const rs = (paise: unknown) => `Rs ${Math.round(num(paise) / 100).toLocaleString("en-IN")}`;
export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : null);
const signed = (n: number, unit = "") => `${n > 0 ? "+" : ""}${n}${unit}`;

// ---------------------------------------------------------------------------------------------
// Prices: the console's bulk action sets a price as a percentage off MRP, rounded to the rupee
// (partner_bulk_update 'price_off_mrp'); these give the percentage for a wanted price.
// ---------------------------------------------------------------------------------------------
/** The price partner_bulk_update gives for a percentage off MRP (paise, whole rupees, at least Re 1, at most MRP). */
export const priceOffMrp = (mrp: number, percent: number) => Math.min(mrp, Math.max(100, Math.round((mrp * (100 - percent)) / 10_000) * 100));
/** The percentage off MRP (2 decimals) that gives this price, rounded to the rupee. */
export const percentForPrice = (mrp: number, price: number): number => {
  const target = Math.min(mrp, Math.max(100, Math.round(price / 100) * 100));
  const p = Math.round((100 - (target * 100) / mrp) * 100) / 100;
  return Math.max(0, Math.min(99, p));
};

// ---------------------------------------------------------------------------------------------
// 1. Purchase orders to place (from the reorder formula, admin_reorder_suggestions)
// ---------------------------------------------------------------------------------------------
/** basis "forecast": sized from the demand forecast (AI feature demand_forecast); otherwise the 28-day formula. */
export type ReorderLine = { product_id: string; name: string; unit_label: string; quantity: number; unit_price: number | null; cost: number; why: string; basis?: string };
export type ReorderOrder = { supplier_id: string; supplier: string; store_id: string; store_code: string; lines: ReorderLine[]; total: number };
export type ReorderPlan = { type: "reorder"; orders: ReorderOrder[]; without_supplier: { store_code: string; product_id: string; name: string; quantity: number; why: string }[] };

export const planReorder = (perStore: { store: { id: string; code: string }; rows: Row[] }[]): ReorderPlan => {
  const orders = new Map<string, ReorderOrder>();
  const without: ReorderPlan["without_supplier"] = [];
  for (const { store, rows: list } of perStore) {
    for (const r of list) {
      if (r.within_budget === false || num(r.suggested) <= 0) continue;
      const line: ReorderLine = {
        product_id: String(r.product_id), name: String(r.name), unit_label: String(r.unit_label ?? ""), quantity: num(r.suggested),
        unit_price: r.unit_price === null || r.unit_price === undefined ? null : num(r.unit_price), cost: num(r.cost), why: String(r.reason ?? ""),
        ...(r.basis === "forecast" ? { basis: "forecast" } : {}),
      };
      if (!r.supplier_id) {
        without.push({ store_code: store.code, product_id: line.product_id, name: line.name, quantity: line.quantity, why: line.why });
        continue;
      }
      const key = `${store.id}|${r.supplier_id}`;
      const o = orders.get(key) ?? { supplier_id: String(r.supplier_id), supplier: String(r.supplier ?? ""), store_id: store.id, store_code: store.code, lines: [], total: 0 };
      o.lines.push(line);
      o.total += line.cost;
      orders.set(key, o);
    }
  }
  return { type: "reorder", orders: [...orders.values()].sort((a, b) => b.total - a.total), without_supplier: without };
};

const forecastLines = (plan: ReorderPlan) => plan.orders.reduce((n, o) => n + o.lines.filter((l) => l.basis === "forecast").length, 0);

export const reorderFacts = (plan: ReorderPlan): Facts => ({
  title: "Purchase orders to place",
  figures: [
    { label: "Purchase orders", value: String(plan.orders.length) },
    { label: "Items", value: String(plan.orders.reduce((n, o) => n + o.lines.length, 0)) },
    { label: "Total at last cost", value: rs(plan.orders.reduce((n, o) => n + o.total, 0)) },
    ...(plan.without_supplier.length ? [{ label: "Items with no preferred supplier", value: String(plan.without_supplier.length) }] : []),
  ],
  sentences: plan.orders.length
    ? [`${plan.orders.length} purchase order(s) to place: ${plan.orders.map((o) => `${o.supplier} for ${o.store_code} (${o.lines.length} items, ${rs(o.total)})`).join("; ")}.`,
       "Quantities come from the reorder formula: sales on days in stock, stock and orders on the way, the supplier's lead time, a safety buffer, case sizes.",
       ...(forecastLines(plan) ? [`${forecastLines(plan)} item(s) are sized from the demand forecast (AI) over the lead time and cover days, with safety stock from its error.`] : [])]
    : ["Nothing needs ordering now by the reorder formula."],
  tables: [],
  notes: plan.without_supplier.length ? [`${plan.without_supplier.length} item(s) need ordering but have no preferred supplier: set one in Buying > Suppliers.`] : [],
});

// ---------------------------------------------------------------------------------------------
// 2. Price cuts for batches near expiry
// ---------------------------------------------------------------------------------------------
export type PriceItem = {
  store_id: string; store_code: string; product_id: string; name: string; unit_label: string; mrp: number; price_now: number;
  new_price: number; percent_off_mrp: number; unit_cost: number | null; below_cost: boolean; why: string;
  batch_code?: string | null; expiry_date?: string; days_left?: number; quantity_left?: number;
};

export const expiryCuts = (batches: Row[]): { type: "expiry_price_cut"; items: PriceItem[]; expired: Row[] } => {
  const expired = batches.filter((b) => num(b.days_left) < 0);
  const groups = new Map<string, Row[]>();
  for (const b of batches.filter((x) => num(x.days_left) >= 0)) {
    const key = `${b.store_id}|${b.product_id}`;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  const items: PriceItem[] = [];
  for (const list of groups.values()) {
    const b = list.sort((x, y) => String(x.expiry_date).localeCompare(String(y.expiry_date)))[0];
    const qty = list.reduce((n, x) => n + num(x.quantity_left), 0);
    const daily = num(b.sold_28d) / 28;
    const days = Math.max(1, num(b.days_left));
    const sellable = Math.floor(daily * days);
    if (qty <= sellable) continue; // sells in time at today's pace
    const mrp = num(b.mrp);
    const priceNow = num(b.price);
    const over = sellable > 0 ? qty / sellable : Infinity;
    const extra = over < 1.5 ? 10 : over < 3 ? 20 : 30;
    const offNow = mrp > 0 ? Math.max(0, Math.round(100 - (priceNow * 100) / mrp)) : 0;
    const percent = Math.min(50, offNow + extra);
    const newPrice = priceOffMrp(mrp, percent);
    if (newPrice >= priceNow) continue;
    const cost = b.unit_cost === null || b.unit_cost === undefined ? null : num(b.unit_cost);
    items.push({
      store_id: String(b.store_id), store_code: String(b.store_code), product_id: String(b.product_id), name: String(b.name), unit_label: String(b.unit_label ?? ""),
      mrp, price_now: priceNow, new_price: newPrice, percent_off_mrp: percent, unit_cost: cost, below_cost: cost !== null && newPrice < cost,
      batch_code: (b.batch_code as string | null) ?? null, expiry_date: String(b.expiry_date), days_left: num(b.days_left), quantity_left: qty,
      why: `${qty} left, the first expiring ${b.expiry_date} (${num(b.days_left)} day(s)); sells about ${Math.round(daily * 10) / 10} a day, so about ${sellable} would sell in time. ` +
        `${percent}% off MRP (now ${offNow}%).${cost !== null && newPrice < cost ? " Below cost: still less lost than writing it off." : ""}`,
    });
  }
  return { type: "expiry_price_cut", items: items.sort((a, b) => (a.days_left ?? 0) - (b.days_left ?? 0)).slice(0, 20), expired };
};

export const priceFacts = (title: string, items: PriceItem[], extra: string[] = []): Facts => ({
  title,
  figures: [{ label: "Items", value: String(items.length) }, ...items.slice(0, 5).map((i) => ({ label: `${i.name} at ${i.store_code}`, value: `${rs(i.price_now)} to ${rs(i.new_price)}` }))],
  sentences: items.length
    ? [`${items.length} price change(s) suggested: ${items.slice(0, 5).map((i) => `${i.name} at ${i.store_code} from ${rs(i.price_now)} to ${rs(i.new_price)}`).join("; ")}.`, ...extra]
    : ["No price change is suggested.", ...extra],
  tables: [],
});

// ---------------------------------------------------------------------------------------------
// 3. Price changes: what the admin asked for, or margins below the floor and items that do not sell
// ---------------------------------------------------------------------------------------------
export const MARGIN_FLOOR_PCT = 8;
export const MARGIN_TARGET_PCT = 12;

export const priceChanges = (facts: Row[], store: { id: string; code: string }, ask: { percent: number | null; direction: 1 | -1; product: string | null }):
  { type: "price_change"; items: PriceItem[] } => {
  const items: PriceItem[] = [];
  for (const f of facts) {
    const mrp = num(f.mrp);
    const now = num(f.price);
    const cost = f.unit_cost === null || f.unit_cost === undefined ? null : num(f.unit_cost);
    const margin = cost !== null && now > 0 ? Math.round(((now - cost) * 1000) / now) / 10 : null;
    let wanted: number | null = null;
    let why = "";
    if (ask.percent !== null && ask.product) {
      wanted = now * (1 + (ask.direction * ask.percent) / 100);
      why = `${ask.direction > 0 ? "Up" : "Down"} ${ask.percent}% as asked.`;
    } else if (cost !== null && margin !== null && margin < MARGIN_FLOOR_PCT) {
      wanted = Math.ceil(cost / (1 - MARGIN_TARGET_PCT / 100) / 100) * 100;
      why = `Margin ${margin}% is below the ${MARGIN_FLOOR_PCT}% floor (last cost ${rs(cost)}); this price gives about ${MARGIN_TARGET_PCT}%.`;
    } else if (num(f.sold_28d) === 0 && num(f.available) > 20) {
      wanted = Math.max(cost !== null ? Math.ceil((cost * 1.02) / 100) * 100 : 0, now * 0.95);
      why = `Nothing sold in 28 days with ${num(f.available)} in stock: 5% lower${cost !== null ? ", still above cost" : ""}.`;
    }
    if (wanted === null) continue;
    const percent = percentForPrice(mrp, wanted);
    const newPrice = priceOffMrp(mrp, percent);
    if (newPrice === now) continue;
    if (wanted > mrp) why += " Capped at MRP.";
    items.push({
      store_id: store.id, store_code: store.code, product_id: String(f.product_id), name: String(f.name), unit_label: String(f.unit_label ?? ""), mrp, price_now: now,
      new_price: newPrice, percent_off_mrp: percent, unit_cost: cost, below_cost: cost !== null && newPrice < cost, why,
    });
  }
  return { type: "price_change", items: items.slice(0, 15) };
};

// ---------------------------------------------------------------------------------------------
// 4. Which tickets first
// ---------------------------------------------------------------------------------------------
export type TicketPick = { ticket_id: string; ticket_number: string; category: string; status: string; priority_now: string; priority: "normal" | "high" | "urgent"; score: number; why: string };

export const ticketOrder = (queue: Row[], limit = 10): { type: "ticket_priority"; tickets: TicketPick[] } => {
  const picks = queue.map((t) => {
    const why: string[] = [];
    let score = 0;
    const due = t.due_in_minutes === null || t.due_in_minutes === undefined ? null : num(t.due_in_minutes);
    if (due !== null && due < 0) {
      score += 50 + Math.min(30, Math.round(-due / 10));
      why.push(`first reply overdue by ${-due} min`);
    } else if (due !== null && due <= 15) {
      score += 25;
      why.push(`first reply due in ${due} min`);
    }
    const waiting = num(t.customer_messages_waiting);
    if (waiting > 0) {
      score += Math.min(24, waiting * 8);
      why.push(`${waiting} customer message(s) unanswered`);
    }
    const cat = String(t.category ?? "");
    if (/payment|refund|money|wallet/.test(cat)) (score += 20, why.push("about money"));
    else if (/missing|damaged|wrong|quality|expired/.test(cat)) (score += 15, why.push("item problem"));
    else if (/late/.test(cat)) (score += 10, why.push("late order"));
    if (num(t.order_total) >= 100_000) (score += 10, why.push(`order of ${rs(t.order_total)}`));
    if (!t.assigned) (score += 5, why.push("nobody has it"));
    if (t.status === "waiting_approval") (score -= 10, why.push("waiting for an approval"));
    if (t.status === "waiting_customer") (score -= 20, why.push("waiting for the customer"));
    const priority: TicketPick["priority"] = score >= 60 ? "urgent" : score >= 30 ? "high" : "normal";
    return { ticket_id: String(t.ticket_id), ticket_number: String(t.ticket_number), category: cat, status: String(t.status), priority_now: String(t.priority ?? "normal"), priority, score, why: why.join("; ") || "no deadline close" };
  });
  return { type: "ticket_priority", tickets: picks.sort((a, b) => b.score - a.score || a.ticket_number.localeCompare(b.ticket_number)).slice(0, limit) };
};

// ---------------------------------------------------------------------------------------------
// 5. Duplicate products: keep the one that sells (then holds stock, then the oldest); hide the rest
// ---------------------------------------------------------------------------------------------
export type MergeGroup = { reason: string; keep: Row; hide: Row[]; why: string };

export const duplicateMerges = (groups: Row[]): { type: "merge_duplicates"; groups: MergeGroup[] } => ({
  type: "merge_duplicates",
  groups: groups.map((g) => {
    const list = [...rows(g.products)].sort((a, b) => num(b.sold_90d) - num(a.sold_90d) || num(b.stock) - num(a.stock) || String(a.created_at).localeCompare(String(b.created_at)));
    const [keep, ...hide] = list;
    return {
      reason: String(g.reason), keep, hide,
      why: `${g.reason === "barcode" ? "Same barcode" : "Same name and pack size"}. Keep ${keep?.name} (${num(keep?.sold_90d)} sold in 90 days, ${num(keep?.stock)} in stock); hide ${hide.map((h) => `${h.name} (${num(h.sold_90d)} sold, ${num(h.stock)} in stock)`).join(", ")}.`,
    };
  }).filter((g) => g.keep && g.hide.length),
});

// ---------------------------------------------------------------------------------------------
// 6. A rider for an order (a suggestion; the auto-assign rule in Settings stays as it is)
// ---------------------------------------------------------------------------------------------
export const rankRiders = (options: Row): {
  type: "rider_for_order"; order_id: string; order_number: string; store_code: string; status: string; has_rider: boolean; auto_assign: boolean;
  rider_id: string | null; rider_name: string | null; options: Row[]; why: string;
} => {
  const order = (options.order ?? {}) as Row;
  const list = rows(options.riders).filter((r) => !r.declined)
    .sort((a, b) => num(a.active_orders) - num(b.active_orders) || num(a.distance_m) - num(b.distance_m) || num(a.delivered_today) - num(b.delivered_today));
  const best = list[0] ?? null;
  const withWhy = list.map((r) => ({ ...r, why: `${num(r.active_orders)} order(s) on hand, ${Math.round(num(r.distance_m))} m from the location, ${num(r.delivered_today)} delivered today, ${num(r.failed_30d)} failed in 30 days` }));
  return {
    type: "rider_for_order", order_id: String(order.order_id), order_number: String(order.order_number), store_code: String(order.store_code), status: String(order.status),
    has_rider: !!order.has_rider, auto_assign: !!order.auto_assign, rider_id: best ? String(best.rider_id) : null, rider_name: best ? String(best.name) : null,
    options: withWhy.slice(0, 5),
    why: best ? `Fewest orders on hand, then nearest: ${withWhy[0].why}.` : "No rider is online near this location now.",
  };
};

// ---------------------------------------------------------------------------------------------
// 7. Staffing for busy hours: one packer packs about 12 orders an hour, one rider delivers about 3
// ---------------------------------------------------------------------------------------------
export const ORDERS_PER_PACKER_HOUR = 12;
export const ORDERS_PER_RIDER_HOUR = 3;

export const staffingPlan = (busy: Row) => {
  const hours = rows(busy.hours).filter((h) => num(h.orders_per_day) > 0).map((h) => {
    const peak = Math.max(num(h.busiest_day), Math.ceil(num(h.orders_per_day)));
    return { hour: num(h.hour), orders_per_day: num(h.orders_per_day), busiest_day: num(h.busiest_day),
             packers: Math.max(1, Math.ceil(peak / ORDERS_PER_PACKER_HOUR)), riders: Math.max(1, Math.ceil(peak / ORDERS_PER_RIDER_HOUR)) };
  });
  const top = [...hours].sort((a, b) => b.orders_per_day - a.orders_per_day).slice(0, 3);
  const store = (busy.store ?? {}) as Row;
  return {
    type: "staffing" as const, store_id: String(store.id), store_code: String(store.code), days: num(busy.days), hours, busy_hours: top.map((h) => h.hour),
    staff_now: num(busy.staff), riders_now: num(busy.riders),
    why: top.length
      ? `Busiest hours (last ${num(busy.days)} days): ${top.map((h) => `${h.hour}:00 (${h.orders_per_day} orders a day on average, ${h.busiest_day} on the busiest day)`).join("; ")}. ` +
        `Sized for the busiest day, at about ${ORDERS_PER_PACKER_HOUR} orders an hour per packer and ${ORDERS_PER_RIDER_HOUR} per rider.`
      : "No orders in this period.",
  };
};

// ---------------------------------------------------------------------------------------------
// Figures for answers, explanations and summaries
// ---------------------------------------------------------------------------------------------
export const salesFacts = (data: Row, label: string): Facts => {
  const t = (data.totals ?? {}) as Row;
  const stores = rows(data.stores);
  return {
    title: `Orders and sales, ${label}`,
    figures: [
      { label: "Orders", value: String(num(t.orders)) }, { label: "Delivered", value: String(num(t.delivered)) },
      { label: "Cancelled", value: String(num(t.cancelled)) }, { label: "Sales", value: rs(t.sales) },
      ...(t.avg_order !== null && t.avg_order !== undefined ? [{ label: "Average order", value: rs(t.avg_order) }] : []),
    ],
    sentences: [
      num(t.orders) ? `${num(t.orders)} orders ${label} (${num(t.delivered)} delivered, ${num(t.cancelled)} cancelled), sales ${rs(t.sales)}.` : `No orders ${label}.`,
      stores.length > 1 ? `Most sales: ${stores[0].name} (${rs(stores[0].sales)}).` : "",
    ].filter(Boolean),
    tables: [{ title: "By location", columns: ["Location", "Orders", "Delivered", "Cancelled", "Sales", "Average order"],
               rows: stores.map((s) => [String(s.code), num(s.orders), num(s.delivered), num(s.cancelled), rs(s.sales), s.avg_order === null ? null : rs(s.avg_order)]) }],
  };
};

export const marginTotals = (report: Row) => {
  const stores = rows(report.stores);
  const sales = stores.reduce((n, s) => n + num(s.item_sales), 0);
  const gross = stores.reduce((n, s) => n + num(s.gross_margin), 0);
  const costed = stores.reduce((n, s) => n + num(s.gross_margin) + num(s.cogs), 0);
  return {
    sales, gross, costed, margin_pct: pct(gross, costed),
    discounts: stores.reduce((n, s) => n + num(s.discounts), 0), refunds: stores.reduce((n, s) => n + num(s.refunds), 0),
    write_offs: stores.reduce((n, s) => n + num(s.write_offs), 0), orders: stores.reduce((n, s) => n + num(s.orders), 0),
  };
};

export const marginFacts = (report: Row, label: string): Facts => {
  const t = marginTotals(report);
  const stores = rows(report.stores);
  return {
    title: `Margin, ${label}`,
    figures: [
      { label: "Item sales", value: rs(t.sales) }, { label: "Gross margin", value: rs(t.gross) },
      ...(t.margin_pct !== null ? [{ label: "Margin %", value: `${t.margin_pct}%` }] : []),
    ],
    sentences: stores.length
      ? [`Delivered orders ${label}: item sales ${rs(t.sales)}, gross margin ${rs(t.gross)}${t.margin_pct !== null ? ` (${t.margin_pct}% of sales with a known cost)` : ""}.`]
      : [`No delivered orders ${label}, so no margin to show.`],
    tables: [{ title: "By location", columns: ["Location", "Orders", "Item sales", "Gross margin", "Margin %", "Write-offs"],
               rows: stores.map((s) => [String(s.code ?? s.name), num(s.orders), rs(s.item_sales), rs(s.gross_margin), s.margin_pct === null || s.margin_pct === undefined ? null : `${s.margin_pct}%`, rs(s.write_offs)]) }],
  };
};

/** Why the margin fell: the two periods side by side, and the items whose margin moved most. */
export const marginDropFacts = (now: Row, before: Row, itemsNow: Row[], itemsBefore: Row[], labels: [string, string]): Facts => {
  const a = marginTotals(now);
  const b = marginTotals(before);
  const prev = new Map(itemsBefore.map((i) => [String(i.product_id), i]));
  const moved = itemsNow.map((i) => {
    const p = prev.get(String(i.product_id));
    const mNow = pct(num(i.margin), num(i.sales));
    const mBefore = p ? pct(num(p.margin), num(p.sales)) : null;
    return { name: String(i.name), margin_now: num(i.margin), margin_before: p ? num(p.margin) : 0, pct_now: mNow, pct_before: mBefore,
             cost_now: num(i.avg_cost), cost_before: p ? num(p.avg_cost) : null, price_now: num(i.avg_price), price_before: p ? num(p.avg_price) : null };
  }).filter((m) => m.pct_before !== null && m.pct_now !== null && (m.pct_now as number) < (m.pct_before as number))
    .sort((x, y) => (x.margin_now - x.margin_before) - (y.margin_now - y.margin_before)).slice(0, 8);
  const sentences = [
    `Margin ${labels[0]}: ${a.margin_pct ?? "unknown"}% (${rs(a.gross)} on ${rs(a.sales)} of item sales); ${labels[1]}: ${b.margin_pct ?? "unknown"}% (${rs(b.gross)} on ${rs(b.sales)}).`,
  ];
  if (a.discounts !== b.discounts) sentences.push(`Discounts went from ${rs(b.discounts)} to ${rs(a.discounts)}.`);
  if (a.write_offs !== b.write_offs) sentences.push(`Write-offs went from ${rs(b.write_offs)} to ${rs(a.write_offs)}.`);
  if (a.refunds !== b.refunds) sentences.push(`Refunds went from ${rs(b.refunds)} to ${rs(a.refunds)}.`);
  for (const m of moved.slice(0, 3)) {
    const why = m.cost_before !== null && m.cost_now > m.cost_before ? `its cost rose from ${rs(m.cost_before)} to ${rs(m.cost_now)}`
      : m.price_before !== null && m.price_now < m.price_before ? `its price fell from ${rs(m.price_before)} to ${rs(m.price_now)}` : "its mix changed";
    sentences.push(`${m.name}: margin ${m.pct_before}% to ${m.pct_now}% (${why}).`);
  }
  return {
    title: "Why the margin moved",
    figures: [
      { label: `Margin % ${labels[0]}`, value: a.margin_pct === null ? "unknown" : `${a.margin_pct}%` },
      { label: `Margin % ${labels[1]}`, value: b.margin_pct === null ? "unknown" : `${b.margin_pct}%` },
      { label: `Gross margin ${labels[0]}`, value: rs(a.gross) }, { label: `Gross margin ${labels[1]}`, value: rs(b.gross) },
      { label: `Discounts ${labels[0]}`, value: rs(a.discounts) }, { label: `Write-offs ${labels[0]}`, value: rs(a.write_offs) },
    ],
    sentences,
    tables: [{ title: "Items whose margin fell", columns: ["Item", "Margin % before", "Margin % now", "Avg cost before", "Avg cost now", "Avg price before", "Avg price now"],
               rows: moved.map((m) => [m.name, m.pct_before, m.pct_now, m.cost_before === null ? null : rs(m.cost_before), rs(m.cost_now), m.price_before === null ? null : rs(m.price_before), rs(m.price_now)]) }],
  };
};

const MEASURES: [string, string, boolean][] = [
  ["orders", "Orders", false], ["delivered", "Delivered", false], ["cancelled", "Cancelled", false], ["sales", "Sales", true],
  ["failed_deliveries", "Failed deliveries", false], ["tickets_opened", "Tickets opened", false], ["lost_units", "Units lost or damaged", false],
  ["lost_value", "Stock lost (at cost)", true], ["stock_outs", "Items that ran out", false], ["ratings", "Ratings", false],
];

/** What changed: each measure now, before and the change. */
export const changeFacts = (now: Row, before: Row, labels: [string, string]): Facts => {
  const lines = MEASURES.map(([k, label, money]) => {
    const a = num(now[k]);
    const b = num(before[k]);
    const change = b ? Math.round(((a - b) * 1000) / b) / 10 : null;
    return { label, a, b, money, change };
  });
  const moved = lines.filter((l) => l.a !== l.b).sort((x, y) => Math.abs(y.change ?? 100) - Math.abs(x.change ?? 100));
  const show = (l: { a: number; b: number; money: boolean }, which: "a" | "b") => (l.money ? rs(l[which]) : String(l[which]));
  return {
    title: "What changed",
    figures: lines.flatMap((l) => [{ label: `${l.label} ${labels[0]}`, value: show(l, "a") }, { label: `${l.label} ${labels[1]}`, value: show(l, "b") }]),
    sentences: moved.length
      ? moved.slice(0, 5).map((l) => `${l.label}: ${show(l, "a")} ${labels[0]} against ${show(l, "b")} ${labels[1]}${l.change !== null ? ` (${signed(l.change, "%")})` : ""}.`)
      : [`Nothing changed between ${labels[0]} and ${labels[1]}.`],
    tables: [{ title: "Now and before", columns: ["Measure", labels[0], labels[1], "Change"],
               rows: lines.map((l) => [l.label, show(l, "a"), show(l, "b"), l.change === null ? null : signed(l.change, "%")]) }],
  };
};

/** Why the net register of an item does not add up (from ai_admin_register_explain). */
export const registerFacts = (x: Row): Facts => {
  const p = (x.product ?? {}) as Row;
  const store = (x.store ?? {}) as Row;
  const n = (x.net ?? null) as Row | null;
  const brk = (x.first_break ?? null) as Row | null;
  const held = x.held_now === null || x.held_now === undefined ? null : num(x.held_now);
  const total = num(x.lines_total);
  const sentences: string[] = [];
  if (n) {
    sentences.push(`${p.name} at ${store.code}, ${x.from} to ${x.to}: opening ${num(n.opening)}, in ${num(n.inward)}, out ${num(n.outward)}, closing ${num(n.closing)}; the location holds ${num(n.held)}.`);
  }
  if (held !== null && held !== total) sentences.push(`All its stock lines add up to ${total}, but the stock held is ${held}: ${Math.abs(held - total)} unit(s) ${held > total ? "more" : "fewer"} than the lines say.`);
  else if (n && n.matches) sentences.push("The register adds up to the stock held: there is no mismatch for this item now.");
  if (brk) {
    sentences.push(`The first line that does not follow is the ${brk.kind} line of ${String(brk.at).slice(0, 16).replace("T", " ")}${brk.reference ? ` (${brk.reference})` : ""}: it records ${num(brk.recorded_after)} after it, while the lines before it add up to ${num(brk.lines_add_up_to)}. The stock was changed there without a line of its own.`);
  } else if (held !== null && held !== total) {
    sentences.push("Every line follows the one before it, so the stock was changed after the last line without a line of its own.");
  }
  return {
    title: `Register of ${p.name ?? "the item"} at ${store.code ?? "the location"}`,
    figures: [
      ...(n ? [{ label: "Opening", value: String(num(n.opening)) }, { label: "In", value: String(num(n.inward)) }, { label: "Out", value: String(num(n.outward)) },
               { label: "Closing (register)", value: String(num(n.closing)) }, { label: "Held", value: String(num(n.held)) }] : []),
      { label: "Lines add up to", value: String(total) },
      ...(held !== null ? [{ label: "Stock held now", value: String(held) }] : []),
      ...(brk ? [{ label: "First line that does not follow, recorded after", value: String(num(brk.recorded_after)) }, { label: "Lines before it add up to", value: String(num(brk.lines_add_up_to)) }] : []),
    ],
    sentences,
    tables: [
      { title: "In the period, by kind", columns: ["Kind", "Lines", "Quantity"], rows: rows(x.by_kind).map((k) => [String(k.kind), num(k.lines), num(k.quantity)]) },
      { title: "Last lines", columns: ["When", "Kind", "Quantity", "Recorded after", "Lines add up to", "Reference"],
        rows: rows(x.lines).map((l) => [String(l.at).slice(0, 16).replace("T", " "), String(l.kind), num(l.quantity), num(l.recorded_after), num(l.lines_add_up_to), (l.reference as string) ?? null]) },
    ],
  };
};

/** Counts per theme from the texts the AI grouped (the AI gives text numbers; RATION counts). */
export const countThemes = (themes: { theme: string; items: number[] }[], known: number[]): { theme: string; count: number }[] => {
  const ok = new Set(known);
  const used = new Set<number>();
  return themes.map((t) => {
    const items = [...new Set(t.items)].filter((n) => ok.has(n) && !used.has(n));
    items.forEach((n) => used.add(n));
    return { theme: t.theme.slice(0, 80), count: items.length };
  }).filter((t) => t.count > 0).sort((a, b) => b.count - a.count);
};
