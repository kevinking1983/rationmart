import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { riderApi } from "@/lib/api";
import { setOnTheWay } from "@/lib/location";
import { queryKeys } from "@/lib/query";

/**
 * livemap: the position goes every 10 seconds while the rider carries an order on its way (picked
 * up or out for delivery), from the same active-orders list the home screen shows (shared cache).
 * Nothing on screen.
 */
export function OnTheWayPace() {
  const active = useQuery({ queryKey: queryKeys.active, queryFn: riderApi.myActive, refetchInterval: 20_000 });
  const known = !!active.data;
  const on = (active.data ?? []).some((o) => o.status === "picked_up" || o.status === "out_for_delivery");
  useEffect(() => {
    if (known) void setOnTheWay(on);
  }, [known, on]);
  return null;
}
