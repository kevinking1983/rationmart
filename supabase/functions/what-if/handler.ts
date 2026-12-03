// The What-if request without the server around it (tested in handler.test.ts): checks the body,
// turns the database's inputs into the model's, runs it, and records the run.
import { HttpError } from "../_shared/http.ts";
import { type Assumptions, type ModelInput, MODEL_VERSION, readChange, type Real, simulate, type StoreIn } from "./model.ts";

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
  };
  stores: { id: string; name: string; kind: "dark_store" | "godown"; fees: Record<string, number | null> }[];
}

export interface RunRecord {
  p_label: string;
  p_change: unknown;
  p_inputs: unknown;
  p_results: unknown;
  p_weeks: number;
  p_on_assumptions: boolean;
  p_version: string;
}

export interface Deps {
  inputs: () => Promise<unknown>;
  record: (run: RunRecord) => Promise<unknown>;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v ?? 0) || 0);

export const toModelInput = (db: DbInputs, change: ModelInput["change"], weeks: number): ModelInput => {
  const a = Object.fromEntries(db.assumptions.map((x) => [x.key, x.value])) as unknown as Assumptions;
  const stores: StoreIn[] = db.stores.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    fees: {
      min_order: n(s.fees.min_order),
      small_cart_fee: n(s.fees.small_cart_fee),
      small_cart_below: n(s.fees.small_cart_below),
      delivery_fee: n(s.fees.delivery_fee),
      free_delivery_from: n(s.fees.free_delivery_from),
    },
  }));
  const real: Real = {
    rider_pay: { per_drop: n(db.real.rider_pay?.per_drop), per_km: n(db.real.rider_pay?.per_km) },
    bag_fee: n(db.real.bag_fee),
    bag_cost: n(db.real.bag_cost),
    margin_pct: db.real.margin_pct === null || db.real.margin_pct === undefined ? null : n(db.real.margin_pct),
    costed_lines: n(db.real.costed_lines),
  };
  return { assumptions: a, real, stores, change, weeks };
};

export const handleWhatIf = async (body: unknown, deps: Deps) => {
  const b = (body ?? {}) as Record<string, unknown>;
  const change = readChange(b.change);
  const weeks = typeof b.weeks === "number" && Number.isInteger(b.weeks) && b.weeks >= 10 && b.weeks <= 1000 ? b.weeks : null;
  const label = typeof b.label === "string" ? b.label.trim().slice(0, 200) : "";
  if (!change || weeks === null || !label) throw new HttpError(400, "BAD_REQUEST");
  const db = (await deps.inputs()) as DbInputs;
  if (!db?.open) throw new HttpError(403, "AI_OFF", "What-if is switched off in AI features.");
  const input = toModelInput(db, change, weeks);
  if (change.type !== "new_store" && !input.stores.some((s) => (change.type === "fees" ? s.kind === (change.section === "ten_min" ? "dark_store" : "godown") : true))) {
    throw new HttpError(400, "NO_STORES", "There is no store this change applies to.");
  }
  const results = simulate(input);
  return deps.record({
    p_label: label,
    p_change: change,
    // What the model read: the assumptions and the real numbers (totals and prices, no personal data).
    p_inputs: { assumptions: Object.fromEntries(db.assumptions.map((x) => [x.key, { value: x.value, source: x.source }])), real: input.real, stores: input.stores },
    p_results: results,
    p_weeks: results.weeks,
    // Every run rests on the assumptions until real orders replace them (the owner sets them from real figures after launch).
    p_on_assumptions: true,
    p_version: MODEL_VERSION,
  });
};
