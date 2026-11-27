import { buyAgainInStock } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";

import { ProductCard } from "@/components/catalog/ProductCard";
import { Rail } from "@/components/ui";
import { buyAgainApi } from "@/lib/api/buyAgain";
import { useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

/**
 * "Buy again": what the customer ordered before, in stock at their store today, most ordered first
 * (the order the list already has). Fewer than three: no row (never a lonely card).
 */
export function BuyAgainRail() {
  const { fs } = useTheme();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const store = useLocation((s) => s.store);
  const items = useQuery({
    queryKey: ["buy-again", userId, store?.id ?? "none"],
    queryFn: () => buyAgainApi.list(store?.id ?? null),
    enabled: !!userId && !!store,
    staleTime: 5 * 60_000,
  });
  const products = (items.data ?? []).filter(buyAgainInStock).map((i) => i.product!).slice(0, 12);
  return (
    <Rail
      items={products}
      head={{ title: "Buy again", subtitle: "Your regulars, one tap away", onAction: () => router.push("/buy-again") }}
      keyOf={(p) => p.id}
      itemWidth={fs(132)}
      renderItem={(p) => <ProductCard product={p} fill tag={{ label: "Your regular", tone: "mint" }} />}
    />
  );
}
