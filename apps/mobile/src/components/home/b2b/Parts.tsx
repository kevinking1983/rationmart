import {
  INVOICE_BANNER,
  INVOICE_SAMPLE_PARTS,
  STANDING_NONE,
  businessKitchenGroups,
  oneTapTotal,
  perUnitPrice,
  standingCardLines,
  standingClosesWords,
  standingEyebrow,
  type BusinessProduct,
  type BusinessStandingCard,
  type Category,
  type HomePlace,
  type HomeProduct,
} from "@ration/api";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ProductCard } from "@/components/catalog/ProductCard";
import { ProductImage } from "@/components/catalog/ProductImage";
import { Button, Rail, SectionHead, Sheet } from "@/components/ui";
import { b2bOrdersApi, dateWords } from "@/lib/api/b2b";
import { openWithLogin } from "@/lib/login";
import { makeStyles } from "@/lib/theme";

import { addProducts, useAdder } from "../addToCart";
import { HOME_KEY } from "../data";
import { openHomeLink } from "../next/links";
import { items as itemsWord, rupees } from "../words";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    // 2. The standing order card.
    standing: { marginHorizontal: 12, marginTop: 14, borderRadius: t.radius.tile, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, padding: 14, gap: 6 },
    eyebrow: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.9, color: c.goldInk },
    date: { fontSize: t.fs(18), lineHeight: t.fs(23), fontWeight: "900", color: c.ink },
    line: { fontSize: t.fs(13), lineHeight: t.fs(18), color: c.muted },
    amount: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    closes: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.mintInk, fontWeight: "700" },
    actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 },
    link: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk },
    note: { fontSize: t.fs(12), fontWeight: "700", color: c.mintInk },
    // 7. Kitchen basics.
    groups: { flexDirection: "row", gap: 8, paddingHorizontal: 12 },
    group: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, padding: 8, gap: 6 },
    groupPhotos: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
    groupPhoto: { width: "47%", aspectRatio: 1, borderRadius: 8, overflow: "hidden", backgroundColor: c.sunken },
    groupLabel: { fontSize: t.fs(12), fontWeight: "800", color: c.ink },
    groupCount: { fontSize: t.fs(11), color: c.muted },
    oneTap: { marginHorizontal: 12, marginTop: 10, backgroundColor: c.cream, borderRadius: t.radius.tile, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
    oneTapTitle: { fontSize: t.fs(15), lineHeight: t.fs(20), fontWeight: "800", color: c.ink },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
    cardLine: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "700", color: c.mintInk, paddingHorizontal: 4, marginTop: 2 },
    // 10 and 14. The banners.
    banner: { marginHorizontal: 12, marginTop: 26, borderRadius: t.radius.tile + 2, padding: 16, gap: 4 },
    cream: { backgroundColor: c.cream },
    deep: { backgroundColor: c.primaryDark },
    bannerEyebrowDeep: { color: c.goldOnGreen },
    title: { fontSize: t.fs(19), lineHeight: t.fs(24), fontWeight: "900", color: c.ink },
    titleDeep: { color: c.onPrimary },
    body: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted },
    foot: { flexDirection: "row", marginTop: 10 },
    part: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line, gap: 2 },
    partLabel: { fontSize: t.fs(13), fontWeight: "800", color: c.ink },
    partValue: { fontSize: t.fs(13), lineHeight: t.fs(18), color: c.muted },
  }),
);

/**
 * 2. The standing order card: the next date still open to changes, its time, items and amount at today's prices;
 * Change, Skip this one (Undo right after) and See the week. With none yet: "The week's stock, on the same day every
 * week." and Set one up.
 */
export function StandingCard({ standing, show }: { standing: BusinessStandingCard | null; show: boolean }) {
  const s = useStyles();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<{ id: string; date: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!show) return null;

  const skip = async (id: string, date: string, on: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      await b2bOrdersApi.standingSkip(id, date, on);
      setSkipped(on ? { id, date } : null);
      await qc.invalidateQueries({ queryKey: [HOME_KEY, "b2b-business"] });
      void qc.invalidateQueries({ queryKey: ["standing"] });
    } catch {
      setProblem(word("home.couldNotChangeIt"));
    } finally {
      setBusy(false);
    }
  };

  const undo = skipped ? (
    <View style={s.actions}>
      <Text style={s.note} accessibilityLiveRegion="polite">{dateWords(skipped.date)}{word("home.skipped")}</Text>
      <Button title={word("home.undo")} variant="ghost" size="sm" loading={busy} onPress={() => void skip(skipped.id, skipped.date, false)} />
    </View>
  ) : null;

  if (!standing) {
    return (
      <View style={s.standing}>
        <Text style={s.eyebrow}>{word("home.standingOrder")}</Text>
        <Text style={s.date}>{STANDING_NONE}</Text>
        {undo}
        <View style={s.actions}>
          <Button title={word("home.setOneUp")} size="sm" onPress={() => openWithLogin("/account/standing-setup", "Log in to set up a standing order.")} />
        </View>
      </View>
    );
  }
  const w = standingCardLines(standing);
  return (
    <View style={s.standing} accessible={false}>
      <Text style={s.eyebrow}>{standingEyebrow(standing)}</Text>
      <Text style={s.date} accessibilityRole="header">{w.date}</Text>
      <Text style={s.line}>{w.line}</Text>
      <Text style={s.amount}>{w.amount}</Text>
      <Text style={s.closes}>{standingClosesWords(standing.closes_at)}</Text>
      {undo}
      {problem ? <Text style={s.note} accessibilityLiveRegion="polite">{problem}</Text> : null}
      <View style={s.actions}>
        <Button title={word("common.change")} size="sm" onPress={() => router.push({ pathname: "/account/standing-setup", params: { id: standing.id } })} />
        <Button title={word("home.skipThisOne")} variant="secondary" size="sm" loading={busy && !skipped} onPress={() => void skip(standing.id, standing.date, true)} accessibilityHint={word("home.skipsTheOrderOn", { date: w.date })} />
        <Pressable onPress={() => router.push("/account/standing")} hitSlop={10} accessibilityRole="link" accessibilityLabel={word("home.seeTheWeek")}>
          <Text style={s.link}>{word("common.seeTheWeek")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** A card with one line its data backs (why it is popular, the price per kg, new this week). */
function CardWithLine({ product, line, tag }: { product: HomeProduct; line?: string | null; tag?: { label: string; tone?: "mint" | "gold" | "primary" } | null }) {
  const s = useStyles();
  return (
    <View>
      <ProductCard product={product} fill tag={tag} />
      {line ? <Text style={s.cardLine} numberOfLines={1}>{line}</Text> : null}
    </View>
  );
}

/** The line a Business row's card may truly say. */
export function BusinessCardLine({ kind, product }: { kind: string; product: HomeProduct }) {
  if (kind === "popular") return <CardWithLine product={product} line={product.reason} />;
  if (kind === "bulk") return <CardWithLine product={product} line={perUnitPrice(product.price, product.unit_label, product.pack_g)} />;
  if (kind === "new") return <CardWithLine product={product} line={word("home.newThisWeek")} tag={{ label: word("home.new"), tone: "gold" }} />;
  if (kind === "deals")
    return (
      <CardWithLine
        product={product}
        // "Lowest in 30 days" only when the price history proves it (0118's flag).
        line={product.lowest_in_30_days ? word("home.lowestIn30Days") : null}
        tag={product.off_pct && product.off_pct > 0 ? { label: word("home.off", { off_pct: product.off_pct }), tone: "primary" } : null}
      />
    );
  return <ProductCard product={product} fill />;
}

/** 8, 9, 11, 12. A Business row of cards (the title already in the business's words). */
export function BusinessRow({ place }: { place: HomePlace<HomeProduct> }) {
  return (
    <Rail
      items={place.items}
      min={1}
      head={{ title: place.title ?? "", subtitle: place.subtitle ?? undefined, onAction: place.link ? () => openHomeLink(place.link) : undefined }}
      keyOf={(p) => p.id}
      itemWidth={132}
      renderItem={(p) => <BusinessCardLine kind={place.kind} product={p} />}
    />
  );
}

/**
 * 7. "Kitchen basics, a tap away.": the business's Buy again from Business orders only (or its type's staples before
 * its first order), three groups, the items due in one tap with Add to cart at their usual quantities, quick ADD.
 */
export function BusinessKitchen({ place, oneTap, categories }: { place: HomePlace<BusinessProduct>; oneTap: HomePlace<BusinessProduct> | null; categories: Category[] }) {
  const s = useStyles();
  const adder = useAdder();
  const groups = businessKitchenGroups(place.items, categories);
  const tap = oneTap?.items ?? [];
  return (
    <View>
      <SectionHead title={place.title ?? word("home.kitchenBasicsATap")} subtitle={place.subtitle ?? undefined} onAction={() => openHomeLink(place.link ?? "/row/kitchen")} />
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
      {tap.length >= 2 && oneTap ? (
        <View style={s.oneTap}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.oneTapTitle} numberOfLines={2}>{oneTap.title}</Text>
            <Text style={s.sub}>{oneTap.subtitle ?? word("home.inOneTap")} · {rupees(oneTapTotal(tap))}</Text>
            {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
          </View>
          <Button
            title={word("common.addToCart")}
            size="sm"
            loading={adder.busy}
            onPress={() => void adder.run(() => addProducts(tap.map((p) => ({ ...p, quantity: Math.max(1, p.quantity ?? 1) })), adder.source))}
            accessibilityHint={word("home.addsToYourCart2", { value: oneTap.title ?? word("home.theseItems") })}
          />
        </View>
      ) : null}
      <Rail items={place.items.slice(0, 12)} min={1} keyOf={(p) => p.id} itemWidth={132} renderItem={(p) => <ProductCard product={p} fill />} />
    </View>
  );
}

/** 10. "A tax invoice with every order." See a sample shows what each invoice holds. */
export function InvoiceBanner() {
  const s = useStyles();
  const [open, setOpen] = useState(false);
  return (
    <View style={[s.banner, s.cream]}>
      <Text style={s.eyebrow}>{INVOICE_BANNER.eyebrow}</Text>
      <Text style={s.title}>{INVOICE_BANNER.title}</Text>
      <Text style={s.body}>{INVOICE_BANNER.line}</Text>
      <View style={s.foot}>
        <Button title={word("home.seeASample")} variant="secondary" size="sm" onPress={() => setOpen(true)} />
      </View>
      <Sheet visible={open} onClose={() => setOpen(false)} title={word("home.whatATaxInvoice")} subtitle={word("home.thePdfOnEach")}>
        {INVOICE_SAMPLE_PARTS.map((p) => (
          <View key={p.label} style={s.part} accessible accessibilityLabel={`${p.label}. ${p.value}`}>
            <Text style={s.partLabel}>{p.label}</Text>
            <Text style={s.partValue}>{p.value}</Text>
          </View>
        ))}
      </Sheet>
    </View>
  );
}

/** 14. "Til, jaggery and oil tins for festival orders." while a festival is near; See the list. */
export function FestivalBanner({ title, eyebrow, link }: { title: string | null | undefined; eyebrow: string | null | undefined; link: string | null | undefined }) {
  const s = useStyles();
  if (!title) return null;
  return (
    <View style={[s.banner, s.deep]}>
      {eyebrow ? <Text style={[s.eyebrow, s.bannerEyebrowDeep]} numberOfLines={1}>{eyebrow.toUpperCase()}</Text> : null}
      <Text style={[s.title, s.titleDeep]} numberOfLines={3}>{title}</Text>
      {link ? (
        <View style={s.foot}>
          <Button title={word("home.seeTheList")} variant="accent" size="sm" onPress={() => openHomeLink(link)} />
        </View>
      ) : null}
    </View>
  );
}
