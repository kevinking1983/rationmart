"use client";

import { reopenLabel } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { storeControl } from "@/lib/api";

/**
 * What customers are told about a shop closed by its own pause or holiday (0095): "Paused · back at
 * 3:30 pm" or "Closed for today · opens tomorrow 9:00 am"; null when it is open or no time is known
 * (closed by RATION, or by hand). Looked up only while it is closed, and again every minute.
 */
export function useReopenLabel(storeId: string | null | undefined, closed: boolean): string | null {
  const q = useQuery({
    queryKey: ["store-reopens", storeId ?? ""],
    queryFn: async () => (await storeControl.openStates([storeId!]))[0] ?? null,
    enabled: !!storeId && closed,
    refetchInterval: 60_000,
  });
  const row = closed ? q.data : null;
  return row?.state === "closed_now" && row.reopens_at ? reopenLabel(row.reopens_at) : null;
}
