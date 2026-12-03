import { createHomeApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** Home in two prepared packages (0148, home build): the store's and the customer's. */
export const homeApi = createHomeApi(supabase);
