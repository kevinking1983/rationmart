"use client";

import type { AiFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { AiBadge } from "@/components/ui";
import { ai } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

/**
 * Company rule (CLAUDE.md): AI recommends and serves; people decide. Every AI suggestion in the
 * console is shown in this frame, labelled as AI, with the person's choices next to it.
 */
// console3 build (p30): `note` replaces the "check it" line where the frame only informs (Forecast,
// Alerts: "Information only: nothing happens from it."), as the approved mockups word it.
export function AiSuggestion({ title = "AI suggestion", children, actions, note = "Check it before you use it. Nothing happens until you do." }: { title?: string; children: ReactNode; actions?: ReactNode; note?: string }) {
  return (
    <section className="space-y-2 rounded-box border border-dashed border-line bg-cream p-3 text-sm" aria-label={title}>
      <p className="flex flex-wrap items-center gap-2 text-xs">
        <AiBadge />
        <span className="font-semibold text-ink">{title}</span>
        <span className="text-gold-ink">{note}</span>
      </p>
      {children}
      {actions ? <div className="flex flex-wrap gap-2 pt-1">{actions}</div> : null}
    </section>
  );
}

/** Whether an AI feature is open to the signed-in person (on, or admins only for an admin). */
export function useAiFeature(feature: AiFeature): boolean {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const modes = useQuery({ queryKey: ["ai-modes"], queryFn: ai.modes, staleTime: 60_000 });
  const mode = modes.data?.[feature] ?? "off";
  return mode === "on" || (mode === "admins_only" && adminUser);
}

/** Reads a picked image file as the AI service's image input. */
export const fileToAiImage = (file: File): Promise<{ media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string }> =>
  new Promise((resolve, reject) => {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      reject(new Error("Choose a JPG, PNG or WebP photo"));
      return;
    }
    if (file.size > 4_500_000) {
      reject(new Error("The photo is over 4.5 MB. Take it again at a lower size."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve({ media_type: file.type as "image/jpeg", data: String(reader.result).replace(/^data:[^,]*,/, "") });
    reader.onerror = () => reject(new Error("Could not read the photo"));
    reader.readAsDataURL(file);
  });
