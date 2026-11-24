import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Database } from "@ration/shared";
import { createClient } from "@supabase/supabase-js";
import { AppState } from "react-native";

import { env } from "./env";
import { timedFetch } from "./network";

export const supabase = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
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
