import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { makeStyles, useTheme } from "@/lib/theme";
import type { CartLine } from "@/stores/cart";
import { useCatalogSource } from "@/stores/location";

import { replacementPicks } from "./checkoutRules";
import { MiniProduct } from "./MiniProduct";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles(() =>
  StyleSheet.create({
    wrap: { gap: 8, paddingBottom: 10 },
    row: { gap: 8, paddingRight: 4 },
  }),
);

/**
 * Under a sold-out line (the Cart mockup; no single "Swap for X"): a row of small boxes with its
 * other sizes and similar items here, each with ADD. The customer picks one, several or none, and
 * removes the sold-out line themselves. Nothing to offer: no row at all.
 */
export function Replacements({ line }: { line: CartLine }) {
  const s = useStyles();
  const { fs } = useTheme();
  const source = useCatalogSource();
  const picks = useQuery({
    queryKey: ["cart-replacements", source, line.productId, line.slug],
    queryFn: async () => {
      const [similar, product] = await Promise.all([
        catalogApi.similar(source!, line.productId, 8).catch(() => []),
        line.slug ? catalogApi.product(source!, line.slug).catch(() => null) : Promise.resolve(null),
      ]);
      return replacementPicks(line.productId, product?.sizes ?? [], similar, 6);
    },
    enabled: !!source,
    staleTime: 60_000,
  });
  // Never empty: nothing to offer, no title either.
  if (!picks.data?.length) return null;
  return (
    <View style={s.wrap} accessibilityLabel={word("cart.replacementsFor", { name: line.name })}>
      <Typography variant="caption" weight="heavy">{word("common.pickAReplacementOr")}</Typography>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {picks.data.map((p) => <MiniProduct key={p.id} product={p} width={fs(104)} />)}
      </ScrollView>
    </View>
  );
}
