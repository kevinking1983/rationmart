import { createAiApi, type AiFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

/** AI suggestions: shown labelled as AI; the customer decides what goes in the cart. */
export const aiApi = createAiApi(supabase);

/** Whether an AI feature is open to the signed-in customer (on, or admins only while it is tested). */
export function useAiFeature(feature: AiFeature): boolean {
  const role = useAuth((s) => s.profile?.role);
  const modes = useQuery({ queryKey: ["ai-modes"], queryFn: aiApi.modes, staleTime: 60_000 });
  const mode = modes.data?.[feature] ?? "off";
  return mode === "on" || (mode === "admins_only" && role === "admin");
}
