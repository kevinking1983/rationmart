import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Rail } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { makeStyles } from "@/lib/theme";

import { initials } from "./BrandPromise";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    item: { alignItems: "center", gap: 6 },
    circle: { width: t.fs(60), height: t.fs(60), borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
    letters: { color: c.primaryInk, fontSize: t.fs(15), fontWeight: "900" },
    name: { fontSize: t.fs(11), fontWeight: "600", color: c.ink, textAlign: "center" },
  }),
);

/**
 * "Brands in <shelf>" (mockup screen 4): the brands this store stocks on the product's shelf, the
 * most products first (browse_products' own list). A brand opens a search for it. Hidden under three.
 */
export function BrandsInShelf({ storeId, categoryId, categoryName, current }: { storeId: string; categoryId: string; categoryName: string; current: string | null }) {
  const s = useStyles();
  const page = useQuery({
    queryKey: ["shelf-brands", storeId, categoryId],
    queryFn: () => catalogApi.browse(storeId, [categoryId], {}, 0, 1),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const brands = (page.data?.brands ?? []).filter((b) => b.name !== current).slice(0, 10);
  return (
    <Rail
      items={brands}
      min={3}
      head={{ title: word("product.brandsIn", { categoryName }), subtitle: word("product.stockedAtYourStore") }}
      itemWidth={72}
      keyOf={(b) => b.name}
      renderItem={(b) => (
        <Pressable onPress={() => router.push({ pathname: "/search", params: { q: b.name } })} style={s.item} accessibilityRole="button"
          accessibilityLabel={word("product.product2", { name: b.name, count: b.count, value: b.count === 1 ? "" : word("common.s") })}>
          <View style={s.circle}><Text style={s.letters}>{initials(b.name)}</Text></View>
          <Text style={s.name} numberOfLines={2}>{b.name}</Text>
        </Pressable>
      )}
    />
  );
}
