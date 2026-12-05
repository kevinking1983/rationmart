// The speed targets and measuring the screens (speed build, 0152; next-level review points 18, 19, 22, 23's
// signal and 25). Console 1 = Console 2: Settings > Speed targets and Reports > Speed are the same in both.
//
// What the apps send is only a timing: which screen, how many milliseconds, the app version and the
// network type when the phone or browser says it (no user id is stored on a timing, nothing personal).
// Plain measurements: no AI here.
import type { Client } from "./client";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client): Rpc => (fn, args) => (client as unknown as { rpc: Rpc }).rpc(fn, args);
const ok = async <T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

// ---------------------------------------------------------------------------------------------
// The seven targets (the owner's, 3 Dec 2026; the goals live in Settings, these are their names)
// ---------------------------------------------------------------------------------------------
export type SpeedTargetKey = "server" | "home" | "reopen" | "search" | "add_to_cart" | "checkout_to_payment" | "web_first_page";

export const SPEED_TARGETS: readonly { key: SpeedTargetKey; label: string; how: string }[] = [
  // console build (P5, 0165): only the answers customers wait for (no background jobs, AI or Console functions).
  { key: "server", label: "Server answer", how: "Slowest 5% of the answers customers wait for (placing an order, paying, delivery time, login), with 400 people at once (the edge functions' own timing)" },
  { key: "home", label: "App Home ready", how: "From opening the app to Home showing the store (mid-range Android on 4G)" },
  { key: "reopen", label: "App opened a second time", how: "From opening the app again to Home showing what it showed last time" },
  { key: "search", label: "Search results", how: "From the moment typing stops to the results on screen (app and website)" },
  { key: "add_to_cart", label: "Add to cart", how: "From the tap to the cart changing on screen (app and website)" },
  { key: "checkout_to_payment", label: "Checkout to payment", how: "From pressing Pay to the payment page (app and website)" },
  { key: "web_first_page", label: "Website's first page", how: "The first page's largest picture or text drawn (Google's \"good\" line on 4G)" },
];

export const speedTargetLabel = (key: string): string => SPEED_TARGETS.find((t) => t.key === key)?.label ?? key.replace(/_/g, " ");

/** The screens the apps time; web_first_page is measured as the screen "first_page". */
export type TimedScreen = "home" | "reopen" | "search" | "add_to_cart" | "checkout_to_payment" | "first_page";

export interface SpeedSettings {
  targets: { key: SpeedTargetKey; goal_ms: number; updated_at: string; updated_by_name: string | null }[];
  /** The morning page or the scorecard slower than this: "Report totals: time to build". */
  report_build_ms: number;
  purge_alert_minutes: number;
  // signals build (0181, point 214): the two trigger lines and the fewest samples before either counts.
  repeat_search_pct: number;
  place_order_share_pct: number;
  signal_min_samples: number;
}

export interface SpeedTargetRow {
  key: SpeedTargetKey;
  goal_ms: number;
  /** This week's slowest 5% (95th percentile); null with no timings yet. */
  p95_ms: number | null;
  samples: number;
  status: "green" | "red" | null;
  app_p95_ms: number | null;
  web_p95_ms: number | null;
  trend: { week: string; p95_ms: number | null; samples: number }[];
}

export interface PurgeState {
  alert: boolean;
  waiting: number;
  late: number;
  oldest_at: string | null;
  minutes: number;
  /** null: no Cloudflare API token has been seen yet (the 5-minute expiry is the only refresh). */
  token_seen_at: string | null;
  last_run_at: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  done_week: number;
}

export interface SpeedReport {
  week: string;
  targets: SpeedTargetRow[];
  reports: { page: "morning" | "scorecard"; p95_ms: number | null; samples: number; red: boolean }[];
  report_build_ms: number;
  slow_queries: {
    week: string | null;
    available: boolean | null;
    note: string | null;
    taken_at: string | null;
    installed: boolean;
    rows: { rank: number; query: string; calls: number; mean_ms: number; total_ms: number; rows: number | null }[];
  };
  purge: PurgeState;
}

// ---------------------------------------------------------------------------------------------
// signals build (0181, point 214): the three "must watch" signals, each with its trigger line.
// Crossing one raises an admin alert ("time to build this upgrade"); nothing is built by itself.
// ---------------------------------------------------------------------------------------------
export type SpeedSignalKey = "report_totals" | "repeat_searches" | "place_order_share";

export interface SpeedSignals {
  week: string;
  /** Point 27: the same words searched at the same store within a minute of each other. */
  repeat_searches: { searches: number; repeats: number; pct: number | null; line_pct: number; min_samples: number; enough: boolean; crossed: boolean };
  /** Point 26 B: place-order's middle answer as a share of checkout to payment's middle time. */
  place_order_share: {
    place_order_ms: number | null;
    place_order_samples: number;
    checkout_ms: number | null;
    checkout_samples: number;
    pct: number | null;
    line_pct: number;
    min_samples: number;
    enough: boolean;
    crossed: boolean;
  };
  /** Point 23: the morning page and the scorecard against the report limit. */
  report_totals: { pages: { page: "morning" | "scorecard"; p95_ms: number | null; samples: number; red: boolean }[]; line_ms: number; enough: boolean; crossed: boolean };
  alerts: { id: string; signal: SpeedSignalKey; opened_at: string; updated_at: string; seen_at: string | null }[];
}

export const SPEED_SIGNALS: readonly { key: SpeedSignalKey; point: string; title: string; upgrade: string }[] = [
  { key: "report_totals", point: "Point 23", title: "Report pages", upgrade: "Keep the report totals ready ahead (built nightly, not on opening)" },
  { key: "repeat_searches", point: "Point 27", title: "Repeated searches", upgrade: "Merge identical searches made at the same moment into one" },
  { key: "place_order_share", point: "Point 26 B", title: "Place-order's share of checkout", upgrade: "Fewer trips inside place-order" },
];

export const speedSignalTitle = (key: string): string => SPEED_SIGNALS.find((s) => s.key === key)?.title ?? key.replace(/_/g, " ");

/** green at or under the goal, red over it; null without timings. */
export const speedStatus = (goal: number, p95: number | null | undefined): "green" | "red" | null =>
  p95 === null || p95 === undefined ? null : p95 <= goal ? "green" : "red";

/** "85 ms", "1.2 s", "12 s". */
export const formatMs = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "–";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  return `${s < 10 ? s.toFixed(1).replace(/\.0$/, "") : Math.round(s)} s`;
};

/** A goal typed in the Console: milliseconds, or seconds with "s" ("1.5 s"); null when it is not one. */
export const parseGoalMs = (text: string): number | null => {
  const t = text.trim().toLowerCase().replace(/,/g, "");
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|seconds?)?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] && m[2] !== "ms" ? 1000 : 1);
  return Number.isFinite(n) && n >= 10 && n <= 60000 ? Math.round(n) : null;
};

export const describeSpeedError = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
  if (/FORBIDDEN/.test(msg)) return "Only admins can change this.";
  if (/BAD_VALUE/.test(msg))
    return "Use a number between 10 ms and 60 s (60,000 ms); the purge alert between 1 and 60 minutes; the report limit between 200 ms and 60 s; a signal's line between 1% and 100%; the fewest samples between 1 and 100,000.";
  return msg || "Could not save. Try again.";
};

export const createSpeedApi = (client: Client) => {
  const call = rpc(client);
  return {
    settings: () => ok<SpeedSettings>(call("admin_speed_settings")),
    setTarget: (key: SpeedTargetKey, goalMs: number) => ok<SpeedSettings>(call("admin_speed_set_target", { p_key: key, p_goal_ms: goalMs })),
    set: (v: { reportBuildMs?: number | null; purgeAlertMinutes?: number | null }) =>
      ok<SpeedSettings>(call("admin_speed_set", { p_report_build_ms: v.reportBuildMs ?? null, p_purge_alert_minutes: v.purgeAlertMinutes ?? null })),
    report: (weeks = 8) => ok<SpeedReport>(call("admin_speed_report", { p_weeks: weeks })),
    // signals build (0181).
    setSignals: (v: { repeatSearchPct?: number | null; placeOrderSharePct?: number | null; signalMinSamples?: number | null }) =>
      ok<SpeedSettings>(
        call("admin_speed_set_signals", {
          p_repeat_search_pct: v.repeatSearchPct ?? null,
          p_place_order_share_pct: v.placeOrderSharePct ?? null,
          p_signal_min_samples: v.signalMinSamples ?? null,
        }),
      ),
    signals: () => ok<SpeedSignals>(call("admin_speed_signals")),
    takeSlowQueries: () => ok<unknown>(call("admin_speed_take_slow_queries")),
    purgeAlert: () => ok<PurgeState>(call("catalog_purge_alert")),
    /** A Console report page's time to show its figures (the morning page, the scorecard). Never throws. */
    logConsole: async (page: "morning" | "scorecard", ms: number) => {
      try {
        await call("speed_log_console", { p_page: page, p_ms: Math.max(0, Math.round(ms)) });
      } catch {
        // A timing is never worth an error on screen.
      }
    },
  };
};

/**
 * Times a Console report's loading: wraps the function that fetches its figures and records how long it
 * took (only the first load of the page and each change of its filters; a background refresh is not
 * a person waiting).
 */
export const timedConsoleLoad = <T>(log: (ms: number) => void | Promise<void>, load: () => Promise<T>, now: () => number = () => Date.now()) => async (): Promise<T> => {
  const t0 = now();
  const out = await load();
  void log(now() - t0);
  return out;
};

// ---------------------------------------------------------------------------------------------
// The screen timer (the customer app and the website)
// ---------------------------------------------------------------------------------------------
export interface TimingSink {
  track: (e: { event: "screen_timing"; payload: { screen: TimedScreen; ms: number; v?: string | null; net?: string | null } }) => void;
}

/** How many timings of one screen one visit sends at most (add to cart is tapped often). */
export const TIMINGS_PER_SCREEN = 5;

/** The network types the database keeps (anything else is left out). */
const NETWORKS = new Set(["slow-2g", "2g", "3g", "4g", "5g", "wifi", "cellular", "ethernet", "none", "other"]);
export const networkType = (raw: string | null | undefined): string | null => {
  const t = (raw ?? "").toLowerCase();
  return NETWORKS.has(t) ? t : null;
};

/**
 * One per app or browser visit. start(screen) then done(screen) records the time between (a later
 * start replaces an earlier one that never finished); record(screen, ms) records a time measured
 * elsewhere. Nothing but the screen, the milliseconds, the version and the network type is sent; a
 * timing over two minutes is dropped (the app was in the background, not slow).
 */
export const createScreenTimer = (sink: TimingSink, opts: { version?: string | null; network?: () => string | null | undefined; now?: () => number } = {}) => {
  const now = opts.now ?? (() => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now()));
  const started = new Map<TimedScreen, number>();
  const sent = new Map<TimedScreen, number>();
  const record = (screen: TimedScreen, ms: number): boolean => {
    if (!Number.isFinite(ms) || ms < 0 || ms > 120_000) return false;
    const n = sent.get(screen) ?? 0;
    if (n >= TIMINGS_PER_SCREEN) return false;
    sent.set(screen, n + 1);
    const net = networkType(opts.network?.());
    sink.track({ event: "screen_timing", payload: { screen, ms: Math.round(ms), ...(opts.version ? { v: opts.version } : {}), ...(net ? { net } : {}) } });
    return true;
  };
  return {
    record,
    start: (screen: TimedScreen, at?: number) => {
      started.set(screen, at ?? now());
    },
    /** Records the time since start(screen); false when it was not started (or already done). */
    done: (screen: TimedScreen): boolean => {
      const t0 = started.get(screen);
      if (t0 === undefined) return false;
      started.delete(screen);
      return record(screen, now() - t0);
    },
    cancel: (screen: TimedScreen) => {
      started.delete(screen);
    },
    isStarted: (screen: TimedScreen) => started.has(screen),
    now,
  };
};
export type ScreenTimer = ReturnType<typeof createScreenTimer>;
