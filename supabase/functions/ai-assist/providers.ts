/**
 * The AI providers the features can use, and the router that tries them in the order the AI feature
 * register gives (ai_features.route):
 *   local:     a small model on RATION's own computer through Ollama (free, nothing leaves the computer)
 *   gemini:    Google Gemini (GEMINI_API_KEY with GEMINI_PRICES: its prices, or "free" for the free tier,
 *              which is for testing, see RUNBOOK section 18)
 *   anthropic: Anthropic Claude (ANTHROPIC_API_KEY), with server-side fallbacks
 * A provider that is not set up, cannot read photos when a photo is sent, or fails is skipped and the
 * next one is tried. Every answer is checked against its JSON schema before it is used.
 */
import Anthropic from "npm:@anthropic-ai/sdk@0.133.0";
import { GoogleGenAI } from "npm:@google/genai@2.29.1";

import { type Json, parseJson, schemaProblem } from "./util.ts";

export type ProviderName = "local" | "gemini" | "anthropic";
export type Image = { media_type: string; data: string };
export type Input = { system: string; text: string; image?: Image | null };
export type Attempt = { provider: ProviderName; error: string };
type Usage = { input: number; output: number };

/** A provider that could not answer; the router moves on to the next one. */
export class ProviderError extends Error {}

export interface Provider {
  readonly name: ProviderName;
  readonly model: string;
  readonly readsImages: boolean;
  /** How much report text fits in one request. */
  readonly contextChars: number;
  readonly usage: Usage;
  /** One request whose answer is JSON in the schema's shape (not yet checked). */
  extract(input: Input, schema: Json, maxTokens?: number): Promise<unknown>;
  costUsd(): number;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// ---------------------------------------------------------------------------------------------
// Local model (Ollama)
// ---------------------------------------------------------------------------------------------
export class LocalProvider implements Provider {
  readonly name = "local";
  readonly contextChars = 12_000;
  readonly usage: Usage = { input: 0, output: 0 };
  constructor(private url: string, readonly model: string, readonly readsImages: boolean, private timeoutMs = 90_000) {}

  async extract(input: Input, schema: Json, maxTokens = 3000): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${this.url.replace(/\/$/, "")}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          stream: false,
          format: schema,
          // Models that can think first (Qwen 3.5 and others) do by default: slow on this computer,
          // and the thinking counts against num_predict. Models without it ignore false.
          think: false,
          keep_alive: "15m",
          options: { temperature: 0, num_ctx: 8192, num_predict: maxTokens },
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.text, ...(input.image ? { images: [input.image.data] } : {}) },
          ],
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new ProviderError(`the computer's model is not reachable (${message(e)})`);
    }
    if (!res.ok) throw new ProviderError(`the computer's model answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = (await res.json()) as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number; done_reason?: string };
    this.usage.input += body.prompt_eval_count ?? 0;
    this.usage.output += body.eval_count ?? 0;
    if (body.done_reason === "length") throw new ProviderError("the answer was cut off");
    try {
      return parseJson(body.message?.content ?? "");
    } catch {
      throw new ProviderError("the answer was not valid JSON");
    }
  }

  costUsd(): number {
    return 0;
  }

  /** Whether Ollama is running here, and which models it has. */
  static async status(url: string): Promise<{ reachable: boolean; models: string[] }> {
    try {
      const res = await fetch(`${url.replace(/\/$/, "")}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return { reachable: false, models: [] };
      const body = (await res.json()) as { models?: { name: string }[] };
      return { reachable: true, models: (body.models ?? []).map((m) => m.name) };
    } catch {
      return { reachable: false, models: [] };
    }
  }
}

/**
 * GEMINI_PRICES (build pay, R10): "in,out" in US dollars per million tokens for a paid key, or "free"
 * for the free tier (testers only). Anything else, or nothing, is null: the key is not used, because a
 * paid key without its prices recorded $0 and the monthly budget never stopped it.
 */
export const geminiPrices = (raw: string | undefined): [number, number] | null => {
  const text = (raw ?? "").trim().toLowerCase();
  if (text === "free") return [0, 0];
  const p = text.split(",").map((x) => (x.trim() === "" ? NaN : Number(x)));
  return p.length === 2 && p.every((n) => Number.isFinite(n) && n >= 0) && p.some((n) => n > 0) ? [p[0], p[1]] : null;
};

// ---------------------------------------------------------------------------------------------
// Google Gemini
// ---------------------------------------------------------------------------------------------
export class GeminiProvider implements Provider {
  readonly name = "gemini";
  readonly readsImages = true;
  readonly contextChars = 60_000;
  readonly usage: Usage = { input: 0, output: 0 };
  private client: GoogleGenAI;
  /** US dollars per million tokens [input, output] (geminiPrices: [0, 0] only for GEMINI_PRICES=free). */
  constructor(apiKey: string, readonly model: string, private prices: [number, number]) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async extract(input: Input, schema: Json, maxTokens = 8192): Promise<unknown> {
    let res;
    try {
      res = await this.client.models.generateContent({
        model: this.model,
        contents: [{ role: "user", parts: [...(input.image ? [{ inlineData: { mimeType: input.image.media_type, data: input.image.data } }] : []), { text: input.text }] }],
        config: {
          systemInstruction: input.system,
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          maxOutputTokens: maxTokens,
          temperature: 0,
          abortSignal: AbortSignal.timeout(60_000),
        },
      });
    } catch (e) {
      throw new ProviderError(`Gemini: ${message(e)}`);
    }
    this.usage.input += res.usageMetadata?.promptTokenCount ?? 0;
    this.usage.output += (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0);
    const finish = String(res.candidates?.[0]?.finishReason ?? "");
    if (finish === "MAX_TOKENS") throw new ProviderError("Gemini: the answer was cut off");
    if (finish && finish !== "STOP") throw new ProviderError(`Gemini declined (${finish})`);
    try {
      return parseJson(res.text ?? "");
    } catch {
      throw new ProviderError("Gemini: the answer was not valid JSON");
    }
  }

  costUsd(): number {
    return Math.round(((this.usage.input * this.prices[0] + this.usage.output * this.prices[1]) / 1_000_000) * 1_000_000) / 1_000_000;
  }

  /** The Gemini models this key can use for text and photos. */
  static async models(apiKey: string): Promise<string[]> {
    try {
      const pager = await new GoogleGenAI({ apiKey }).models.list();
      return pager.page
        .filter((m) => (m.supportedActions ?? []).includes("generateContent") && (m.name ?? "").includes("gemini"))
        .map((m) => (m.name ?? "").replace(/^models\//, ""));
    } catch {
      return [];
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Anthropic Claude
// ---------------------------------------------------------------------------------------------
// US dollars per million tokens: [input, output].
const CLAUDE_PRICES: Record<string, [number, number]> = { "claude-opus-5-5": [4, 20] };

export class AnthropicProvider implements Provider {
  readonly name = "anthropic";
  readonly readsImages = true;
  readonly contextChars = 60_000;
  readonly usage: Usage = { input: 0, output: 0 };
  private client: Anthropic;
  private servedModel = "";
  // build pay (P9): its own time limit, as the other cloud route's 60 s; no retries of its own (the
  // router moves on to the next provider). The client's default waited minutes and retried.
  constructor(apiKey: string, readonly model: string, private timeoutMs = 60_000) {
    this.client = new Anthropic({ apiKey });
  }

  async extract(input: Input, schema: Json, maxTokens = 8000): Promise<unknown> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (input.image) {
      content.push({ type: "image", source: { type: "base64", media_type: input.image.media_type as "image/jpeg", data: input.image.data } });
    }
    content.push({ type: "text", text: input.text });
    let res;
    try {
      res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: maxTokens,
        system: input.system,
        messages: [{ role: "user", content }],
        output_config: { format: { type: "json_schema", schema } },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      }, { timeout: this.timeoutMs, maxRetries: 0 });
    } catch (e) {
      throw new ProviderError(`Claude: ${message(e)}`);
    }
    this.usage.input += res.usage.input_tokens;
    this.usage.output += res.usage.output_tokens;
    this.servedModel = res.model;
    if (res.stop_reason === "refusal") throw new ProviderError("Claude declined");
    if (res.stop_reason === "max_tokens") throw new ProviderError("Claude: the answer was cut off");
    const text = res.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")?.text;
    try {
      return parseJson(text ?? "");
    } catch {
      throw new ProviderError("Claude: the answer was not valid JSON");
    }
  }

  costUsd(): number {
    const [i, o] = CLAUDE_PRICES[this.servedModel] ?? CLAUDE_PRICES[this.model] ?? CLAUDE_PRICES["claude-opus-5-5"];
    return Math.round(((this.usage.input * i + this.usage.output * o) / 1_000_000) * 1_000_000) / 1_000_000;
  }
}

// ---------------------------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------------------------
export type RouteConfig = { route: ProviderName[]; local_model: string; gemini_model: string; model: string | null };
export type ProviderEnv = { get(key: string): string | undefined };

/** The providers on the route that are set up, in order; the others are noted as attempts. */
export const buildProviders = (cfg: RouteConfig, env: ProviderEnv): { providers: Provider[]; skipped: Attempt[] } => {
  const providers: Provider[] = [];
  const skipped: Attempt[] = [];
  for (const name of cfg.route) {
    if (name === "local") {
      const url = env.get("OLLAMA_URL");
      if (url) providers.push(new LocalProvider(url, cfg.local_model, env.get("OLLAMA_IMAGES") === "on"));
      else skipped.push({ provider: name, error: "not set up (OLLAMA_URL)" });
    } else if (name === "gemini") {
      const key = env.get("GEMINI_API_KEY");
      const prices = geminiPrices(env.get("GEMINI_PRICES"));
      if (key && prices) providers.push(new GeminiProvider(key, cfg.gemini_model, prices));
      else if (key) skipped.push({ provider: name, error: "no prices (GEMINI_PRICES: in,out per million tokens, or free for the free tier)" });
      else skipped.push({ provider: name, error: "not set up (GEMINI_API_KEY)" });
    } else if (name === "anthropic") {
      const key = env.get("ANTHROPIC_API_KEY");
      // console build (r4): no model is named in the code or the database's defaults; an admin types one.
      if (key && cfg.model) providers.push(new AnthropicProvider(key, cfg.model));
      else if (key) skipped.push({ provider: name, error: "no model chosen (AI features page)" });
      else skipped.push({ provider: name, error: "not set up (ANTHROPIC_API_KEY)" });
    }
  }
  return { providers, skipped };
};

/** One request, with the answer checked against the schema; a misshapen answer counts as a failure. */
export const ask = async <T>(p: Provider, input: Input, schema: Json, maxTokens?: number): Promise<T> => {
  const value = await p.extract(input, schema, maxTokens);
  const problem = schemaProblem(schema, value);
  if (problem) throw new ProviderError(`answer in the wrong shape (${problem})`);
  return value as T;
};

export class NoProviderAnswered extends Error {
  constructor(readonly attempts: Attempt[]) {
    super(`No AI provider answered: ${attempts.map((a) => `${a.provider}: ${a.error}`).join("; ")}`);
  }
}

export type Routed<T> = { value: T; provider: Provider; attempts: Attempt[]; problem: string | null };

/**
 * Tries the providers in order. `skip` can rule a provider out for this request (e.g. it cannot read
 * photos); `check` can reject an answer (e.g. figures not in the reports), and the next provider is
 * tried. If every answer was rejected by `check`, the last one is returned with its problem.
 */
export const route = async <T>(
  providers: Provider[],
  skipped: Attempt[],
  task: (p: Provider) => Promise<T>,
  opts: { needsImage?: boolean; skip?: (p: Provider) => string | null; check?: (value: T) => string | null } = {},
): Promise<Routed<T>> => {
  const attempts: Attempt[] = [...skipped];
  let fallback: Routed<T> | null = null;
  for (const p of providers) {
    const reason = opts.needsImage && !p.readsImages ? "does not read photos" : opts.skip?.(p) ?? null;
    if (reason) {
      attempts.push({ provider: p.name, error: reason });
      continue;
    }
    try {
      const value = await task(p);
      const problem = opts.check?.(value) ?? null;
      if (!problem) return { value, provider: p, attempts, problem: null };
      attempts.push({ provider: p.name, error: problem });
      fallback = { value, provider: p, attempts, problem };
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      attempts.push({ provider: p.name, error: e.message });
    }
  }
  if (fallback) return { ...fallback, attempts };
  throw new NoProviderAnswered(attempts);
};
