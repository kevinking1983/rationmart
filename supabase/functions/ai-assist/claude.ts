/** A small wrapper around the Claude API used by the AI features: fallbacks, refusals, usage and cost. */
import Anthropic from "npm:@anthropic-ai/sdk@0.133.0";

import { HttpError } from "../_shared/http.ts";

type Json = Record<string, unknown>;
type Usage = { input: number; output: number };

// US dollars per million tokens: [input, output].
const PRICES: Record<string, [number, number]> = { "claude-opus-5-5": [4, 20] };

export class Claude {
  readonly usage: Usage = { input: 0, output: 0 };
  servedModel = "";
  private client: Anthropic;

  constructor(apiKey: string, readonly model: string) {
    this.client = new Anthropic({ apiKey });
  }

  /** One request, with server-side fallbacks if the model declines. Throws on a refusal or a cut-off answer. */
  async create(params: Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, "model" | "betas" | "fallbacks">) {
    const response = await this.client.beta.messages.create({
      ...params,
      model: this.model,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    this.usage.input += response.usage.input_tokens;
    this.usage.output += response.usage.output_tokens;
    this.servedModel = response.model;
    if (response.stop_reason === "refusal") throw new HttpError(422, "AI_REFUSED", "The AI could not help with this. Please do it by hand.");
    if (response.stop_reason === "max_tokens") throw new HttpError(422, "AI_INCOMPLETE", "The AI's answer was cut off. Try a shorter request.");
    return response;
  }

  /** A request whose answer must match the JSON schema. */
  async extract<T>(system: string, content: Anthropic.Beta.BetaContentBlockParam[], schema: Json, maxTokens = 8000): Promise<T> {
    const response = await this.create({
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content }],
      output_config: { format: { type: "json_schema", schema } },
    });
    const text = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")?.text;
    if (!text) throw new HttpError(422, "AI_INCOMPLETE", "The AI gave no answer.");
    return JSON.parse(text) as T;
  }

  costUsd(): number {
    const [inPrice, outPrice] = PRICES[this.servedModel] ?? PRICES[this.model] ?? PRICES["claude-opus-5-5"];
    return Math.round(((this.usage.input * inPrice + this.usage.output * outPrice) / 1_000_000) * 1_000_000) / 1_000_000;
  }
}
