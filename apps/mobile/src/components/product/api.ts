import { createDiscoverApi, createDishesApi, createPhotoCallApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/**
 * The wave 1 data the product page, search and Smart ordering read (m-shop build): bought together,
 * recently viewed and product requests (discover, 0118), the dishes that use a product (dishes,
 * 0119 and 0124) and the handwritten list's draft, steps and messages (photoCall, 0121).
 */
export const discoverApi = createDiscoverApi(supabase);
export const dishesApi = createDishesApi(supabase);
export const photoCallApi = createPhotoCallApi(supabase);
