// The Console extension contract (docs/production/DESIGN.md, section 3).
//
// A Console extension is a folder of code that a system builds into its Console. With
// CONSOLE_EXTENSION=<folder, relative to the code root> next.config.ts points the module
// "@ration/console-extension" at <folder>/src/index.tsx, whose default export is a
// ConsoleExtension; without it the module is none.ts ({}) and every place below stays empty.
//
// The extension is compiled with the Console: it imports react, @tanstack/react-query and @ration/*
// as the Console does, and the Console's own pieces (Supabase client, sign-in, UI kit, API helpers,
// these types) from "@ration/console-host" (host.ts). Its browser code reaches its own service at
// /x-api/... (a rewrite to CONSOLE_EXTENSION_API, set at build time).
//
// Nothing of an extension shows until canUse says yes for the signed-in person; its service and the
// database still check every request themselves.
import type { ControlRoom, CustomerRow, DashboardStats, FailedDeliveriesReport, MarginReport, Profile, RegisterArgs, ReorderSuggestion, StockNetLine, StockRegisterLine } from "@ration/api";
import type { ForecastReport, PaymentFigures, UsageArgs, UsageReport } from "@ration/api";
// reports build (0142).
import type { MorningReport, ScorecardReport } from "@ration/api";
// signals build (0181).
import type { RealFigurePart, RealFigures } from "@ration/api";
// opsreports build (0179).
import type { OnlineLog, RiderScorecard } from "@ration/api";
// sources build (0190).
import type { CustomerSourcesReport } from "@ration/api";
// reports build (0192).
import type { ComplaintsArgs, ComplaintsReport, ExpansionArgs, ExpansionMap, RationScorecard, RationScorecardArgs } from "@ration/api";
import type { Tables } from "@ration/shared";
import type { ComponentType } from "react";

/** Links in the admin menu, before the Console's "Admin" group: [href, label] pairs. */
export interface ExtensionNavGroup {
  title: string;
  items: readonly (readonly [href: string, label: string])[];
  /**
   * heavy build: whether the group stays open on the long, folded menu (Console 2's Owner and
   * Books: true). Left out, it stays open too; false folds it like the Console's own groups.
   */
  stayOpen?: boolean;
}

/**
 * A page at /x/<key> (link to it as "/x/<key>"). A key may have several parts ("orders/new"); the
 * longest key that matches the address wins, and `path` is the rest of the address after it.
 */
export type ExtensionPage = ComponentType<{ path: string[] }>;

/** The order as the order page loads it. */
export type ExtensionOrder = Tables<"orders"> & {
  order_items: Tables<"order_items">[];
  order_events: Tables<"order_events">[];
  payments: { status: string; provider: string }[];
  /** The customer. */
  profiles: { full_name: string | null; phone: string | null } | null;
};

export interface OrderPanelProps {
  order: ExtensionOrder;
  /** Loads the order (and the order lists) again after a change. */
  refresh: () => void;
}

export interface PeopleToolsProps {
  /** The people on the page shown (newest first, 50 at a time, or a search's matches). */
  people: CustomerRow[];
  /** Given: the tools for this person, at the end of their row. Not given: the tools above the list. */
  person?: CustomerRow;
  /** Loads the people (and the riders) again after a change. */
  refresh: () => void;
}

/**
 * The reports whose numbers an extension may serve while its stats filter is on, with their
 * arguments and results: the same shapes as the Console's own (packages/api reports and purchasing).
 */
export interface StatsReports {
  /** The dashboard's tiles (staff_dashboard). */
  dashboard: { args: { storeId: string | null }; result: DashboardStats };
  /** Profit by location (admin_margin_report); dates as YYYY-MM-DD. */
  margin: { args: { from: string; to: string; storeId: string | null }; result: MarginReport };
  /** The control room (admin_control_room). */
  controlRoom: { args: Record<string, never>; result: ControlRoom };
  /** Reorder suggestions (admin_reorder_suggestions); budget in paise. */
  reorder: { args: { storeId: string; budget: number | null; coverDays: number; safetyDays: number }; result: ReorderSuggestion[] };
  /** Failed deliveries (admin_failed_deliveries; core report_failed_deliveries_core); dates as YYYY-MM-DD. */
  failedDeliveries: { args: { from: string; to: string; storeId: string | null }; result: FailedDeliveriesReport };
  /** The stock registers (stock_inward_register, stock_outward_register, stock_net_register; cores report_stock_*_core with p_exclude_orders and p_adjust). */
  inward: { args: RegisterArgs; result: StockRegisterLine[] };
  outward: { args: RegisterArgs; result: StockRegisterLine[] };
  net: { args: RegisterArgs; result: StockNetLine[] };
  /** Reports > Forecast (admin_demand_forecast; core report_demand_forecast_report_core with p_exclude / p_only). */
  forecast: { args: { storeId: string; productId: string | null }; result: ForecastReport };
  /** Reports > Usage (admin_usage_report; core report_usage_core with p_exclude / p_only): visits follow their orders. */
  usage: { args: UsageArgs; result: UsageReport };
  /** Reports > Payments (admin_payment_figures; core report_payment_figures_core with p_exclude / p_only). */
  payments: { args: { from: string; to: string; storeId: string | null }; result: PaymentFigures };
  // reports build (0142):
  /** The morning page (admin_morning; core report_morning_core with p_exclude / p_only): yesterday, all stores or one. */
  morning: { args: { storeId: string | null }; result: MorningReport };
  /** Reports > Store scorecard (admin_store_scorecard; core report_store_scorecard_core with p_exclude / p_only). */
  scorecard: { args: { weeks: number; storeId: string | null }; result: ScorecardReport };
  // signals build (0181):
  /** Real figures beside the estimates (admin_real_figures; core report_real_figures_core with p_exclude / p_only); the result carries the lists back. */
  realFigures: { args: { parts: RealFigurePart[] | null }; result: RealFigures };
  // opsreports build (0179):
  /** Reports > Rider scorecard (admin_rider_scorecard; core report_rider_scorecard_core with p_exclude / p_only); week: any day of the India week. */
  riderScorecard: { args: { week: string | null }; result: RiderScorecard };
  /** Reports > Rider scorecard, the online log (admin_online_log; core report_online_log_core with p_exclude / p_only): orders follow the lists, riders online do not. */
  onlineLog: { args: { day: string | null; storeId: string | null }; result: OnlineLog };
  // sources build (0190):
  /** Reports > Where customers came from (admin_customer_sources; core report_customer_sources_core with p_exclude / p_only); the last `weeks` India weeks. */
  customerSources: { args: { weeks: number }; result: CustomerSourcesReport };
  // reports build (0192):
  /** Reports > Monthly ration scorecard (admin_ration_scorecard; core report_ration_scorecard_core with p_exclude / p_only); the 12 months up to `month`. */
  rationScorecard: { args: RationScorecardArgs; result: RationScorecard };
  /** Reports > Complaints and the supplier scorecard's figure (admin_complaints_report; core report_complaints_core with p_exclude / p_only). */
  complaints: { args: ComplaintsArgs; result: ComplaintsReport };
  /** Stores > Where people want us (admin_expansion_map; core report_expansion_map_core with p_exclude / p_only): today's orders follow the lists, the cells and waitlist spots belong to no order. */
  expansionMap: { args: ExpansionArgs; result: ExpansionMap };
}

export type StatsReport = keyof StatsReports;

/** Where the dashboard and the reports take their numbers from while the extension's filter is on. */
export interface StatsSource {
  /** Names the filter's current setting: it is part of every report's query key, so a change loads them again. */
  key: string;
  load: <R extends StatsReport>(report: R, args: StatsReports[R]["args"]) => Promise<StatsReports[R]["result"]>;
}

/** Everything is optional: an extension fills only the places it uses. */
export interface ConsoleExtension {
  /** A short name, shown beside the Console's name in the menu while the extension is in use. */
  name?: string;
  /**
   * Whether this person may use the extension at all (a promise is waited for). A yes or no holds
   * for the sign-in. Throw when it cannot tell (e.g. its service is not answering): nothing shows
   * meanwhile, and it is asked again a little later. Without canUse nobody sees anything of it.
   */
  canUse?: (profile: Profile) => boolean | Promise<boolean>;
  /** Groups of links in the admin menu (admin view only). */
  nav?: readonly ExtensionNavGroup[];
  /**
   * The whole menu of an accountant (the company's CA, role accountant): they see only these
   * pages, which must be under /x/books, and land on the first. Without it (or without the
   * extension) an accountant sees only a note that the Books are elsewhere.
   */
  accountantNav?: readonly ExtensionNavGroup[];
  /** On the dashboard (the home page), above the tiles: a short note for the person (e.g. a reminder). */
  HomeBanner?: ComponentType;
  /** Pages by key, shown at /x/<key>. */
  pages?: Readonly<Record<string, ExtensionPage>>;
  /** On an order's page, under its actions. */
  OrderPanel?: ComponentType<OrderPanelProps>;
  /** On Settings, after the Console's own cards. */
  SettingsCards?: ComponentType;
  /** On People: above the list, and at the end of each person's row. */
  PeopleTools?: ComponentType<PeopleToolsProps>;
  /** Beside the title of the dashboard and of each report in StatsReports. */
  StatsFilter?: ComponentType<{ report: StatsReport }>;
  /** A React hook: the source of the reports' numbers while the filter is on, or null for the Console's own. */
  useStatsSource?: () => StatsSource | null;
}
