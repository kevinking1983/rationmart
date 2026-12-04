import type { Database } from "@ration/shared";
import { loginKeyOf } from "@ration/shared/src/phoneSafe";
import { createClient } from "@supabase/supabase-js";
import { AppState } from "react-native";

import { env } from "./env";
import { timedFetch } from "./network";
import { safe } from "./safe";

export const supabase = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    // The login key lives in the locked safe only (point 20); an old copy in plain storage moves there
    // on the first launch after the update (lib/safe.ts), so nobody is logged out.
    storage: safe,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  // Every request timed and given up after a while, so the app knows when the internet is slow or off.
  global: { fetch: timedFetch },
});

// Refresh the session while the app is in the foreground only.
AppState.addEventListener("change", (state) => {
  if (state === "active") {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});

/** Where supabase-js keeps the login in the safe (riders build: logout wipes it first, a cold start reads it). */
export const LOGIN_KEY = loginKeyOf(env.supabaseUrl);
