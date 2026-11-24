"use client";

import { useQuery } from "@tanstack/react-query";

import { catalogApi } from "@/lib/api";

import { ProductCard, useLocalNames } from "./ProductCard";

/** "Similar items": the same shelf and size at this store (AI suggestions come later). Hidden when there are none. */
export function SimilarItems({ storeId, productId }: { storeId: string; productId: string }) {
  const similar = useQuery({ queryKey: ["similar", storeId, productId], queryFn: () => catalogApi.similar(storeId, productId), staleTime: 5 * 60_000 });
  const list = similar.data ?? [];
  const names = useLocalNames(list.map((p) => p.id));
  if (!list.length) return null;
  return (
    <section aria-labelledby="similar-items" className="mt-4">
      <h2 id="similar-items" className="mb-3 text-lg font-bold">Similar items</h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {list.map((p) => <div key={p.id} className="w-44 shrink-0"><ProductCard product={p} localName={names[p.id]} /></div>)}
      </div>
    </section>
  );
}
