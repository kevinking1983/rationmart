import { createDishesApi, type CloseDish } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { selectionFeedback } from "@/lib/haptics";
import { supabase } from "@/lib/supabase";
import { makeStyles } from "@/lib/theme";
import { useCart } from "@/stores/cart";

import { dishNudge } from "./checkoutRules";
import { word } from "@ration/shared/src/words";

const dishes = createDishesApi(supabase);

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.cream, borderRadius: t.radius.tile, padding: 14, marginTop: 12 },
    photo: { width: t.fs(64), height: t.fs(64), borderRadius: 14, backgroundColor: c.card, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    add: { borderWidth: 1.5, borderColor: c.primaryInk, backgroundColor: c.card, borderRadius: 8, paddingHorizontal: 10, minHeight: t.touch - 8, justifyContent: "center" },
  }),
);

const listOf = (words: string[]) => (words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/**
 * "Making sambar? You're 2 items away" (the Cart mockup): a dish the customer is close to, from
 * what they buy (dishes_close_to, a fixed rule over the recipe book, not AI), with the one or two
 * items still missing from the cart. Add puts those in at the recipe's packs; nothing else changes.
 */
export function DishNudge({ storeId, cartIds }: { storeId: string; cartIds: string[] }) {
  const s = useStyles();
  const close = useQuery({ queryKey: ["dishes-close", storeId], queryFn: () => dishes.closeTo(storeId, 6), staleTime: 5 * 60_000, retry: false });
  const pick = close.data ? dishNudge<CloseDish>(close.data, cartIds) : null;
  const add = useMutation({
    mutationFn: async () => {
      if (!pick) return;
      const products = await catalogApi.byIds(storeId, pick.need.map((n) => n.product_id));
      const cart = useCart.getState();
      for (const n of pick.need) {
        const p = products.find((x) => x.id === n.product_id);
        if (!p || p.available <= 0) continue;
        // search build (0191): the dish this nudge offers is where these adds came from.
        cart.add(p, storeId, { from: "dish", dish: pick.dish.name });
        for (let i = 1; i < n.quantity; i++) useCart.getState().increment(p.id, { from: "dish", dish: pick.dish.name });
      }
    },
    onMutate: () => selectionFeedback(),
  });
  if (!pick) return null;
  const total = pick.need.reduce((n, x) => n + x.line_total, 0);
  const count = pick.need.length;
  return (
    <View style={s.box}>
      <View style={s.photo}>
        {pick.dish.photo_url ? <Image source={{ uri: pick.dish.photo_url }} style={{ width: "100%", height: "100%" }} contentFit="cover" accessibilityIgnoresInvertColors /> : <Typography variant="small" tone="gold">{word("common.dish")}</Typography>}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="body" weight="heavy">{word("common.making")}{pick.dish.name.toLowerCase()}{word("common.tonight")}</Typography>
        <Typography variant="caption" tone="muted">{listOf(pick.need.map((n) => n.label))} {count === 1 ? word("cart.goes") : word("cart.go")}{word("common.wellWithIt")}</Typography>
      </View>
      <Pressable onPress={() => add.mutate()} disabled={add.isPending} style={s.add} accessibilityRole="button" accessibilityLabel={word("common.addFor", { value: listOf(pick.need.map((n) => n.label)), total: formatInr(total) })}>
        <Typography variant="caption" weight="heavy" tone="primary">{word("common.add6")}{formatInr(total)}</Typography>
      </Pressable>
    </View>
  );
}
