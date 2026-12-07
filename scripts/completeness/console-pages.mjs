// Every Console page, and whether it shows figures that Console 2's real-figures filter should touch
// (next-level review point 208, the first check). Console 1 and Console 2 are the same Console, so a
// page with totals of orders or money either has the filter (the "Real numbers" button beside its
// title, ExtensionStatsFilter, with its numbers from useStatsSource) or is named in Console 2's panel
// as a page that still counts every order (ration-owner console/src/stats-words.ts NOT_FILTERED;
// the owner's open question, To-discuss #178).
//
// A new page must be added to one list below, which is the decision the check asks for: does it show
// totals of orders or money? ration-owner's own test (test/completeness.test.mjs) reads this file
// too, so Console 2's panel names exactly the pages in COUNTS_EVERY_ORDER.

/** Pages with the filter: the route and the report (apps/admin/src/extension/types.ts StatsReports) it shows. */
export const FILTERED = {
  "/": ["dashboard"],
  "/morning": ["morning"],
  "/control-room": ["controlRoom"],
  "/buying/suggestions": ["reorder"],
  "/inventory/registers": ["inward", "outward", "net"],
  "/orders/failed": ["failedDeliveries"],
  "/reports/forecast": ["forecast"],
  "/reports/margin": ["margin"],
  "/reports/payments": ["payments"],
  "/reports/scorecard": ["scorecard"],
  "/reports/usage": ["usage"],
  // signals build (0181): the "Real numbers" button on Pricing and margins; its real-figure cards follow it.
  "/pricing": ["realFigures"],
  // opsreports build (0179): Reports > Rider scorecard and its online log.
  "/reports/riders": ["riderScorecard", "onlineLog"],
  // sources build (0190): Reports > Where customers came from (review point 151).
  "/reports/sources": ["customerSources"],
  // reports build (0192): the monthly ration scorecard (point 153), complaints per 100 sold (point 155) and its figure on
  // the supplier scorecard (the button moves that column), and the map of where people want us (point 157: today's orders).
  "/reports/ration-scorecard": ["rationScorecard"],
  "/reports/complaints": ["complaints"],
  "/buying/scorecard": ["complaints"],
  "/stores/demand": ["expansionMap"],
  // rv-customer review: Settings > Business Home has the "Real numbers" button too (signals build, 0181): its real buying
  // comes from Business orders. It was listed under NO_ORDER_FIGURES, which the check did not see (the button is in
  // the component the page shows, components/b2b-home.tsx).
  "/settings/business-home": ["realFigures"],
};

/**
 * Pages with totals that still count every order, Console 2's own included, by the name Console 2's
 * panel gives them. Extending the filter to them waits for the owner (To-discuss #178).
 */
export const COUNTS_EVERY_ORDER = {
  "/reports/alerts": "Alerts",
  "/reports/ask": "Ask your data",
  "/reports/what-if": "What-if",
  "/reports/stock-health": "Stock health",
  "/reports/unmet-demand": "Unmet demand",
  "/reports/freshness": "Freshness",
  "/reports/speed": "Speed",
  "/orders/history": "Orders history",
  "/partner": "Business order pages",
  "/partner/dashboard": "Business order pages",
  // testsets build (point 208): found by this check; the panel did not name them yet.
  "/ops/cash": "Cash and UPI",
  "/ops/standing": "Standing orders",
  "/partner/standing": "Standing orders",
};

/**
 * Pages that work on one order, person, item, ticket or rider at a time: lists to act on, not totals.
 * Console 2's own orders show there as what they are (its order page says so), so no filter.
 */
export const ONE_AT_A_TIME = [
  "/orders", "/orders/[id]", "/orders/door", "/orders/checks",
  "/ops/packing", "/ops/photo-orders", "/ops/two-day", "/ops/two-day/calendar", "/ops/morning", "/ops/morning/pick-list", "/ops/two-day/print", "/ops/shelves",
  "/support", "/support/[id]", "/support/new", "/support/approvals", "/support/refunds", "/support/agents",
  "/store-support", "/store-support/[id]", "/store-support/new",
  "/people", "/people/[id]", "/people/wallet", "/people/deletions",
  // Riders and tabs pays each rider what is owed; Console 2's orders go on the tab on purpose (Owner > Rider tabs).
  "/riders", "/riders/roster",
  // recall build (0195, point 221): Stock > Recall acts on one recall's batches and orders (its counts are of that recall).
  "/stock/recall",
  "/stores/clawbacks", "/partner/clawbacks", "/partner/photo-orders",
  // Buying is with suppliers: no customer order is in it.
  "/buying/orders", "/buying/claims", "/buying/suppliers",
  "/coupons",
];

/** Pages with no orders or money figures: settings, the catalogue, stock, people's access, AI set-up, signing in. */
export const NO_ORDER_FIGURES = [
  "/login", "/settings", "/settings/log", "/company", "/rules", "/sections", "/notifications",
  "/riders/rules", "/stores", "/stores/log", "/waitlist",
  "/products", "/products/import", "/products/leeway", "/products/links", "/products/requests", "/products/review", "/products/sizes",
  "/categories", "/dishes", "/festivals", "/banners",
  "/inventory", "/inventory/b2b-prices", "/inventory/default-lists", "/inventory/levels", "/inventory/throw-out",
  "/stock", "/stock/batches", "/stock/checks", "/stock/transfers",
  "/partner/alert-check", "/partner/categories", "/partner/delivery", "/partner/hours", "/partner/listing", "/partner/settings",
  "/partner/stock", "/partner/team",
  "/ai", "/ai/reports", "/ai/scorecard", "/assistant", "/reports/login-codes",
  // search build (0191, point 148): Reports > Search quality counts searches and adds to cart from the apps' events, no orders or money.
  "/reports/search-quality",
  // aiwait build (0196, point 149): AI suggestions waiting for a person; counts suggestions, no orders or money.
  "/ai/waiting",
  // Console 2's own pages (the extension at /x/...): its Books and lists are real figures by design.
  "/x/[...slug]",
];

/**
 * Report cores that take Console 2's lists (p_exclude / p_only) but are not one of StatsReports'
 * own: where each is used instead.
 */
export const OTHER_FILTERABLE_CORES = {
  report_order_passes: "a part of every core above: which orders pass Console 2's lists",
  report_demand_history_core: "a part of the forecast report's and the alerts' cores",
  report_demand_forecast_core: "a part of the forecast report's and the reorder suggestions' cores",
  report_delivery_times_core: "the customers' delivery estimates (every delivery counts); no report page shows it",
  report_delivery_accuracy_core: "the customers' delivery estimates (every delivery counts); no report page shows it",
  report_price_sensitivity_core: "Inventory's price sensitivity (every order counts); no report page shows it",
  report_stock_fixes: "a part of the stock registers' cores",
  report_stock_lines_build: "a part of the stock registers' cores",
  report_analytics_alerts_core: "Reports > Alerts, which still counts every order (COUNTS_EVERY_ORDER)",
  books_sale_lines: "a part of the Books' sales register and GST summary (Console 2's Books)",
  books_sales_register: "Console 2's Books (always real figures)",
  books_gst_summary: "Console 2's Books (always real figures)",
  books_payments: "Console 2's Books (always real figures)",
  books_stock_value: "Console 2's Books (always real figures)",
  books_rider_pay: "Console 2's Books (always real figures)",
  admin_use_real_figure: "Pricing and margins' \"Use the real figure\": works the figure out again with the same lists as the realFigures report",
};
