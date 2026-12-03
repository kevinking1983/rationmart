import { createNotifierApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** notify build (0143): a tap on a reminder, and the smart monthly list. */
export const notifierApi = createNotifierApi(supabase);
