/**
 * POST /b2b-prices  {run_id}  with the service key: automatic B2B prices (b2bprice build, 0174). Started by
 * the database (the hourly job while the owner's switch is On, or the Console's "Read the sources now"); reads
 * the government rates and hands them to the database, which runs the owner's fixed rule (run.ts). Not AI.
 * It checks the caller itself: verify_jwt = false in supabase/config.toml.
 */
import { adminClient } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { handleB2bPrices } from "./run.ts";

Deno.serve(timed("b2b-prices", (req) =>
  handleB2bPrices(req, {
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    apiKey: Deno.env.get("DATA_GOV_IN_API_KEY") || null,
    fetcher: fetch,
    rpc: async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
      const { data, error } = await adminClient().rpc(fn, args);
      if (error) throw new Error(error.message);
      return data as T;
    },
  })));
