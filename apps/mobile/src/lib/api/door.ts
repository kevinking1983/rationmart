import { createDoorApi } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

/** At the door (0073): the delivery code, dues and whether cash on delivery is off. */
export const doorApi = createDoorApi(supabase);
export { codBlockedText, describeDoorError, DUES_PAID_VIA_LABEL, DUES_REASON_LABEL, DUES_STATUS_LABEL, penaltyLines, type Dues, type MyDues } from "@ration/api";

export const duesKey = (userId: string) => ["my-dues", userId] as const;

/** The customer's dues; cod_blocked turns cash on delivery off at checkout. */
export const useMyDues = () => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: duesKey(userId), queryFn: doorApi.customer.dues, enabled: !!userId, staleTime: 30_000 });
};
