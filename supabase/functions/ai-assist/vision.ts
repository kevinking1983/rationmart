/**
 * Reading photos and Lens product search with RATION's own vision service (services/vision: an
 * open-source text reader and image model on the CPU of RATION's computer; VISION_URL). Free and
 * local: nothing is sent to a paid service, and photos are not kept.
 *
 *   photo_reading  a list photo -> lines on the photo (box, text, how sure), each matched to the
 *                  location's products: fixed rules first (match_shopping_list), the local model only
 *                  for lines they could not match (then ai_catalog_candidates). Lines the reader could
 *                  not read are returned as "unread" for the customer to type. A suggestion: the
 *                  customer confirms before anything goes in the cart; the executive's photo orders
 *                  show the same marked photo and the executive builds the bill as before.
 *   lens_search    a product photo -> its fingerprint -> the closest-looking products at the
 *                  location (ai_lens_candidates), the text read on the pack (brand, size) putting the
 *                  exact one first. Search results (serve); product ids, so groups can fold them later.
 *   documents      supplier bills, delivery slips, price lists: the text read from the photo goes to
 *                  the model with the photo (documentText), so the local model can structure it.
 */
import { HttpError } from "../_shared/http.ts";
import { type Call, findCandidates, type ListLine, type MatchedLine, packsFor } from "./lists.ts";
import { ask, type Input, NoProviderAnswered, type Provider, route } from "./providers.ts";
import { LIST_SCHEMA, LIST_SYSTEM } from "./prompts.ts";
import { type Outcome, readImage, type ShopCtx } from "./shopping.ts";
import { type Json, redact } from "./util.ts";

// ---------------------------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------------------------
type Box = [number, number, number, number];
export type ReadLine = { box: Box; text: string; confidence: number; words?: { box: Box; text: string; confidence: number }[] };
export type ReadResult = { width: number; height: number; lines: ReadLine[]; engine?: string };
export type EmbedResult = { vector: number[]; dims: number; model: string };
type Image = { media_type: string; data: string };

export interface Vision {
  read(image: Image): Promise<ReadResult>;
  embed(image: Image): Promise<EmbedResult>;
}

/** The vision service could not answer: the request falls back to what works without it. */
export class VisionError extends Error {}

export class HttpVision implements Vision {
  constructor(private url: string, private fetchFn: typeof fetch = fetch) {}

  private async post<T>(path: string, image: Image, timeoutMs: number): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.url.replace(/\/$/, "")}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: image.data }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new VisionError(`the vision service is not reachable (${e instanceof Error ? e.message : e})`);
    }
    if (!res.ok) throw new VisionError(`the vision service answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T;
  }

  async read(image: Image): Promise<ReadResult> {
    const r = await this.post<ReadResult>("/read", image, 60_000);
    if (!Array.isArray(r?.lines)) throw new VisionError("the vision service's reading was not in the expected shape");
    return r;
  }

  async embed(image: Image): Promise<EmbedResult> {
    const r = await this.post<EmbedResult>("/embed", image, 30_000);
    if (!Array.isArray(r?.vector) || r.vector.length < 16 || !r.vector.every(Number.isFinite)) throw new VisionError("the vision service's fingerprint was not in the expected shape");
    return r;
  }

  /** For the AI features page: whether it answers, and with which models. */
  static async status(url: string, fetchFn: typeof fetch = fetch): Promise<{ reachable: boolean; reader: string | null; embedder: string | null }> {
    try {
      const res = await fetchFn(`${url.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return { reachable: false, reader: null, embedder: null };
      const body = (await res.json()) as { reader?: string; embedder?: string };
      return { reachable: true, reader: body.reader ?? null, embedder: body.embedder ?? null };
    } catch {
      return { reachable: false, reader: null, embedder: null };
    }
  }
}

export const visionFromEnv = (env: { get(key: string): string | undefined }): Vision | null => {
  const url = env.get("VISION_URL");
  return url ? new HttpVision(url) : null;
};

/** The vision service, or the reason the app should fall back to what it does without it. */
const needVision = (vision: Vision | null): Vision => {
  if (!vision) throw new HttpError(503, "VISION_OFF", "Reading photos on RATION's computer is not switched on.");
  return vision;
};
const unavailable = (e: unknown): never => {
  if (e instanceof VisionError) throw new HttpError(503, "VISION_UNAVAILABLE", "RATION's photo reader is not answering right now.");
  throw e;
};

/**
 * The text reader, recorded as the provider that answered (it runs on RATION's computer: "local").
 * It is not a language model: it is never asked for JSON.
 */
export class ReaderProvider implements Provider {
  readonly name = "local";
  readonly readsImages = true;
  readonly contextChars = 0;
  readonly usage = { input: 0, output: 0 };
  constructor(readonly model: string) {}
  extract(): Promise<unknown> {
    return Promise.reject(new Error("the text reader is not a language model"));
  }
  costUsd() {
    return 0;
  }
}

// ---------------------------------------------------------------------------------------------
// Reading list photos
// ---------------------------------------------------------------------------------------------
/** Below this the reader is not sure enough: the customer types the line. */
export const MIN_READ_CONFIDENCE = 0.6;
const letters = (s: string) => (s.match(/[A-Za-zऀ-෿]/g) ?? []).length;

/** A line the reader could not read well enough to match (too unsure, or no word in it). */
export const isUnread = (l: ReadLine) => l.confidence < MIN_READ_CONFIDENCE || letters(l.text) < 2;

/** Text a list line was read as, without bullets and ticks, ready for the rules. */
export const cleanLine = (text: string) =>
  text.replace(/^\s*([-*•·>✓✔]|\d+\s*[.)])\s*/, "").replace(/[,;]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9ऀ-෿]+/g, " ").trim();

export type ReadingLine = {
  n: number;
  box: Box;
  text: string;
  /** How sure the reader is of the text (0-1). */
  reading_confidence: number;
  status: "matched" | "no_match" | "unread";
  quantity: number | null;
  unit: string | null;
  search_terms: string[];
  packs: number;
  candidates: Json[];
  /** How sure RATION is of the first product, reading and matching together (0-1). */
  confidence: number;
  /** rules: RATION's search matched it; ai: the local model read the words first. */
  matched_by: "rules" | "ai" | null;
};
export type PhotoReading = { width: number; height: number; lines: ReadingLine[]; unread: number; ai_unavailable?: boolean };

/** How sure a match is: the reading, times how well the first product fits the words. */
export const matchConfidence = (reading: number, line: MatchedLine, by: "rules" | "ai") => {
  const top = line.candidates[0] as { name?: string; brand?: string | null } | undefined;
  if (!top) return 0;
  const words = norm(line.search_terms[0] ?? line.as_written).split(" ").filter((w) => w.length >= 3);
  const name = norm(`${top.name ?? ""} ${top.brand ?? ""}`);
  const fit = words.length && words.every((w) => name.includes(w)) ? 1 : words.some((w) => name.includes(w)) ? 0.85 : 0.7;
  return Math.round(reading * fit * (by === "ai" ? 0.85 : 1) * 100) / 100;
};

/** Matches each readable line: RATION's fixed rules first, then the local model for the rest. */
export const matchReadLines = async (
  call: Call,
  storeId: string,
  read: ReadLine[],
  ctx: { providers: Provider[]; skipped: ShopCtx["skipped"] },
): Promise<{ lines: ReadingLine[]; provider: Provider | null; attempts: ShopCtx["skipped"]; ai_unavailable: boolean }> => {
  const lines: ReadingLine[] = read.slice(0, 60).map((l, i) => ({
    n: i + 1, box: l.box, text: l.text, reading_confidence: Math.round(l.confidence * 100) / 100,
    status: isUnread(l) ? "unread" : "no_match", quantity: null, unit: null, search_terms: [], packs: 1, candidates: [], confidence: 0, matched_by: null,
  }));
  const todo = lines.filter((l) => l.status !== "unread" && cleanLine(l.text).length >= 2);
  // 1. Fixed rules, one line at a time so each answer stays with its line.
  const ruled = await Promise.all(todo.map((l) => call<{ lines: MatchedLine[] }>("match_shopping_list", { p_store_id: storeId, p_text: cleanLine(l.text) })));
  const left: ReadingLine[] = [];
  todo.forEach((l, i) => {
    const m = ruled[i]?.lines?.[0];
    if (m) Object.assign(l, { quantity: m.quantity, unit: m.unit, search_terms: m.search_terms, packs: m.packs });
    if (m && m.candidates.length) {
      Object.assign(l, { status: "matched", candidates: m.candidates, matched_by: "rules", confidence: matchConfidence(l.reading_confidence, m, "rules") });
    } else left.push(l);
  });
  // 2. The local model for the lines the rules could not match (their words only, personal details removed).
  let provider: Provider | null = null;
  let attempts = ctx.skipped;
  let aiUnavailable = false;
  if (left.length) {
    const input = { system: LIST_SYSTEM, text: `<list>\n${left.map((l) => redact(cleanLine(l.text))).join("\n")}\n</list>` };
    try {
      const r = await route(ctx.providers, ctx.skipped, (p) => ask<{ lines: ListLine[]; unreadable: string[] }>(p, input, LIST_SCHEMA, 2000));
      provider = r.provider;
      attempts = r.attempts;
      const matched = await findCandidates(call, storeId, r.value.lines.slice(0, 60));
      // Each answer back to its line: the same words, else the same position when the counts agree.
      const used = new Set<number>();
      left.forEach((l, i) => {
        const key = norm(cleanLine(l.text));
        let k = matched.findIndex((m, j) => !used.has(j) && norm(m.as_written) === key);
        if (k < 0) k = matched.findIndex((m, j) => !used.has(j) && (key.includes(norm(m.as_written)) || norm(m.as_written).includes(key)) && norm(m.as_written).length >= 2);
        if (k < 0 && matched.length === left.length && !used.has(i)) k = i;
        if (k < 0) return;
        used.add(k);
        const m = matched[k];
        Object.assign(l, { quantity: l.quantity ?? m.quantity, unit: l.unit ?? m.unit, search_terms: m.search_terms, packs: l.quantity !== null ? l.packs : packsFor(m) });
        if (m.candidates.length) Object.assign(l, { status: "matched", candidates: m.candidates, matched_by: "ai", confidence: matchConfidence(l.reading_confidence, m, "ai") });
      });
    } catch (e) {
      if (!(e instanceof NoProviderAnswered)) throw e;
      // No local model: the customer still gets what the rules matched, and searches for the rest.
      aiUnavailable = true;
      attempts = e.attempts;
    }
  }
  return { lines, provider, attempts, ai_unavailable: aiUnavailable };
};

/**
 * photo_reading: { store_id, image, photo_request_id?, photo_path? } -> the photo's lines with their products.
 * photo_request_id: a customer's handwritten list (their draft, or the executive's photo order), recorded
 * against it with the photo it read (photo_path); the request must be the asker's own or their store's.
 */
export const photoReading = async ({ call, providers, skipped, body }: ShopCtx, vision: Vision | null): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const image = readImage(body.image);
  if (!storeId || !image) throw new HttpError(400, "BAD_REQUEST");
  const requestId = typeof body.photo_request_id === "string" && /^[0-9a-f-]{36}$/i.test(body.photo_request_id) ? body.photo_request_id : null;
  // photocall build (0121): a reading recorded against a request becomes the store's suggested cart,
  // so only its customer or its store may make one, at its own store, of one of its photos.
  let photoPath: string | null = null;
  if (requestId) {
    const scope = await call<{ store_id: string; image_paths: string[] }>("ai_photo_request_scope", { p_request_id: requestId });
    if (scope.store_id !== storeId) throw new HttpError(400, "BAD_REQUEST");
    photoPath = typeof body.photo_path === "string" && scope.image_paths.includes(body.photo_path) ? body.photo_path : scope.image_paths[0] ?? null;
  }
  const v = needVision(vision);
  const read = await v.read(image).catch(unavailable);
  const m = await matchReadLines(call, storeId, read.lines, { providers, skipped });
  const unread = m.lines.filter((l) => l.status === "unread").length;
  const output: PhotoReading = { width: read.width, height: read.height, lines: m.lines, unread, ...(m.ai_unavailable ? { ai_unavailable: true } : {}) };
  return {
    subjectType: requestId ? "photo_request" : "cart",
    subjectId: requestId ?? storeId,
    inputSummary: {
      photo: true, photo_bytes: Math.round((image.data.length * 3) / 4), lines: m.lines.length, unread, ...(photoPath ? { photo_path: photoPath } : {}),
      matched: m.lines.filter((l) => l.status === "matched").length, ai_lines: m.lines.filter((l) => l.matched_by === "ai").length, reader: read.engine ?? "text reader",
    },
    output: output as unknown as Json,
    // The local model when it read some lines; otherwise the text reader (also on RATION's computer).
    provider: m.provider ?? new ReaderProvider(read.engine ?? "text reader"),
    attempts: m.attempts,
    keep: true,
  };
};

// ---------------------------------------------------------------------------------------------
// Lens: the closest-looking products, the text on the pack putting the exact one first
// ---------------------------------------------------------------------------------------------
export type LensCandidate = { product_id: string; name: string; brand: string | null; unit: string; price: number; available: boolean; image: string | null; similarity: number };
export type LensResult = { product_id: string; similarity: number; text_match: number; exact: boolean; score: number };

/** Pack sizes as one form: "500 g", "500g", "0.5 kg" -> "500g"; "1 L", "1000ml" -> "1000ml"; "6 pcs" -> "6pc". */
export const sizesIn = (text: string): string[] => {
  const out = new Set<string>();
  const re = /(\d+(?:\.\d+)?)\s*(kgs?|kilos?|g|gm|gms|grams?|l|ltrs?|litres?|liters?|ml|pcs?|pieces?|n)\b/gi;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const n = Number(m[1]);
    const u = m[2].toLowerCase();
    if (/^(kg|kgs|kilo|kilos)$/.test(u)) out.add(`${Math.round(n * 1000)}g`);
    else if (/^(g|gm|gms|gram|grams)$/.test(u)) out.add(`${Math.round(n)}g`);
    else if (/^(l|ltr|ltrs|litre|litres|liter|liters)$/.test(u)) out.add(`${Math.round(n * 1000)}ml`);
    else if (u === "ml") out.add(`${Math.round(n)}ml`);
    else out.add(`${Math.round(n)}pc`);
  }
  return [...out];
};

const STOP = new Set(["the", "and", "with", "for", "new", "pack", "net", "wt", "weight", "mrp", "rs", "incl", "all", "taxes", "best", "before", "use", "pouch", "free"]);
const wordsOf = (s: string) => norm(s).split(" ").filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w));

/**
 * How well a product's name, brand and pack size agree with the text read on the pack (0-1), and
 * whether it is the exact one (the brand and the size printed, or with no size printed the brand and most of the name).
 */
export const textMatch = (c: Pick<LensCandidate, "name" | "brand" | "unit">, packText: string): { score: number; exact: boolean } => {
  const pack = new Set(wordsOf(packText));
  if (!pack.size) return { score: 0, exact: false };
  const brandWords = wordsOf(c.brand ?? "");
  const brand = brandWords.length > 0 && brandWords.every((w) => pack.has(w));
  const nameWords = wordsOf(c.name).filter((w) => !brandWords.includes(w));
  const share = nameWords.length ? nameWords.filter((w) => pack.has(w)).length / nameWords.length : 0;
  const packSizes = sizesIn(packText);
  const size = packSizes.length > 0 && sizesIn(`${c.unit} ${c.name}`).some((s) => packSizes.includes(s));
  const score = Math.round(((brand ? 0.4 : 0) + 0.35 * share + (size ? 0.25 : 0)) * 1000) / 1000;
  // When a size is printed it must agree: the same brand in another size is close, not exact.
  return { score, exact: brand && (packSizes.length ? size : share >= 0.5) };
};

/** Ranks the closest-looking products: the exact pack first, then by look plus the text on the pack. */
export const rankLens = (candidates: LensCandidate[], packText: string, limit = 12): LensResult[] =>
  candidates
    .map((c) => {
      const t = textMatch(c, packText);
      return { product_id: c.product_id, similarity: c.similarity, text_match: t.score, exact: t.exact, score: Math.round((c.similarity + 0.5 * t.score) * 10000) / 10000, available: c.available };
    })
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score || Number(b.available) - Number(a.available))
    .slice(0, limit)
    .map(({ available: _available, ...r }) => r);

/** lens_search: { store_id, image } -> product ids, closest-looking first, the exact pack first of all. */
export const lensSearch = async ({ call, body }: ShopCtx, vision: Vision | null): Promise<Outcome> => {
  const storeId = String(body.store_id ?? "");
  const image = readImage(body.image);
  if (!storeId || !image) throw new HttpError(400, "BAD_REQUEST");
  const v = needVision(vision);
  // The fingerprint and the text on the pack at once; the text only helps, so a failed reading is no text.
  const [fp, read] = await Promise.all([v.embed(image).catch(unavailable), v.read(image).catch(() => null)]);
  const candidates = await call<LensCandidate[]>("ai_lens_candidates", { p_store_id: storeId, p_vector: fp.vector, p_model: fp.model, p_limit: 24 });
  const packLines = (read?.lines ?? []).filter((l) => l.confidence >= 0.5 && l.text.trim());
  const packText = packLines.map((l) => l.text).join(" ").slice(0, 600);
  const results = rankLens(candidates, packText);
  return {
    subjectType: "search",
    subjectId: storeId,
    inputSummary: { photo: true, photo_bytes: Math.round((image.data.length * 3) / 4), lines: packLines.length, found: results.length, indexed: candidates.length > 0 },
    output: {
      product_ids: results.map((r) => r.product_id),
      results,
      // What was read on the pack, as shown to the customer ("Read on the pack: ..."); not kept beyond the record.
      read_text: wordsOf(packText).slice(0, 12),
      // No catalogue photo has a fingerprint yet (vision index not run): the app says so.
      not_indexed: candidates.length === 0,
    } as unknown as Json,
    provider: new ReaderProvider(fp.model),
    attempts: [],
    keep: true,
  };
};

// ---------------------------------------------------------------------------------------------
// Printed documents: the text read from the photo goes to the model with it
// ---------------------------------------------------------------------------------------------
/** The text of a document photo, line by line, or null when the service is off, fails or reads nothing. */
export const documentText = async (vision: Vision | null, image: Image | null, maxChars = 6000): Promise<string | null> => {
  if (!vision || !image) return null;
  try {
    const r = await vision.read(image);
    const text = r.lines.filter((l) => l.confidence >= 0.3 && l.text.trim()).map((l) => l.text.trim()).join("\n").slice(0, maxChars);
    return text.length >= 10 ? text : null;
  } catch {
    // The model reads the photo itself, as before.
    return null;
  }
};

/** A document request with the text read from its photo added (when there is any). */
export const withDocumentText = (input: Input, text: string | null): Input =>
  text
    ? { ...input, text: `${input.text}\n\nThe text below was read from the photo line by line by RATION's text reader (it can misread; the photo, when you have it, decides):\n<text_read_from_photo>\n${text}\n</text_read_from_photo>` }
    : input;

/** The request as a provider takes it: one that does not read photos gets the text only. */
export const forProvider = (p: Provider, input: Input): Input => (p.readsImages ? input : { ...input, image: null });
