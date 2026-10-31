import { createLaunchApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

export { EventSignUpError, PhoneError, updateNeed, type AppStatus } from "@ration/api";
/** The launch event (sign-up with the event code, a phone number added later) and "please update". */
export const launchApi = createLaunchApi(supabase);
