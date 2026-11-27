import { createDiscoverApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** The home rows (0118): bought together, combos, trending, deals, fresh, brands, recently viewed, top up, savings. */
export const discoverApi = createDiscoverApi(supabase);
