"use client";

import { looseDetailsLine, productDetailRows } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { catalogApi } from "@/lib/api";
import { word } from "@ration/shared/src/words";

/**
 * "Product details" (point 79; 0109, the details the law requires): for a branded or supplier-packed
 * item, what its pack says (manufacturer, packer, importer or marketer and address, country of origin,
 * net quantity, best before, consumer care); for a loose or unbranded item, "Packed by RationMart"
 * with the store's address, its best before and the store's FSSAI number.
 */
export function ProductDetailsBlock({ storeId, productId }: { storeId: string; productId: string }) {
  const details = useQuery({ queryKey: ["product-details", storeId, productId], queryFn: () => catalogApi.details(storeId, productId), staleTime: 10 * 60_000 });
  const d = details.data;
  if (!d || !d.kind) return null;
  const basin = d.kind === "loose" && d.basin_best_before
    ? new Date(d.basin_best_before).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
    : null;
  const rows = productDetailRows(d, basin);
  if (d.kind === "packed" && rows.length <= 1) return null;
  return (
    <section className="mt-6">
      <h2 className="font-semibold">{word("common.productDetails")}</h2>
      {d.kind === "loose" ? <p className="mt-1 text-sm text-muted">{looseDetailsLine(d)}</p> : null}
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}
