import { createForOthersApi } from "@ration/api";
import { COMPANY } from "@ration/shared";

import { env } from "@/lib/env";
import { supabase } from "@/lib/supabase";

/**
 * Orders for family or someone else (0120; docs/for-others.md): the checkout's "Who is this order
 * for?", sharing an order and the receiver's screens. Fixed rules the team sets in Console >
 * Settings > Order for someone else; nothing here is AI.
 */
export const forOthers = createForOthersApi(supabase);

/** The links are the website's (they open in the app); a build without EXPO_PUBLIC_SITE_URL uses the company's site. */
export const SITE_URL = env.siteUrl || COMPANY.website;
