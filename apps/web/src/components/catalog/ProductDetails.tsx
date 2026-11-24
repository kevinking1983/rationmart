"use client";

import { looseDetailsLine, productDetailRows } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { catalogApi } from "@/lib/api";

/**
 * "Product details" (point 79): for a branded or supplier-packed item, what its pack says
 * (manufacturer or packer and address, country of origin, net quantity, best before, customer
 * care); for a loose item, how it is packed, with the store's FSSAI number.
 */
export function ProductDetailsBlock({ storeId, productId }: { storeId: string; productId: string }) {
  const details = useQuery({ queryKey: ["product-details", storeId, productId], queryFn: () => catalogApi.details(storeId, productId), staleTime: 10 * 60_000 });
  const d = details.data;
  if (!d || !d.kind) return null;
  if (d.kind === "loose") {
    return (
      <section className="mt-6">
        <h2 className="font-semibold">Product details</h2>
        <p className="mt-1 text-sm text-muted">{looseDetailsLine(d)}</p>
        {d.basin_best_before ? <p className="mt-1 text-sm text-muted">Best before {new Date(d.basin_best_before).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</p> : null}
      </section>
    );
  }
  const rows = productDetailRows(d);
  if (rows.length <= 1) return null;
  return (
    <section className="mt-6">
      <h2 className="font-semibold">Product details</h2>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}
