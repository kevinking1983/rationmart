import { createBuyAgainApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

export type { BuyAgainItem } from "@ration/api";
export const buyAgainApi = createBuyAgainApi(supabase);
