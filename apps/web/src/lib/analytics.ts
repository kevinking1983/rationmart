"use client";

import { createAnalytics } from "@ration/api";

import { supabase } from "./supabase";

/** Shopping events for RATION's own reports (see packages/api analytics). Sent in batches. */
export const analytics = createAnalytics(supabase, "web");

// A page load is a visit (the Usage report's first step). Send what is queued when the tab is
// hidden or closed.
if (typeof document !== "undefined") {
  analytics.track({ event: "app_open" });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void analytics.flush();
  });
}
