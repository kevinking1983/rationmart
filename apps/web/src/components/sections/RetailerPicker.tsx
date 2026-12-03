"use client";

import { reopenLabel } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { NotHereYet } from "@/components/b2b/NotHereYet";
import { Button, Spinner } from "@/components/ui";
import { b2bApi, queryKeys } from "@/lib/api";
import { useLocation } from "@/stores/location";
import { formatInr } from "@ration/shared";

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
      <h1 className="text-2xl font-bold">Wholesale shops near you</h1>
      <p className="mt-1 text-sm text-muted">Order in bulk for your shop, office or kitchen. A shop with its stock on RationMart accepts your order at once; others confirm stock first, and you pay after they confirm.</p>
      {list.length === 0 ? (
        <p className="mt-6 rounded-xl bg-sunken p-4 text-sm">No B2B shops deliver to this address yet.</p>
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
                {r.is_open ? null : <span className="rounded-full bg-danger-tint px-2 py-0.5 text-xs text-danger-ink">Offline</span>}
              </div>
              {/* The shop's own pause or holiday: when it takes orders again (0095). */}
              {r.open_state === "closed_now" && r.reopens_at ? <p className="mt-1 text-xs font-semibold text-danger-ink">{reopenLabel(r.reopens_at)}</p> : null}
              <p className="mt-2 text-xs text-muted">
                Minimum order {formatInr(r.min_order_amount)} · delivery {r.delivery_fee ? formatInr(r.delivery_fee) : "free"}
                {r.free_delivery_above && r.delivery_fee ? ` (free above ${formatInr(r.free_delivery_above)})` : ""} · {r.delivery_mode === "self" ? "delivered by the shop" : "delivered by RationMart"}
              </p>
              <Button className="mt-3" size="sm" onClick={() => choose(r)}>Shop here</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
