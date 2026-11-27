import { createAccountApi, createAiReportsApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/** Deleting the account (0112): asked in Account, emptied after the grace days; "Keep my account" stops it. */
export const accountApi = createAccountApi(supabase);
/** Report on an AI answer (0112): goes to Console > AI features > AI reports. */
export const aiReportsApi = createAiReportsApi(supabase);
