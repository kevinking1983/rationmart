"use client";

import { createAnalytics } from "@ration/api";

import { supabase } from "./supabase";

/** Shopping events for RATION's own reports (see packages/api analytics). Sent in batches. */
export const analytics = createAnalytics(supabase, "web");

// Send what is queued when the tab is hidden or closed.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void analytics.flush();
  });
}
