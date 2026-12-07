// The What-if request without the server around it (tested in model.test.ts): checks the body,
// turns the database's inputs into the model's, runs it, and records the try.
import { HttpError } from "../_shared/http.ts";
import {
  type Assumptions,
  b2bApplies,
  type ModelInput,
  MODEL_VERSION,
  morningStoresOf,
  type MorningValues,
  readChange,
  type Real,
  scopeOf,
  SERVICE,
  type ShopIn,
  shopsOf,
  simulate,
  type StoreIn,
  type Sure,
} from "./model.ts";
// aiwait build (To-discuss #317 and #318): the try in pieces of 100 weeks.
import { combinePieces, type PiecesLog, runPiece } from "./pieces.ts";

/** admin_whatif_inputs, as the function reads it. */
export interface DbInputs {
  open: boolean;
  /** sure: how sure (whatif build, 0177), null or absent: taken as exact. */
  assumptions: { key: string; value: unknown; source: string; sure?: Sure | null }[];
  real: {
    rider_pay: { per_drop: number; per_km: number } | null;
    bag_fee: number | null;
    bag_cost: number | null;
    margin_pct: number | null;
    costed_lines: number;
    /** b2bbill build (0155). */
    b2b?: { types?: Record<string, number> | null } | null;
    /** whatif build (0177): Pricing and margins' morning values, the items' margin from costs, the setting for unknown costs. */
    morning?: (Partial<Record<keyof MorningValues, number | null>> & { cost_rate?: number | null; unknown_cost_margin_pct?: number | null }) | null;
  };
  /** whatif build (0177): each store's carry-bag price and a dark store's morning values. */
  stores: {
    id: string;
    name: string;
    kind: "dark_store" | "godown";
    fees: Record<string, number | null>;
    bag_fee?: number | null;
    morning?: (Partial<Record<keyof MorningValues, number | null>> & { on?: boolean }) | null;
  }[];
  /** The B2B shops (b2bbill build, 0155). */
  b2b_shops?: { id: string; name: string; self_delivery: boolean; fees: Record<string, number | null> }[];
}

/** What the service records with ai_record_recommendation (as every AI service). */
export interface RunRecord {
  p_feature: "what_if";
  p_subject_type: "what_if_change";
  p_subject_id: string;
  /** The change, its name, the weeks and what the model read (totals, prices, assumptions; no personal data). */
  p_input_summary: { label: string; change: unknown; weeks: number; on_assumptions: boolean; inputs: unknown; pieces?: PiecesLog };
  p_output: unknown;
  p_model: string;
  p_service_version: string;
  p_latency_ms: number;
  p_provider: "local";
}

export interface Deps {
  /**
   * console build (R29): ai_begin('what_if'), as every AI feature: the mode, 12 tries a minute and the
   * daily allowance per person. It throws (AI_OFF, AI_TOO_FAST, AI_LIMIT_REACHED...) before anything runs.
   */
  begin: () => Promise<unknown>;
  inputs: () => Promise<unknown>;
  /** Records the try; answers the recommendation's id. */
  record: (run: RunRecord) => Promise<string>;
  /** aiwait build: the key the pieces are signed with (only this function has it); "" when the server has none. */
  secret?: () => Promise<string>;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v ?? 0) || 0);

export const toModelInput = (db: DbInputs, change: ModelInput["change"], weeks: number): ModelInput => {
  const a = Object.fromEntries(db.assumptions.map((x) => [x.key, x.value])) as unknown as Assumptions;
  const fees = (f: Record<string, number | null>) => ({
    min_order: n(f.min_order),
    small_cart_fee: n(f.small_cart_fee),
    small_cart_below: n(f.small_cart_below),
    delivery_fee: n(f.delivery_fee),
    free_delivery_from: n(f.free_delivery_from),
    // whatif build (0177): the 2-day van minimum (absent for the others).
    ...(f.van_min_order !== undefined && f.van_min_order !== null ? { van_min_order: n(f.van_min_order) } : {}),
  });
  // whatif build (0177): Pricing and margins' morning values (an override left empty: worked out from costs).
  const morning = (m: Partial<Record<keyof MorningValues, number | null>> | null | undefined): MorningValues => ({
    stop_cost: n(m?.stop_cost),
    margin_pct: n(m?.margin_pct),
    free_from_deliveries: m?.free_from_deliveries === null || m?.free_from_deliveries === undefined ? 30 : n(m.free_from_deliveries),
    break_even_override: n(m?.break_even_override),
  });
  const stores: StoreIn[] = db.stores.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    fees: fees(s.fees),
    ...(s.bag_fee !== undefined && s.bag_fee !== null ? { bag_fee: n(s.bag_fee) } : {}),
    ...(s.morning ? { morning: { ...morning(s.morning), on: s.morning.on === true } } : {}),
  }));
  // b2bbill build (0155): the B2B shops and the saved businesses' types.
  const shops: ShopIn[] = (db.b2b_shops ?? []).map((s) => ({ id: s.id, name: s.name, self_delivery: s.self_delivery === true, fees: fees(s.fees) }));
  const real: Real = {
    rider_pay: { per_drop: n(db.real.rider_pay?.per_drop), per_km: n(db.real.rider_pay?.per_km) },
    bag_fee: n(db.real.bag_fee),
    bag_cost: n(db.real.bag_cost),
    margin_pct: db.real.margin_pct === null || db.real.margin_pct === undefined ? null : n(db.real.margin_pct),
    costed_lines: n(db.real.costed_lines),
    b2b_types: Object.fromEntries(Object.entries(db.real.b2b?.types ?? {}).map(([k, v]) => [k, n(v)])),
    ...(db.real.morning
      ? {
        morning: {
          values: morning(db.real.morning),
          cost_rate: db.real.morning.cost_rate === null || db.real.morning.cost_rate === undefined ? null : n(db.real.morning.cost_rate),
          unknown_cost_margin_pct: db.real.morning.unknown_cost_margin_pct === null || db.real.morning.unknown_cost_margin_pct === undefined ? 20 : n(db.real.morning.unknown_cost_margin_pct),
        },
      }
      : {}),
  };
  // whatif build (0177, point 131): the assumptions' "how sure", where set.
  const sure = Object.fromEntries(
    db.assumptions.filter((x) => x.sure && typeof x.sure === "object").map((x) => [x.key, { from: n(x.sure!.from), to: n(x.sure!.to) }]),
  );
  return { assumptions: a, real, stores, shops, change, weeks, ...(Object.keys(sure).length ? { sure } : {}) };
};

/** The request checked, the limits, the inputs read and the change's stores found (every kind of request). */
const prepare = async (body: unknown, deps: Deps) => {
  const b = (body ?? {}) as Record<string, unknown>;
  const change = readChange(b.change);
  const weeks = typeof b.weeks === "number" && Number.isInteger(b.weeks) && b.weeks >= 10 && b.weeks <= 1000 ? b.weeks : null;
  const label = typeof b.label === "string" ? b.label.trim().slice(0, 200) : "";
  if (!change || weeks === null || !label) throw new HttpError(400, "BAD_REQUEST");
  // aiwait build: { piece: k } works out one piece and answers it signed; { pieces: [...] } puts them together and
  // records the try once (so the limits per person count one try). Neither: the whole try in one request, as before.
  const piece = b.piece === undefined ? null : typeof b.piece === "number" && Number.isInteger(b.piece) && b.piece >= 0 && b.piece < 1000 ? b.piece : undefined;
  if (piece === undefined || (b.pieces !== undefined && !Array.isArray(b.pieces)) || (piece !== null && b.pieces !== undefined)) throw new HttpError(400, "BAD_REQUEST");
  // Each piece is checked like a try (the mode, 12 a minute, the daily allowance); only the finished try is recorded.
  await deps.begin();
  const db = (await deps.inputs()) as DbInputs;
  if (!db?.open) throw new HttpError(403, "AI_OFF", "What-if is switched off in AI features.");
  const input = toModelInput(db, change, weeks);
  if (change.type === "b2b") {
    // b2bbill build (0155): a shop to try it on (a minimum or fee change: one we deliver for), and the B2B assumptions.
    if (!b2bApplies(change, shopsOf(input)) || !input.assumptions.b2b_orders_per_week) {
      throw new HttpError(400, "NO_STORES", "There is no B2B shop this change applies to.");
    }
  } else if (change.type === "morning") {
    // whatif build (0177): a dark store that takes morning bookings, and the morning assumptions.
    if (!morningStoresOf(input).length || input.assumptions.morning_households === undefined) {
      throw new HttpError(400, "NO_STORES", "There is no store taking morning bookings this change applies to.");
    }
  } else if (change.type === "bags") {
    if (!scopeOf(input).length) throw new HttpError(400, "NO_STORES", "There is no store this change applies to.");
  } else if (change.type !== "new_store" && !input.stores.some((s) => (change.type === "fees" ? s.kind === (change.section === "ten_min" ? "dark_store" : "godown") : true))) {
    throw new HttpError(400, "NO_STORES", "There is no store this change applies to.");
  }
  return { b, change, label, db, input, piece };
};

/** aiwait build: { piece: k }: one piece of the try, signed (pieces.ts); nothing is recorded. */
export const handleWhatIfPiece = async (body: unknown, deps: Deps) => {
  const { input, piece } = await prepare(body, deps);
  if (piece === null) throw new HttpError(400, "BAD_REQUEST");
  return await runPiece(input, piece, deps.secret ? await deps.secret() : "");
};

/** The request as the function gets it: a piece, or the try (whole, or its pieces put together). */
export const handleWhatIfRequest = (body: unknown, deps: Deps) =>
  body && typeof body === "object" && (body as Record<string, unknown>).piece !== undefined ? handleWhatIfPiece(body, deps) : handleWhatIf(body, deps);

/** The try: worked out whole, or put together from its pieces ({ pieces: [...] }), and recorded once. */
export const handleWhatIf = async (body: unknown, deps: Deps) => {
  const { b, change, label, db, input, piece } = await prepare(body, deps);
  if (piece !== null) throw new HttpError(400, "BAD_REQUEST");
  const started = Date.now();
  const together = Array.isArray(b.pieces) ? await combinePieces(input, b.pieces, deps.secret ? await deps.secret() : "") : null;
  const results = together ? together.results : simulate(input);
  const summary = {
    label,
    change,
    weeks: results.weeks,
    // Every try rests on the assumptions until real orders replace them (the owner sets them from real figures after launch).
    on_assumptions: true,
    inputs: {
      // whatif build (0177): with how sure, where set (the try keeps what it was drawn within).
      assumptions: Object.fromEntries(db.assumptions.map((x) => [x.key, { value: x.value, source: x.source, ...(x.sure ? { sure: x.sure } : {}) }])),
      real: input.real,
      stores: input.stores,
      ...(change.type === "b2b" ? { shops: input.shops } : {}),
    },
    // aiwait build: the pieces it ran in, each with its own random start.
    ...(together ? { pieces: together.log } : {}),
  };
  const id = await deps.record({
    p_feature: "what_if",
    p_subject_type: "what_if_change",
    p_subject_id: change.type,
    p_input_summary: summary,
    p_output: results,
    p_model: SERVICE,
    p_service_version: MODEL_VERSION,
    p_latency_ms: Date.now() - started,
    p_provider: "local",
  });
  // The try as admin_whatif_run answers it (not saved yet, not used).
  return {
    id,
    recommendation_id: id,
    label,
    change,
    results,
    inputs: summary.inputs,
    weeks: results.weeks,
    on_assumptions: true,
    service: SERVICE,
    version: MODEL_VERSION,
    saved: false,
    saved_at: null,
    used_at: null,
    used_by_name: null,
    created_at: new Date().toISOString(),
    created_by_name: null,
  };
};
