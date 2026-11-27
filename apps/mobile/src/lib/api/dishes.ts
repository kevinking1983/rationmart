import { createDishesApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** Recipes from what customers buy, Cook tonight, a week of meals and the festival planner (0119). */
export const dishesApi = createDishesApi(supabase);
