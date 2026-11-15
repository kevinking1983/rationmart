import { createBillApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** The bill for every order (0077). */
export const billApi = createBillApi(supabase);
