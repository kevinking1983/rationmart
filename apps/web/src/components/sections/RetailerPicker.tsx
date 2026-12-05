"use client";

import { reopenLabel } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { NotHereYet } from "@/components/b2b/NotHereYet";
import { Button, Spinner } from "@/components/ui";
import { b2bApi, queryKeys } from "@/lib/api";
import { useLocation } from "@/stores/location";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

/** B2B: wholesale shops delivering to the address. Choosing one opens its catalogue. */
export function RetailerPicker() {
  const location = useLocation((s) => s.location);
  const choose = useLocation((s) => s.chooseRetailer);
  const retailers = useQuery({
    queryKey: queryKeys.retailers(location?.lat ?? 0, location?.lng ?? 0),
    queryFn: () => b2bApi.retailers(location!.lat, location!.lng),
    enabled: !!location,
  });
  if (retailers.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  const list = retailers.data ?? [];
  // b2border (0151): none delivers here: the business waitlist (Tell me when).
  if (retailers.isSuccess && list.length === 0) return <NotHereYet />;
  return (
    <div className="py-8">
      <h1 className="text-2xl font-bold">{word("sections.wholesaleShopsNearYou")}</h1>
      <p className="mt-1 text-sm text-muted">{word("sections.orderInBulkFor")}</p>
      {list.length === 0 ? (
        <p className="mt-6 rounded-xl bg-sunken p-4 text-sm">{word("sections.noB2bShopsDeliver")}</p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {list.map((r) => (
            <li key={r.id} className="rounded-card border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-xs text-muted">{r.address} · {km(r.distance_m)}</p>
                </div>
                {/* Offline while ordering is closed (launch event): people still browse the shop. */}
                {r.is_open ? null : <span className="rounded-full bg-danger-tint px-2 py-0.5 text-xs text-danger-ink">{word("sections.offline")}</span>}
              </div>
              {/* The shop's own pause or holiday: when it takes orders again (0095). */}
              {r.open_state === "closed_now" && r.reopens_at ? <p className="mt-1 text-xs font-semibold text-danger-ink">{reopenLabel(r.reopens_at)}</p> : null}
              <p className="mt-2 text-xs text-muted">
                {word("sections.minimumOrder")}{formatInr(r.min_order_amount)}{word("sections.delivery")}{r.delivery_fee ? formatInr(r.delivery_fee) : word("sections.free")}
                {r.free_delivery_above && r.delivery_fee ? word("sections.freeAbove", { free_delivery_above: formatInr(r.free_delivery_above) }) : ""} · {r.delivery_mode === "self" ? word("sections.deliveredByTheShop") : word("sections.deliveredByRationmart")}
              </p>
              <Button className="mt-3" size="sm" onClick={() => choose(r)}>{word("sections.shopHere")}</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
