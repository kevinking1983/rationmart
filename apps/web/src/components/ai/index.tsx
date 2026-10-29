"use client";

import type { AiFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { aiApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/** Whether an AI feature is open to the signed-in customer (on, or admins only while it is tested). */
export function useAiFeature(feature: AiFeature): boolean {
  const role = useAuth((s) => s.profile?.role);
  const modes = useQuery({ queryKey: ["ai-modes"], queryFn: aiApi.modes, staleTime: 60_000 });
  const mode = modes.data?.[feature] ?? "off";
  return mode === "on" || (mode === "admins_only" && role === "admin");
}

/** Every AI suggestion is labelled as AI; the customer chooses what to do with it. */
export function AiLabel({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded bg-accent px-1.5 py-0.5 font-bold text-ink">AI</span>
      <span className="text-muted">{children}</span>
    </p>
  );
}
