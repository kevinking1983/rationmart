"use client";

import { PICK_DAY_LINE } from "@ration/api";
import { useEffect } from "react";

import { useListAddedNote } from "@/stores/firstList";
import { useLocation } from "@/stores/location";

/**
 * firstlist build (0149): the line after "Add all to the 2-day cart" (a message the customer waits for: what went
 * in, and what was out of stock, by name). Shown once: it goes when the page closes.
 */
export function ListAddedNote() {
  const lines = useListAddedNote((s) => s.lines);
  const clear = useListAddedNote((s) => s.set);
  const twoDay = useLocation((s) => s.section === "two_day");
  useEffect(() => () => clear(null), [clear]);
  if (!lines?.length) return null;
  return (
    <div className="mb-3 rounded-xl bg-mint p-3 text-caption" role="status">
      <p className="font-extrabold text-primary-ink"><span aria-hidden>✓ </span>{lines[0]}</p>
      {lines.slice(1).map((l) => <p key={l} className="text-ink">{l}</p>)}
      {twoDay ? <p className="text-ink">{PICK_DAY_LINE}</p> : null}
    </div>
  );
}
