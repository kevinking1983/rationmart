import { hasSizes, trendingTitle, type BrandYouBuy, type FreshItem, type TrendingItem } from "@ration/api";
import { formatInr } from "@ration/shared";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { AddButton } from "@/components/catalog/AddButton";
import { ProductImage } from "@/components/catalog/ProductImage";
import { SizesAddButton } from "@/components/catalog/Sizes";
import { EmptyHidden, Grid, Rail, SectionHead } from "@/components/ui";
import type { Product } from "@/lib/api/catalog";
import { makeStyles } from "@/lib/theme";

import { freshWords } from "./words";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    // Fresh: a mint band across the page.
    band: { marginTop: 26, backgroundColor: c.mint, paddingBottom: 16 },
    freshTile: { alignItems: "center", gap: 4 },
    freshPhoto: { width: "100%", aspectRatio: 1, borderRadius: t.radius.box, backgroundColor: c.card, overflow: "hidden" },
    freshName: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "700", color: c.ink, textAlign: "center" },
    freshWhen: { fontSize: t.fs(10), lineHeight: t.fs(13), fontWeight: "600", color: c.mintInk, textAlign: "center" },
    // Trending: small cards with why.
    trend: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.card, padding: 8, gap: 4 },
    trendPhoto: { height: 84, borderRadius: 10, overflow: "hidden" },
    trendName: { fontSize: t.fs(12), lineHeight: t.fs(15), fontWeight: "600", color: c.ink, minHeight: t.fs(30) },
    trendWhy: { fontSize: t.fs(10), lineHeight: t.fs(13), fontWeight: "700", color: c.mintInk },
    trendFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, marginTop: 2 },
    price: { fontSize: t.fs(13), fontWeight: "800", color: c.ink },
    // Brands.
    brand: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.card, padding: 10, alignItems: "center", gap: 6 },
    logo: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.mint, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    initials: { fontSize: t.fs(12), fontWeight: "800", color: c.primaryInk },
    brandName: { fontSize: t.fs(12), fontWeight: "700", color: c.ink, textAlign: "center" },
    brandPhotos: { flexDirection: "row", gap: 4 },
    brandPhoto: { width: 40, height: 40, borderRadius: 8, overflow: "hidden" },
    // Recently viewed.
    recent: { alignItems: "center", gap: 4 },
    recentPhoto: { width: 72, height: 72, borderRadius: t.radius.card, overflow: "hidden" },
    recentName: { fontSize: t.fs(10), lineHeight: t.fs(13), color: c.ink, textAlign: "center" },
  }),
);

const openProduct = (slug: string) => router.push({ pathname: "/product/[slug]", params: { slug } });


/** Fresh today: a mint band of four, each with the one line its data backs. */
export function FreshRow({ items, onShopFresh }: { items: FreshItem[]; onShopFresh?: () => void }) {
  const s = useStyles();
  return (
    <EmptyHidden items={items} min={4}>
      <View style={s.band}>
        <SectionHead title={word("home.freshToday")} subtitle={word("home.freshPicksEachWith")} action={word("home.shopFresh")} onAction={onShopFresh} first />
        <Grid
          items={items}
          columns={4}
          min={4}
          max={8}
          keyOf={(f) => f.id}
          renderItem={(f) => {
            const when = freshWords(f);
            return (
              <Pressable onPress={() => openProduct(f.slug)} style={s.freshTile} accessibilityRole="button" accessibilityLabel={`${f.name}${when ? `, ${when}` : ""}`}>
                <View style={s.freshPhoto}><ProductImage uri={f.images[0]} fill /></View>
                <Text style={s.freshName} numberOfLines={2}>{f.name}</Text>
                {when ? <Text style={s.freshWhen} numberOfLines={1}>{when}</Text> : null}
              </Pressable>
            );
          }}
        />
      </View>
    </EmptyHidden>
  );
}

function AddFor({ product }: { product: Product }) {
  return hasSizes(product) ? <SizesAddButton product={product} compact /> : <AddButton product={product} compact />;
}

/** Trending in <area>: what is ordered more here this week, each with its reason. */
export function TrendingRow({ items, area }: { items: TrendingItem[]; area: string | null }) {
  const s = useStyles();
  return (
    <Rail
      items={items}
      head={{ title: trendingTitle(area), subtitle: word("home.orderedMoreThisWeek") }}
      keyOf={(p) => p.id}
      itemWidth={124}
      renderItem={(p) => (
        <Pressable onPress={() => openProduct(p.slug)} style={s.trend} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.unit_label}, ${formatInr(p.price)}. ${p.reason}`}>
          <View style={s.trendPhoto}><ProductImage uri={p.images[0]} fill /></View>
          <Text style={s.trendName} numberOfLines={2}>{p.name}</Text>
          <Text style={s.trendWhy} numberOfLines={1}>{p.reason}</Text>
          <View style={s.trendFoot}>
            <Text style={s.price}>{formatInr(hasSizes(p) ? (p.from_price ?? p.price) : p.price)}</Text>
            <AddFor product={p} />
          </View>
        </Pressable>
      )}
    />
  );
}

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** Brands you buy: the brand and two of its products here. */
export function BrandsRow({ brands, head, onBrand }: {
  brands: BrandYouBuy[];
  // home build (0148): Home's "Brands on the shelf." passes its words, See all and a link per brand.
  head?: { title: string; onAction?: () => void };
  onBrand?: (b: BrandYouBuy) => void;
}) {
  const s = useStyles();
  return (
    <Grid
      items={brands}
      max={6}
      min={head ? 2 : undefined}
      head={head ?? { title: word("home.yourBrands") }}
      keyOf={(b) => b.id}
      renderItem={(b) => (
        <View style={s.brand}>
          <Pressable onPress={onBrand ? () => onBrand(b) : undefined} disabled={!onBrand} style={s.logo} accessibilityRole={onBrand ? "link" : undefined} accessibilityLabel={onBrand ? word("home.seeItsProducts", { name: b.name }) : undefined}>
            {b.logo_url ? <Image source={{ uri: b.logo_url }} style={StyleSheet.absoluteFill} contentFit="contain" /> : <Text style={s.initials}>{initialsOf(b.name)}</Text>}
          </Pressable>
          <Text style={s.brandName} numberOfLines={1}>{b.name}</Text>
          <View style={s.brandPhotos}>
            {b.products.slice(0, 2).map((p) => (
              <Pressable key={p.id} onPress={() => openProduct(p.slug)} style={s.brandPhoto} accessibilityRole="button" accessibilityLabel={word("home.open", { name: p.name })}>
                <ProductImage uri={p.images[0]} size={40} />
              </Pressable>
            ))}
          </View>
        </View>
      )}
    />
  );
}

/** Recently viewed: small photos to go back to; Clear forgets them. */
export function RecentRow({ items, onClear }: { items: Product[]; onClear: () => void }) {
  const s = useStyles();
  return (
    <Rail
      items={items}
      head={{ title: word("common.recentlyViewed"), action: word("common.clear"), onAction: onClear }}
      keyOf={(p) => p.id}
      itemWidth={76}
      renderItem={(p) => (
        <Pressable onPress={() => openProduct(p.slug)} style={s.recent} accessibilityRole="button" accessibilityLabel={word("home.open", { name: p.name })}>
          <View style={s.recentPhoto}><ProductImage uri={p.images[0]} fill /></View>
          <Text style={s.recentName} numberOfLines={2}>{p.name}</Text>
        </Pressable>
      )}
    />
  );
}
