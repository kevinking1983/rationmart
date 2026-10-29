import { createPreferencesApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

export const preferencesApi = createPreferencesApi(supabase);
