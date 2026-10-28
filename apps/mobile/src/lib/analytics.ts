import { createAnalytics } from "@ration/api";
import { AppState } from "react-native";

import { supabase } from "./supabase";

/** Shopping events for RATION's own reports (see packages/api analytics). Sent in batches. */
export const analytics = createAnalytics(supabase, "app");

// Send what is queued when the app goes to the background.
AppState.addEventListener("change", (state) => {
  if (state !== "active") void analytics.flush();
});
