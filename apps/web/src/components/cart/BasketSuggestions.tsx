"use client";

import { useQuery } from "@tanstack/react-query";

import { AddButton, ProductImage } from "@/components/catalog/ProductCard";
import { catalogApi, uspApi } from "@/lib/api";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

/**
 * Goes well with your cart (was "Complete your basket"): kitchen basics and items often bought with
 * what is in the cart. Fixed rules; nothing is added unless the customer taps Add. notify build
 * (0143): the line under each talks about the food, never the person's habits (design guide
 * section 8), so the database's "You buy this about every ... days" is not shown.
 */
export function BasketSuggestions({ storeId, cartIds }: { storeId: string; cartIds: string[] }) {
  const key = [...cartIds].sort().join(",");
  const list = useQuery({
    queryKey: ["basket-suggestions", storeId, key],
    queryFn: async () => {
      const suggestions = await uspApi.basket(storeId, cartIds, 6);
      const products = await catalogApi.byIds(storeId, suggestions.map((s) => s.product_id));
      return suggestions.map((s) => ({ ...s, product: products.find((p) => p.id === s.product_id) })).filter((s) => s.product && s.product.available > 0);
    },
    staleTime: 60_000,
  });
  if (!list.data?.length) return null;
  return (
    <section className="border-t border-line px-4 py-3" aria-label={word("common.goesWellWithYour")}>
      <h3 className="text-body font-bold">{word("common.goesWellWithYour")}</h3>
      <ul className="mt-2 space-y-2">
        {list.data.map((s) => (
          <li key={s.product_id} className="flex items-center gap-3">
            <ProductImage uri={s.product!.images[0]} alt={s.product!.name} size={44} />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-1 text-body font-medium">{s.product!.name} <span className="text-caption text-muted">· {s.product!.unit_label}</span></p>
              <p className="line-clamp-1 text-caption text-muted">{s.kind === "together" ? s.reason : word("common.aKitchenBasic")}</p>
            </div>
            <span className="text-body font-semibold">{formatInr(s.product!.price)}</span>
            <AddButton product={s.product!} compact />
          </li>
        ))}
      </ul>
    </section>
  );
}
