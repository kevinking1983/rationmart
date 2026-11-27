import { createPrivacyNoticeApi, privacyNoticeAgreed } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";

const api = createPrivacyNoticeApi(supabase);

/**
 * The privacy notice at first login (0113): whether this customer agreed to the current version,
 * and "I agree" (the time is saved on the server). A failed check never blocks the app: the notice
 * is asked again at the next start.
 */
export const usePrivacyNotice = (userId: string | undefined) => {
  const qc = useQueryClient();
  const key = ["privacy-notice", userId ?? ""] as const;
  const mine = useQuery({ queryKey: key, queryFn: () => api.mine(), enabled: !!userId, staleTime: Infinity, retry: 1 });
  const agree = useMutation({ mutationFn: () => api.agree("app"), onSuccess: (ack) => qc.setQueryData(key, ack) });
  return { needed: !!userId && mine.isSuccess && !privacyNoticeAgreed(mine.data), agree };
};
