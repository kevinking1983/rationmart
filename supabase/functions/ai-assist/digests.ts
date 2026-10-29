/**
 * Ask your data: each report comes with a short summary in words, read first by the model. Small
 * local models answer far better from a summary than from raw report data, and an empty report is
 * explained ("no real orders") instead of looking like missing data. Money is in whole rupees here.
 */
type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const rupees = (paise: unknown) => Math.round(Number(paise ?? 0) / 100);
const num = (v: unknown) => Number(v ?? 0);

export const marginSummary = (data: Row, from: string, to: string): string => {
  const stores = rows(data.stores);
  if (!stores.length) {
    return `No real (non-simulated) delivered orders between ${from} and ${to}, so there are no sales or margins by location to compare. Simulated orders are left out of all reports.`;
  }
  const lines = stores.map((s) =>
    `${s.name}: ${num(s.orders)} orders, sales Rs ${rupees(s.item_sales)}, ` +
    (s.margin_pct === null || s.margin_pct === undefined
      ? "gross margin unknown (no purchase costs recorded)"
      : `gross margin Rs ${rupees(s.gross_margin)} (${s.margin_pct}%)`)
  );
  const costed = stores.filter((s) => s.margin_pct !== null && s.margin_pct !== undefined);
  const byMargin = [...costed].sort((a, b) => num(a.margin_pct) - num(b.margin_pct));
  const top = rows(data.top_items).slice(0, 5).map((i) => `${i.name} (margin Rs ${rupees(i.margin)})`);
  return [
    `Real delivered orders from ${from} to ${to}, by location (highest sales first): ${lines.join("; ")}.`,
    `Highest sales: ${stores[0].name}.`,
    byMargin.length ? `Lowest margin %: ${byMargin[0].name}; highest margin %: ${byMargin[byMargin.length - 1].name}.` : "No location has purchase costs recorded, so margins cannot be compared.",
    top.length ? `Items with the most margin: ${top.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
};

export const stockSummary = (data: Row, days: number): string => {
  const avail = rows(data.availability).map((a) => `${a.name}: ${num(a.in_stock)} of ${num(a.listed)} items in stock${a.pct !== null && a.pct !== undefined ? ` (${a.pct}%)` : ""}`);
  const out = rows(data.hours_out).slice(0, 5).map((h) => `${h.name} at ${h.store} (${num(h.hours)} hours out${h.out_now ? ", out now" : ""})`);
  const waste = rows(data.waste_by_reason).map((w) => `${w.reason}: ${num(w.units)} units, Rs ${rupees(w.value)}`);
  return [
    avail.length ? `Availability now: ${avail.join("; ")}.` : "No locations with listed items.",
    out.length ? `Longest out of stock in the last ${days} days: ${out.join("; ")}.` : `Nothing ran out of stock in the last ${days} days.`,
    waste.length ? `Waste in the last ${days} days by reason: ${waste.join("; ")}.` : `No waste recorded in the last ${days} days.`,
  ].join(" ");
};

export const demandSummary = (data: Row, days: number): string => {
  const searches = rows(data.searches).slice(0, 5).map((s) => `"${s.query}" (${num(s.times)} times)`);
  const items = rows(data.items).slice(0, 5).map((i) => `${i.name} at ${i.store} (${num(i.views_while_out)} views while out of stock)`);
  const c = (data.checkouts ?? {}) as Row;
  return [
    searches.length ? `Searches that found nothing in stock in the last ${days} days: ${searches.join(", ")}.` : `No searches came up empty in the last ${days} days.`,
    items.length ? `Items customers looked at while out of stock: ${items.join("; ")}.` : "No out-of-stock items were looked at.",
    `Checkouts started: ${num(c.started)}; became orders: ${num(c.ordered)}.`,
  ].join(" ");
};
