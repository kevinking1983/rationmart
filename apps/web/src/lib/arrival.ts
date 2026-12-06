"use client";

import { arrivalDone, cleanSourceLabel } from "@ration/api";
import { useEffect } from "react";

import { sourcesApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";

// sources build (0190, review point 151): where each customer came from. A poster's, leaflet's or message's link
// (/from/<label>) keeps its label in this tab's session storage: no cookie, nothing else, gone when the tab closes or
// at logout. Once the person is logged in, the label goes to their account (note_my_arrival), where it waits for the
// first order, and the tab forgets it.

const FROM_KEY = "ration.from";

/** The /from/<label> page: keeps the first label this tab opened. */
export const keepLinkLabel = (raw: string | null | undefined): void => {
  const label = cleanSourceLabel(raw);
  if (!label) return;
  try {
    if (!window.sessionStorage.getItem(FROM_KEY)) window.sessionStorage.setItem(FROM_KEY, label);
  } catch {
    // Storage blocked (a private window): the link opens Home all the same.
  }
};

const heldLabel = (): string | null => {
  try {
    return window.sessionStorage.getItem(FROM_KEY);
  } catch {
    return null;
  }
};

const forgetLabel = (): void => {
  try {
    window.sessionStorage.removeItem(FROM_KEY);
  } catch {
    // Nothing to forget.
  }
};

/** Accounts already told in this page load (one call per login, not per page). */
const told = new Set<string>();

/** Logged in: hands the label (if any) and "the website" to the account, once per login and page load. */
export function useArrivalNote(): void {
  const userId = useAuth((s) => (s.status === "signed_in" ? (s.session?.user.id ?? null) : null));
  useEffect(() => {
    if (!userId || told.has(userId)) return;
    told.add(userId);
    const label = heldLabel();
    sourcesApi
      .noteArrival(label, "web")
      .then((n) => {
        if (label && arrivalDone(n)) forgetLabel();
      })
      .catch(() => told.delete(userId));
  }, [userId]);
}
