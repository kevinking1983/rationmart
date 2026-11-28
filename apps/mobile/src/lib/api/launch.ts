import { createLaunchApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

export { PhoneError, updateNeed, type AppStatus } from "@ration/api";
/** A phone number added later (accounts made without one) and "please update". */
export const launchApi = createLaunchApi(supabase);
