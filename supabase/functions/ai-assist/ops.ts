/**
 * The packer's and the rider's assistants (features packer_assistant and rider_assistant, migration
 * 0058), under the company rule (CLAUDE.md): AI recommends and serves; people decide.
 *
 *   { feature: "packer_assistant", action: "command", text, lang?, order_id? }   what the packer said
 *   { feature: "packer_assistant", action: "substitutes", order_item_id }         an item is out
 *   { feature: "packer_assistant", action: "stock_check", order_item_id, counted } a count differs
 *   { feature: "rider_assistant", action: "command", text, lang?, order_id? }     what the rider said
 *
 * Commands: fixed rules first (ops_rules.ts); the AI only when they are not sure, and it only says
 * which command was meant (PACKER_SCHEMA, RIDER_SCHEMA). Only the words said reach it (phone
 * numbers removed), never an address, a name or the order. The app shows a card; the person
 * confirms; the normal function runs as them (staff_advance_order, report_pick_failure,
 * rider_advance_order, rider_complete_delivery...), and the decision is recorded with ai_decide.
 *
 * Substitutes and stock checks are suggestions a person decides on, recorded (kept) even though
 * fixed rules make them: the options come from substitution_options (linked items, then similar
 * items in stock; each only with the customer's yes on the call, 0176), and a
 * stock check compares the packer's count with what RATION expects on the shelf. Accept runs
 * staff_packing_out_of_stock or create_store_ticket as the packer; stock never changes from here.
 */
import { HttpError } from "../_shared/http.ts";
import { languageOf } from "./order.ts";
import { ask, NoProviderAnswered, type Provider, route } from "./providers.ts";
import { cleanPackerRead, cleanRiderRead, EMPTY_PACKER_SLOTS, EMPTY_RIDER_SLOTS, packerRule, riderRule } from "./ops_rules.ts";
import { PACKER_SCHEMA, PACKER_SYSTEM, RIDER_SCHEMA, RIDER_SYSTEM } from "./prompts.ts";
import type { Outcome, ShopCtx } from "./shopping.ts";
import { type Json, redact } from "./util.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v : null);

/** The small local model is weak at Indian languages: skipped for them when a stronger provider is on the route. */
const languageSkip = (providers: Provider[], lang: string) => {
  const stronger = providers.some((p) => p.name !== "local");
  return (p: Provider) => (lang !== "en" && p.name === "local" && stronger ? "weaker at Indian languages" : null);
};

/** What was said, as the AI may see it: at most 300 characters, phone numbers and e-mail addresses removed. */
export const commandText = (v: unknown): string => redact(String(v ?? "").slice(0, 300)).replace(/\s+/g, " ").trim();

type Reader<T> = { rule: (said: string) => T | null; clean: (raw: unknown) => T; system: string; prompt: string; schema: Json; unknown: T };

const readCommand = async <T>({ providers, skipped, body }: ShopCtx, subjectType: string, r: Reader<T>): Promise<Outcome> => {
  const text = commandText(body.text);
  const lang = languageOf(body.lang);
  if (!text) throw new HttpError(400, "BAD_REQUEST");
  const subject = { subjectType, subjectId: idOf(body.order_id) };
  const rules = r.rule(text);
  // The fixed rules are sure: no AI, nothing recorded (the app records nothing either).
  if (rules) return { ...subject, inputSummary: {}, output: { ...rules, by: "rules" }, provider: null, attempts: [] };
  try {
    const res = await route(providers, skipped, (p) => ask<unknown>(p, { system: r.system, text: `<said>\n${text}\n</said>` }, r.schema, 600), {
      skip: languageSkip(providers, lang),
    });
    return {
      ...subject, inputSummary: { characters: text.length, language: lang }, output: { ...r.clean(res.value), by: "ai" }, provider: res.provider, attempts: res.attempts,
      // console build (R28): the request as the model saw it, for the owner's training-data switch.
      modelInput: { prompt: r.prompt, params: [], user: `<said>\n${text}\n</said>`, answer: res.value },
    };
  } catch (e) {
    if (!(e instanceof NoProviderAnswered)) throw e;
    // No AI: the person uses the buttons (or says one of the fixed phrases).
    return { ...subject, inputSummary: {}, output: { ...r.unknown, by: "rules", ai_unavailable: true }, provider: null, attempts: e.attempts };
  }
};

export const PACKER_READER: Reader<ReturnType<typeof cleanPackerRead>> = {
  rule: packerRule, clean: cleanPackerRead, system: PACKER_SYSTEM, schema: PACKER_SCHEMA, prompt: "PACKER_SYSTEM", unknown: { intent: "unknown", slots: { ...EMPTY_PACKER_SLOTS }, unclear: [] },
};
export const RIDER_READER: Reader<ReturnType<typeof cleanRiderRead>> = {
  rule: riderRule, clean: cleanRiderRead, system: RIDER_SYSTEM, schema: RIDER_SCHEMA, prompt: "RIDER_SYSTEM", unknown: { intent: "unknown", slots: { ...EMPTY_RIDER_SLOTS }, unclear: [] },
};

// ---------------------------------------------------------------------------------------------
// The packer
// ---------------------------------------------------------------------------------------------

type SubOption = { product_id: string; item_code: string | null; name: string; unit_label: string; unit_price: number; available: number; kind: string; allowed: boolean; why: string | null };
type PickLine = {
  order_item_id: string; order_number: string; order_status: string; store_id: string; store_kind: string; store_code: string; product_id: string; name: string;
  unit_label: string; quantity: number; item_code: string | null; bin: string | null; in_stock: number; reserved: number; packed_elsewhere: number; expected_on_shelf: number;
};

/**
 * Substitutes for an item that is out: linked pack sizes and brands first, then similar items in stock.
 * checkout build (0176, point 135): every one needs the customer's yes on the call; the packer records
 * what they said (staff_packing_out_of_stock), never a swap without a call.
 */
const substitutes = async ({ call, body }: ShopCtx): Promise<Outcome> => {
  const itemId = idOf(body.order_item_id);
  if (!itemId) throw new HttpError(400, "BAD_REQUEST");
  const options = await call<SubOption[]>("substitution_options", { p_order_item_id: itemId });
  const suggestions = options.slice(0, 6).map((o) => ({
    product_id: o.product_id, item_code: o.item_code, name: o.name, unit_label: o.unit_label, unit_price: o.unit_price, available: o.available, kind: o.kind,
    needs_call: true,
    why: o.why ?? (o.kind === "pack_size" ? "Another pack size: only if the customer agrees on the call" : "Only if the customer agrees on the call"),
  }));
  return {
    subjectType: "substitution",
    subjectId: itemId,
    inputSummary: { options: options.length, linked: options.filter((o) => o.kind !== "similar").length },
    output: { order_item_id: itemId, suggestions },
    provider: null,
    attempts: [],
    keep: suggestions.length > 0,
  };
};

/** A stock check: the packer's count against what RATION expects on the shelf; a store ticket is suggested when they differ. */
export const stockCheckSuggestion = (line: PickLine, counted: number) => {
  const change = counted - line.expected_on_shelf;
  const rack = line.bin ? ` (rack ${line.bin})` : "";
  return {
    order_item_id: line.order_item_id,
    store_id: line.store_id,
    product_id: line.product_id,
    name: line.name,
    unit_label: line.unit_label,
    bin: line.bin,
    counted,
    expected: line.expected_on_shelf,
    in_stock: line.in_stock,
    packed_elsewhere: line.packed_elsewhere,
    change,
    // The 0052 path: a store ticket "Stock shown is wrong"; the agent files the stock left, an admin approves.
    ticket: {
      category: "stock_wrong",
      body:
        `Stock check while packing order ${line.order_number}: ${line.name} ${line.unit_label}${rack}. Counted ${counted} on the shelf; ` +
        `RATION expects ${line.expected_on_shelf} there (${line.in_stock} in stock, ${line.packed_elsewhere} packed for other orders). ` +
        "Please count it and record the stock left.",
    },
  };
};

const stockCheck = async ({ call, body }: ShopCtx): Promise<Outcome> => {
  const itemId = idOf(body.order_item_id);
  const counted = typeof body.counted === "number" && Number.isInteger(body.counted) && body.counted >= 0 && body.counted <= 99_999 ? body.counted : null;
  if (!itemId || counted === null) throw new HttpError(400, "BAD_REQUEST");
  const line = await call<PickLine>("ai_ops_pick_line", { p_order_item_id: itemId });
  const subject = { subjectType: "stock_check", subjectId: itemId, inputSummary: { counted, expected: line.expected_on_shelf }, provider: null, attempts: [] };
  if (counted === line.expected_on_shelf) return { ...subject, output: { matches: true, expected: line.expected_on_shelf } };
  // Store tickets are for RATION's own dark stores and godowns.
  if (!["dark_store", "godown"].includes(line.store_kind)) return { ...subject, output: { matches: false, expected: line.expected_on_shelf, suggestion: null } };
  return { ...subject, output: { matches: false, expected: line.expected_on_shelf, suggestion: stockCheckSuggestion(line, counted) }, keep: true };
};

export const packerAssistant = async (ctx: ShopCtx): Promise<Outcome> => {
  const action = String(ctx.body.action ?? "command");
  if (action === "command") return await readCommand(ctx, "packing", PACKER_READER);
  if (action === "substitutes") return await substitutes(ctx);
  if (action === "stock_check") return await stockCheck(ctx);
  throw new HttpError(400, "BAD_REQUEST");
};

// ---------------------------------------------------------------------------------------------
// The rider
// ---------------------------------------------------------------------------------------------

export const riderAssistant = async (ctx: ShopCtx): Promise<Outcome> => {
  const action = String(ctx.body.action ?? "command");
  if (action === "command") return await readCommand(ctx, "delivery", RIDER_READER);
  throw new HttpError(400, "BAD_REQUEST");
};
