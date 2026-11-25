import { createAiApi, type AiFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

/** AI suggestions: shown labelled as AI; the customer decides what goes in the cart. */
export const aiApi = createAiApi(supabase);

/**
 * Whether an AI feature works for the signed-in customer. The server says which features this
 * person may use (ai_feature_modes_for_me, the same check as each AI request), so "admins only"
 * shows for an admin only when the server counts them as one (after the two-step login, which this
 * app does not have), never by the profile's role alone.
 */
export function useAiFeature(feature: AiFeature): boolean {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const modes = useQuery({ queryKey: ["ai-modes-for-me", userId], queryFn: aiApi.modesForMe, staleTime: 60_000 });
  const mode = modes.data?.[feature] ?? "off";
  return mode !== "off";
}
