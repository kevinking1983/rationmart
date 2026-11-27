import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";

import { ProductCard } from "@/components/catalog/ProductCard";
import { Rail } from "@/components/ui";
import { catalogApi, type Category } from "@/lib/api/catalog";
import { useLocalNames } from "@/lib/api/usp";
import { queryKeys } from "@/lib/query";

/** Horizontal product rail for one shelf; hides itself (title too) with fewer than three products. */
export function ShelfRail({ storeId, shelf, parent, size = 10 }: { storeId: string; shelf: Category; parent?: Category; size?: number }) {
  const products = useQuery({ queryKey: queryKeys.products(storeId, `shelf:${shelf.id}`), queryFn: () => catalogApi.products(storeId, [shelf.id], size), enabled: !!storeId });
  const names = useLocalNames((products.data ?? []).map((p) => p.id));
  return (
    <Rail
      items={products.data}
      head={{
        title: shelf.name,
        onAction: () => router.push({ pathname: "/category/[slug]", params: parent ? { slug: parent.slug, sub: shelf.slug } : { slug: shelf.slug } }),
      }}
      keyOf={(p) => p.id}
      renderItem={(p) => <ProductCard product={p} localName={names[p.id]} />}
    />
  );
}
