/**
 * b2b-prices' answer, kept apart from Deno.serve so it can be tested (run.test.ts). Automatic B2B prices
 * (b2bprice build, 0174): a fixed rule the owner sets in Settings, not AI. Only the database (the service
 * key) may start it: the hourly job (ration-b2b-prices) while the switch is On, or the Console's "Read the
 * sources now". One run: the areas of the wholesale shops with an automatic item and the commodities
 * (b2b_auto_prices_context), each area's government rates read on the server (the same reading as Inventory's
 * Market prices: ai-assist/market_prices.ts fetchQuotes, the DCA retail report and Agmarknet through
 * data.gov.in), then handed to b2b_auto_prices_ingest, which keeps the rates and runs the rule while the switch
 * is On. The data.gov.in key comes from the server's environment (DATA_GOV_IN_API_KEY); only whether it is
 * there is passed on, never the key, and the source addresses recorded carry no key. Both source addresses
 * are market_prices.ts's, as the government publishes them: unverified (RUNBOOK, Prices).
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { isServiceCall } from "../_shared/serviceKey.ts";
import type { Row } from "../ai-assist/admin_rules.ts";
import { type Fetcher, fetchQuotes } from "../ai-assist/market_prices.ts";

/** A database call with the service key (supabase-js rpc), answering its data or throwing. */
export type Rpc = <T>(fn: string, args: Record<string, unknown>) => Promise<T>;

export interface B2bPricesDeps {
  /** The service key the caller must send (SUPABASE_SERVICE_ROLE_KEY). */
  serviceKey: string | undefined;
  /** The data.gov.in key (DATA_GOV_IN_API_KEY), or nothing: then only the DCA report is read. */
  apiKey: string | null;
  fetcher: Fetcher;
  rpc: Rpc;
}

/** What one area's hand-over answered (a b2b_price_runs row). */
export type RunRow = Record<string, unknown>;

export const handleB2bPrices = async (req: Request, deps: B2bPricesDeps): Promise<Response> => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    if (!isServiceCall(req.headers.get("Authorization"), deps.serviceKey)) throw new HttpError(401, "UNAUTHENTICATED");
    const body = (await req.json().catch(() => ({}))) as Row;
    const runId = Number.isSafeInteger(Number(body.run_id)) && Number(body.run_id) > 0 ? Number(body.run_id) : null;
    return json(await runB2bPrices(runId, deps));
  } catch (e) {
    return errorResponse(e);
  }
};

export const runB2bPrices = async (runId: number | null, deps: B2bPricesDeps): Promise<{ run_id: number | null; areas: number; run: RunRow | null }> => {
  const ctx = await deps.rpc<Row>("b2b_auto_prices_context", {});
  const areas = (Array.isArray(ctx.areas) ? ctx.areas : []) as Row[];
  const keyPresent = !!deps.apiKey;
  let run: RunRow | null = null;
  let id = runId;
  if (!areas.length) {
    // No wholesale shop has an item with a government source: the run is only recorded.
    run = await deps.rpc<RunRow>("b2b_auto_prices_ingest", { p_run_id: id, p_area: null, p_quotes: [], p_sources: [], p_key_present: keyPresent });
    return { run_id: Number(run?.id ?? id) || null, areas: 0, run };
  }
  for (const area of areas) {
    // fetchQuotes never throws for a source it cannot reach: each source's answer says what went wrong.
    const { quotes, sources } = await fetchQuotes({ area, commodities: ctx.commodities ?? [] }, deps.fetcher, deps.apiKey);
    run = await deps.rpc<RunRow>("b2b_auto_prices_ingest", { p_run_id: id, p_area: area.code, p_quotes: quotes, p_sources: sources, p_key_present: keyPresent });
    // The first hand-over makes the run when the database did not name one; the rest add to it.
    id = Number(run?.id ?? id) || id;
  }
  return { run_id: id, areas: areas.length, run };
};
