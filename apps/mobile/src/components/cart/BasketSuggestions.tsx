import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { Typography, enough } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { makeStyles, useTheme } from "@/lib/theme";

import { MiniProduct } from "./MiniProduct";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, marginTop: 12 },
    grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4, marginTop: 10 },
  }),
);

/**
 * "Don't forget" (the Cart mockup): the customer's usual items that are due and items often bought
 * with what is in the cart (basket_suggestions, fixed rules), as a grid of small boxes, 3 across.
 * Nothing is added unless the customer taps ADD. Fewer than a full row: hidden.
 */
export function BasketSuggestions({ storeId, cartIds }: { storeId: string; cartIds: string[] }) {
  const s = useStyles();
  const { easyMode } = useTheme();
  const cols = easyMode ? 2 : 3;
  const key = [...cartIds].sort().join(",");
  const list = useQuery({
    queryKey: ["basket-suggestions", storeId, key],
    queryFn: async () => {
      const suggestions = await uspApi.basket(storeId, cartIds, 6);
      const products = await catalogApi.byIds(storeId, suggestions.map((x) => x.product_id));
      return suggestions
        .map((x) => products.find((p) => p.id === x.product_id))
        .filter((p): p is NonNullable<typeof p> => !!p && p.available > 0 && p.orderable !== false);
    },
    staleTime: 60_000,
    // Adding one changes the cart (and the question): keep the boxes on screen while it is asked again.
    placeholderData: keepPreviousData,
  });
  const items = list.data ?? [];
  if (!enough(items, cols)) return null;
  // Whole rows only, so the grid never ends with a hole.
  const shown = items.slice(0, items.length - (items.length % cols));
  return (
    <View style={s.box} accessibilityLabel={word("cart.donTForget")}>
      <Typography variant="heading" weight="heavy" accessibilityRole="header">{word("cart.donTForget")}</Typography>
      <Typography variant="caption" tone="muted">{word("cart.goesWellWithWhat")}</Typography>
      <View style={s.grid}>
        {shown.map((p) => (
          <View key={p.id} style={{ width: `${100 / cols}%`, padding: 4 }}>
            <MiniProduct product={p} />
          </View>
        ))}
      </View>
    </View>
  );
}
