// The What-if request without the server around it (tested in model.test.ts): checks the body,
// turns the database's inputs into the model's, runs it, and records the try.
import { HttpError } from "../_shared/http.ts";
import { type Assumptions, b2bApplies, type ModelInput, MODEL_VERSION, readChange, type Real, SERVICE, type ShopIn, shopsOf, simulate, type StoreIn } from "./model.ts";

/** admin_whatif_inputs, as the function reads it. */
export interface DbInputs {
  open: boolean;
  assumptions: { key: string; value: unknown; source: string }[];
  real: {
    rider_pay: { per_drop: number; per_km: number } | null;
    bag_fee: number | null;
    bag_cost: number | null;
    margin_pct: number | null;
    costed_lines: number;
    /** b2bbill build (0155). */
    b2b?: { types?: Record<string, number> | null } | null;
  };
  stores: { id: string; name: string; kind: "dark_store" | "godown"; fees: Record<string, number | null> }[];
  /** The B2B shops (b2bbill build, 0155). */
  b2b_shops?: { id: string; name: string; self_delivery: boolean; fees: Record<string, number | null> }[];
}

/** What the service records with ai_record_recommendation (as every AI service). */
export interface RunRecord {
  p_feature: "what_if";
  p_subject_type: "what_if_change";
  p_subject_id: string;
  /** The change, its name, the weeks and what the model read (totals, prices, assumptions; no personal data). */
  p_input_summary: { label: string; change: unknown; weeks: number; on_assumptions: boolean; inputs: unknown };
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
  });
  const stores: StoreIn[] = db.stores.map((s) => ({ id: s.id, name: s.name, kind: s.kind, fees: fees(s.fees) }));
  // b2bbill build (0155): the B2B shops and the saved businesses' types.
  const shops: ShopIn[] = (db.b2b_shops ?? []).map((s) => ({ id: s.id, name: s.name, self_delivery: s.self_delivery === true, fees: fees(s.fees) }));
  const real: Real = {
    rider_pay: { per_drop: n(db.real.rider_pay?.per_drop), per_km: n(db.real.rider_pay?.per_km) },
    bag_fee: n(db.real.bag_fee),
    bag_cost: n(db.real.bag_cost),
    margin_pct: db.real.margin_pct === null || db.real.margin_pct === undefined ? null : n(db.real.margin_pct),
    costed_lines: n(db.real.costed_lines),
    b2b_types: Object.fromEntries(Object.entries(db.real.b2b?.types ?? {}).map(([k, v]) => [k, n(v)])),
  };
  return { assumptions: a, real, stores, shops, change, weeks };
};

export const handleWhatIf = async (body: unknown, deps: Deps) => {
  const b = (body ?? {}) as Record<string, unknown>;
  const change = readChange(b.change);
  const weeks = typeof b.weeks === "number" && Number.isInteger(b.weeks) && b.weeks >= 10 && b.weeks <= 1000 ? b.weeks : null;
  const label = typeof b.label === "string" ? b.label.trim().slice(0, 200) : "";
  if (!change || weeks === null || !label) throw new HttpError(400, "BAD_REQUEST");
  await deps.begin();
  const db = (await deps.inputs()) as DbInputs;
  if (!db?.open) throw new HttpError(403, "AI_OFF", "What-if is switched off in AI features.");
  const input = toModelInput(db, change, weeks);
  if (change.type === "b2b") {
    // b2bbill build (0155): a shop to try it on (a minimum or fee change: one we deliver for), and the B2B assumptions.
    if (!b2bApplies(change, shopsOf(input)) || !input.assumptions.b2b_orders_per_week) {
      throw new HttpError(400, "NO_STORES", "There is no B2B shop this change applies to.");
    }
  } else if (change.type !== "new_store" && !input.stores.some((s) => (change.type === "fees" ? s.kind === (change.section === "ten_min" ? "dark_store" : "godown") : true))) {
    throw new HttpError(400, "NO_STORES", "There is no store this change applies to.");
  }
  const started = Date.now();
  const results = simulate(input);
  const summary = {
    label,
    change,
    weeks: results.weeks,
    // Every try rests on the assumptions until real orders replace them (the owner sets them from real figures after launch).
    on_assumptions: true,
    inputs: {
      assumptions: Object.fromEntries(db.assumptions.map((x) => [x.key, { value: x.value, source: x.source }])),
      real: input.real,
      stores: input.stores,
      ...(change.type === "b2b" ? { shops: input.shops } : {}),
    },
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
