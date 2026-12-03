import { createPricingApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** pricing build (0141): each store's fees and minimum order (Console > Pricing and margins). */
export const pricingApi = createPricingApi(supabase);
