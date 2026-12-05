"use client";

import type { AiFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { aiApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * Whether an AI feature works for the signed-in customer. The server says which features this
 * person may use (ai_feature_modes_for_me, the same check as each AI request), so "admins only"
 * shows for an admin only when the server counts them as one (after the two-step login, which the
 * website does not have), never by the profile's role alone.
 */
export function useAiFeature(feature: AiFeature): boolean {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const modes = useQuery({ queryKey: ["ai-modes-for-me", userId], queryFn: aiApi.modesForMe, staleTime: 60_000 });
  const mode = modes.data?.[feature] ?? "off";
  return mode !== "off";
}

/** Every AI suggestion is labelled as AI; the customer chooses what to do with it. */
export function AiLabel({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-[5px] bg-primary px-[5px] py-px text-[0.5625rem] font-black tracking-[0.08em] text-on-primary">{word("common.ai")}</span>
      <span className="text-muted">{children}</span>
    </p>
  );
}
