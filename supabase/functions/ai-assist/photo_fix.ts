/**
 * "Fix with AI chat" on a handwritten list (photocall build, 0121; a mode of photo_reading, behind
 * the same switch): the customer types or says what is wrong with the read ("the last one is ajwain,
 * not agarbatti; make the atta 10 kg"); the AI returns only the lines that change; RATION's search
 * (not the AI) finds the products. A suggestion: nothing reaches the cart until the customer taps
 * "Yes, add to cart", which adds through the normal cart and records the decision (ai_decide).
 *
 * The prompt carries the list's words, the products guessed and the customer's words with phone
 * numbers, e-mail addresses and PIN codes removed; never the customer's name, phone or address.
 * The summary shown is built here from what RATION found, so it never claims a product the store
 * does not have.
 *
 *   { feature: "photo_reading", action: "fix", store_id, text, lines: [{ n, written, product, quantity }], photo_request_id? }
 */
import { HttpError } from "../_shared/http.ts";
import { findCandidates, packsFor } from "./lists.ts";
import { ask, route } from "./providers.ts";
import { PHOTO_FIX_ACTIONS, PHOTO_FIX_SCHEMA, PHOTO_FIX_SYSTEM } from "./prompts.ts";
import type { Outcome, ShopCtx } from "./shopping.ts";
import { type Json, redact } from "./util.ts";

export type FixAction = (typeof PHOTO_FIX_ACTIONS)[number];
/** A line of the list as the customer sees it now. */
export type FixLineIn = { n: number; written: string; product: string | null; quantity: number | null };
type FixRead = {
  changes: { n: number | null; action: FixAction; as_written: string; quantity: number | null; unit: string | null; search_terms: string[] }[];
  unclear: string[];
};
export type FixChange = {
  /** The line changed (null: a new line). */
  n: number | null;
  action: FixAction;
  /** The line as it was (what was guessed, else what was written); null for a new line. */
  before: string | null;
  as_written: string;
  quantity: number | null;
  unit: string | null;
  packs: number;
  search_terms: string[];
  /** Real products at the location, from RATION's search (replace and add only). */
  candidates: Json[];
};
export type PhotoFix = { changes: FixChange[]; summary: string; unclear: string[] };

/** One piece of text for the prompt: personal details out, no markup, short. */
const clean = (s: unknown, max = 120) => redact(String(s ?? "")).replace(/[<>\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

const UUID = /^[0-9a-f-]{36}$/i;

/** The lines sent by the app, kept to what the prompt needs (numbers, words, products). */
export const fixLines = (value: unknown): FixLineIn[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const out: FixLineIn[] = [];
  for (const raw of value.slice(0, 60)) {
    const l = (raw ?? {}) as Json;
    const n = Number(l.n);
    if (!Number.isInteger(n) || n < 1 || n > 200 || seen.has(n)) continue;
    seen.add(n);
    const q = Number(l.quantity);
    out.push({
      n,
      written: clean(l.written),
      product: l.product ? clean(l.product, 80) || null : null,
      quantity: l.quantity !== null && l.quantity !== undefined && Number.isFinite(q) && q > 0 ? Math.min(q, 99) : null,
    });
  }
  return out;
};

/** What the model reads: the list by number and the customer's words. */
export const fixPrompt = (lines: FixLineIn[], said: string): string =>
  `<list>\n${lines.map((l) => `${l.n}. written "${l.written}"; we guessed: ${l.product ?? "nothing"}${l.quantity ? ` x ${l.quantity}` : ""}`).join("\n")}\n</list>\n\n` +
  `<customer_says>\n${said}\n</customer_says>`;

/**
 * The model's answer made safe: known line numbers only, each line changed once, a new line only
 * as "add", search terms short, at most 30 changes.
 */
export const cleanFix = (read: FixRead, lines: FixLineIn[]): Omit<FixChange, "candidates">[] => {
  const byN = new Map(lines.map((l) => [l.n, l]));
  const touched = new Set<number>();
  const out: Omit<FixChange, "candidates">[] = [];
  for (const c of read.changes.slice(0, 30)) {
    if (!PHOTO_FIX_ACTIONS.includes(c.action)) continue;
    let line: FixLineIn | undefined;
    if (c.action !== "add") {
      line = c.n === null ? undefined : byN.get(c.n);
      if (!line || touched.has(line.n)) continue;
      touched.add(line.n);
    }
    const asWritten = clean(c.as_written) || line?.written || "";
    const terms = c.search_terms.map((t) => clean(t, 60)).filter(Boolean).slice(0, 2);
    const quantity = c.quantity !== null && Number.isFinite(c.quantity) && c.quantity > 0 ? Math.min(c.quantity, 99) : null;
    const unit = c.unit ? clean(c.unit, 12) || null : null;
    if ((c.action === "replace" || c.action === "add") && !terms.length && !asWritten) continue;
    if (c.action === "packs" && quantity === null) continue;
    const packs = c.action === "packs" ? Math.max(1, Math.min(20, Math.round(quantity ?? 1))) : packsFor({ as_written: asWritten, quantity, unit, search_terms: terms });
    out.push({
      n: line?.n ?? null, action: c.action, before: line ? line.product ?? line.written : null, as_written: asWritten,
      quantity, unit, packs, search_terms: c.action === "replace" || c.action === "add" ? (terms.length ? terms : [asWritten]) : [],
    });
  }
  return out;
};

/** The first product to show: the first available, else the first. */
const topOf = (candidates: Json[]) => (candidates.find((c) => c.available === true) ?? candidates[0]) as { name?: string; unit?: string } | undefined;

/** The changes in one line, from what RATION found: "Agar.. → Ajwain 100 g; Oil × 2; Soap: taken out". */
export const fixSummary = (changes: FixChange[]): string =>
  changes.map((c) => {
    const top = topOf(c.candidates);
    const found = top ? `${top.name ?? c.as_written}${top.unit ? ` ${top.unit}` : ""}` : `${c.as_written} (not found here)`;
    if (c.action === "remove") return `${c.before}: taken out`;
    if (c.action === "packs") return `${c.before} × ${c.packs}`;
    if (c.action === "add") return `Added ${found}${c.packs > 1 ? ` × ${c.packs}` : ""}`;
    return `${c.before} → ${found}${c.packs > 1 ? ` × ${c.packs}` : ""}`;
  }).join("; ");

export const photoFix = async ({ call, providers, skipped, body }: ShopCtx): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const said = clean(body.text, 500);
  const lines = fixLines(body.lines);
  if (!storeId || !said || !lines.length) throw new HttpError(400, "BAD_REQUEST");
  // A request named: only its customer (or its store) may fix it, at its own store.
  const requestId = typeof body.photo_request_id === "string" && UUID.test(body.photo_request_id) ? body.photo_request_id : null;
  if (requestId) {
    const scope = await call<{ store_id: string }>("ai_photo_request_scope", { p_request_id: requestId });
    if (scope.store_id !== storeId) throw new HttpError(400, "BAD_REQUEST");
  }
  const input = { system: PHOTO_FIX_SYSTEM, text: fixPrompt(lines, said) };
  const r = await route(providers, skipped, (p) => ask<FixRead>(p, input, PHOTO_FIX_SCHEMA, 1500));
  const cleaned = cleanFix(r.value, lines);
  // Products from RATION's search, for the lines that need one.
  const toFind = cleaned.filter((c) => c.action === "replace" || c.action === "add");
  const found = await findCandidates(call, storeId, toFind.map((c) => ({ as_written: c.as_written, quantity: c.quantity, unit: c.unit, search_terms: c.search_terms })));
  let k = 0;
  const changes: FixChange[] = cleaned.map((c) => ({ ...c, candidates: c.action === "replace" || c.action === "add" ? (found[k++]?.candidates ?? []) : [] }));
  const output: PhotoFix = { changes, summary: fixSummary(changes), unclear: r.value.unclear.map((u) => clean(u)).filter(Boolean).slice(0, 10) };
  return {
    subjectType: requestId ? "photo_request" : "cart",
    subjectId: requestId ?? storeId,
    // fix: true keeps it apart from the readings (the executive's suggested cart uses readings only).
    inputSummary: { fix: true, lines: lines.length, characters: said.length, changes: changes.length },
    output: output as unknown as Json,
    provider: r.provider,
    attempts: r.attempts,
  };
};
