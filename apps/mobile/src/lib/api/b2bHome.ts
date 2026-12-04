import { createB2bHomeApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** The Business Home's two packages (b2bhome build, 0154): the shop's and the business's. Memory only. */
export const b2bHomeApi = createB2bHomeApi(supabase);
