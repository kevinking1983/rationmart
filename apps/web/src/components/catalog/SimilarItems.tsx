"use client";

import { useQuery } from "@tanstack/react-query";

import { catalogApi } from "@/lib/api";

import { Rail } from "@/components/ui";

import { ProductCard, useLocalNames } from "./ProductCard";
import { word } from "@ration/shared/src/words";

/** "Similar items": the same shelf and size at this store. Hidden with fewer than two (never one lonely card). */
export function SimilarItems({ storeId, productId }: { storeId: string; productId: string }) {
  const similar = useQuery({ queryKey: ["similar", storeId, productId], queryFn: () => catalogApi.similar(storeId, productId), staleTime: 5 * 60_000 });
  const list = similar.data ?? [];
  const names = useLocalNames(list.map((p) => p.id));
  return <Rail items={list} min={2} head={{ title: word("catalog.similarItems") }} itemClass="w-36" keyOf={(p) => p.id} render={(p) => <ProductCard product={p} localName={names[p.id]} />} />;
}
