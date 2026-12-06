import {
  areaTitle,
  kitchenGroups,
  perUnitPrice,
  topUpTotal,
  type BrandYouBuy,
  type Category,
  type CloseDish,
  type Combo,
  type HomeBrand,
  type HomePlace,
  type HomeProduct,
  type TopUpItem,
} from "@ration/api";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ProductCard } from "@/components/catalog/ProductCard";
import { ProductImage } from "@/components/catalog/ProductImage";
import { Button, Grid, Rail, SectionHead } from "@/components/ui";
import { makeStyles } from "@/lib/theme";

import { addProducts, useAdder } from "../addToCart";
import { Combos } from "../Combos";
import { DishesClose } from "../DishesClose";
import { BrandsRow } from "../ShopRows";
import { items as itemsWord, joinNames, rupees } from "../words";

import { openHomeLink } from "./links";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    groups: { flexDirection: "row", gap: 8, paddingHorizontal: 12 },
    group: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, padding: 8, gap: 6 },
    groupPhotos: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
    groupPhoto: { width: "47%", aspectRatio: 1, borderRadius: 8, overflow: "hidden", backgroundColor: c.sunken },
    groupLabel: { fontSize: t.fs(12), fontWeight: "800", color: c.ink },
    groupCount: { fontSize: t.fs(11), color: c.muted },
    topUp: { marginHorizontal: 12, marginTop: 10, backgroundColor: c.cream, borderRadius: t.radius.tile, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
    topUpTitle: { fontSize: t.fs(15), lineHeight: t.fs(20), fontWeight: "800", color: c.ink },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
    note: { fontSize: t.fs(11), fontWeight: "700", color: c.mintInk },
    line: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "700", color: c.mintInk, paddingHorizontal: 4, marginTop: 2 },
    still: { alignItems: "center", gap: 4 },
    stillPhoto: { width: 72, height: 72, borderRadius: t.radius.card, overflow: "hidden" },
    stillName: { fontSize: t.fs(10), lineHeight: t.fs(13), color: c.ink, textAlign: "center" },
    clear: { alignSelf: "flex-start", marginLeft: 16, marginTop: 6 },
    clearText: { fontSize: t.fs(12), fontWeight: "700", color: c.muted },
    cookTile: { marginHorizontal: 16, marginTop: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, padding: 14, gap: 2 },
    cookTitle: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
  }),
);

const seeAll = (place: HomePlace) => (place.link ? () => openHomeLink(place.link) : undefined);

/** A card with one line under it that its data backs (why it is popular, the price per kg). */
function CardWithLine({ product, line, tag }: { product: HomeProduct; line?: string | null; tag?: { label: string; tone?: "mint" | "gold" | "primary" } | null }) {
  const s = useStyles();
  return (
    <View>
      <ProductCard product={product} fill tag={tag} />
      {line ? <Text style={s.line} numberOfLines={1}>{line}</Text> : null}
    </View>
  );
}

/**
 * 6. Kitchen basics: the three groups (Monthly essentials, Fresh, Dairy), the customer's items that
 * are due in one tap, then ADD on each card.
 */
export function KitchenBasics({ place, topUp, categories }: { place: HomePlace<HomeProduct>; topUp: TopUpItem[]; categories: Category[] }) {
  const s = useStyles();
  const adder = useAdder();
  const groups = kitchenGroups(place.items, categories);
  const names = topUp.map((p) => p.name);
  return (
    <View>
      <SectionHead title={place.title ?? word("home.kitchenBasicsATap")} onAction={() => openHomeLink(place.link ?? "/row/kitchen")} />
      {groups.length ? (
        <View style={s.groups}>
          {groups.map((g) => (
            <Pressable key={g.label} onPress={() => openHomeLink(`/row/kitchen?group=${encodeURIComponent(g.label)}`)} style={({ pressed }) => [s.group, pressed && { opacity: 0.85 }]} accessibilityRole="link" accessibilityLabel={`${g.label}, ${itemsWord(g.items.length)}`}>
              <View style={s.groupPhotos}>
                {g.items.slice(0, 4).map((p) => (
                  <View key={p.id} style={s.groupPhoto}><ProductImage uri={p.images[0]} fill /></View>
                ))}
              </View>
              <Text style={s.groupLabel} numberOfLines={1}>{g.label}</Text>
              <Text style={s.groupCount}>{itemsWord(g.items.length)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {topUp.length ? (
        <View style={s.topUp}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.topUpTitle} numberOfLines={2}>{joinNames(names)}</Text>
            <Text style={s.sub}>{word("home.inOneTap2")}{rupees(topUpTotal(topUp))}</Text>
            {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
          </View>
          <Button title={word("common.addToCart")} size="sm" loading={adder.busy} onPress={() => void adder.run(() => addProducts(topUp, adder.source))} accessibilityHint={word("home.addsToYourCart", { names: joinNames(names, 6) })} />
        </View>
      ) : null}
      <Rail items={place.items.slice(0, 12)} min={1} keyOf={(p) => p.id} itemWidth={132} renderItem={(p) => <ProductCard product={p} fill />} />
    </View>
  );
}

/** A row of product cards with what each kind may truly say. */
export function ProductPlace({ place, area, section }: { place: HomePlace<HomeProduct>; area: string | null; section: string }) {
  const title = place.kind === "popular" ? areaTitle(place.title, area) : (place.title ?? "");
  const kind = place.kind;
  return (
    <Rail
      items={place.items}
      min={1}
      head={{ title, subtitle: place.subtitle ?? undefined, onAction: seeAll(place) }}
      keyOf={(p) => p.id}
      itemWidth={132}
      renderItem={(p) => {
        if (kind === "popular") return <CardWithLine product={p} line={p.reason} />;
        if (kind === "big_packs")
          return <CardWithLine product={p} line={perUnitPrice(p.price, p.unit_label, p.pack_g)} tag={section === "two_day" ? { label: word("common.n2Day"), tone: "mint" } : null} />;
        if (kind === "new") return <CardWithLine product={p} line={word("home.newThisWeek")} tag={{ label: word("home.new"), tone: "gold" }} />;
        if (kind === "deals")
          return (
            <CardWithLine
              product={p}
              // "Lowest in 30 days" only when the price history proves it (0118's flag).
              line={p.lowest_in_30_days ? word("home.lowestIn30Days") : null}
              tag={p.off_pct && p.off_pct > 0 ? { label: word("home.off", { off_pct: p.off_pct }), tone: "primary" } : null}
            />
          );
        if (kind === "still") return <CardWithLine product={p} line={word("home.inStock")} />;
        return <ProductCard product={p} fill />;
      }}
    />
  );
}

/** 10. Goes well together: the combos, Add all on each. */
export function CombosPlace({ place }: { place: HomePlace<Combo> }) {
  return <Combos combos={place.items} head={{ title: place.title ?? "", subtitle: place.subtitle ?? undefined, onAction: seeAll(place) }} />;
}

/** 10. The pairs under the combos: what goes with the latest buy ("Snacks people here pick together"). */
export function PairsPlace({ place }: { place: HomePlace<HomeProduct> }) {
  return (
    <Grid
      items={place.items}
      max={6}
      min={1}
      head={{ title: place.title ?? "", action: word("home.moreLikeThis"), onAction: seeAll(place) }}
      keyOf={(p) => p.id}
      renderItem={(p) => <ProductCard product={p} fill />}
    />
  );
}

/** 12. Still on the shelf: looked at lately, not bought, still in stock; Clear forgets them. */
export function StillPlace({ place, onClear }: { place: HomePlace<HomeProduct>; onClear: () => void }) {
  const s = useStyles();
  return (
    <View>
      <Rail
        items={place.items}
        min={1}
        head={{ title: place.title ?? "", subtitle: place.subtitle ?? undefined, onAction: seeAll(place) }}
        keyOf={(p) => p.id}
        itemWidth={76}
        renderItem={(p) => (
          <Pressable onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: p.slug } })} style={s.still} accessibilityRole="link" accessibilityLabel={word("home.open", { name: p.name })}>
            <View style={s.stillPhoto}><ProductImage uri={p.images[0]} fill /></View>
            <Text style={s.stillName} numberOfLines={2}>{p.name}</Text>
          </Pressable>
        )}
      />
      <Pressable onPress={onClear} hitSlop={10} style={s.clear} accessibilityRole="button" accessibilityLabel={word("home.clearTheThingsYou")}>
        <Text style={s.clearText}>{word("common.clear")}</Text>
      </Pressable>
    </View>
  );
}

/** 13. Cook tonight: the dishes the customer is closest to, and Cook tonight to pick any dish. */
export function CookPlace({ place }: { place: HomePlace<CloseDish> }) {
  const s = useStyles();
  return (
    <View>
      <DishesClose dishes={place.items} head={{ title: place.title ?? "", subtitle: place.subtitle ?? undefined }} />
      <Pressable onPress={() => router.push("/cook")} style={({ pressed }) => [s.cookTile, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={word("home.cookTonightPickA")}>
        <Text style={s.cookTitle}>{word("common.cookTonight")}</Text>
        <Text style={s.sub}>{word("home.pickADishGet")}</Text>
      </Pressable>
    </View>
  );
}

/** 18. Brands on the shelf: each brand opens its products. */
export function BrandsPlace({ place }: { place: HomePlace<HomeBrand> }) {
  const brands: BrandYouBuy[] = place.items.map((b) => ({ ...b, orders: 0 }) as BrandYouBuy);
  return (
    <BrandsRow
      brands={brands}
      head={{ title: place.title ?? "", onAction: seeAll(place) }}
      onBrand={(b) => router.push({ pathname: "/search", params: { q: b.name } })}
    />
  );
}
