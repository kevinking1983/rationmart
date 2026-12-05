import Ionicons from "@expo/vector-icons/Ionicons";
import { productDetailRows, unitPriceText, type Freshness, type ProductDetails } from "@ration/api";
import { brandMark, formatInr } from "@ration/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { AddButton } from "@/components/catalog/AddButton";
import { ProductImage } from "@/components/catalog/ProductImage";
import { Sheet, Typography } from "@/components/ui";
import type { Product } from "@/lib/api/catalog";
import { useCompany } from "@/lib/api/company";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    head: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    glance: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { width: "31%", flexGrow: 1, borderRadius: t.radius.button, backgroundColor: c.sunken, paddingHorizontal: 10, paddingVertical: 8 },
    chipLabel: { fontSize: t.fs(10), color: c.muted },
    chipValue: { fontSize: t.fs(13), fontWeight: "800", color: c.ink },
    group: { borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, overflow: "hidden" },
    groupHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, minHeight: t.touch + 8 },
    groupTitle: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    row: { flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.lineSoft },
    key: { width: "38%", fontSize: t.fs(12), color: c.muted, fontWeight: "600" },
    value: { flex: 1, fontSize: t.fs(12), lineHeight: t.fs(17), color: c.ink },
    para: { paddingHorizontal: 14, paddingBottom: 14, fontSize: t.fs(13), lineHeight: t.fs(19), color: c.ink },
    ask: { borderRadius: t.radius.box, backgroundColor: c.primaryDark, padding: 16, gap: 4 },
    askTitle: { color: c.onPrimary, fontSize: t.fs(15), fontWeight: "800" },
    askLine: { color: c.onPrimaryMuted, fontSize: t.fs(12), lineHeight: t.fs(17) },
    askLink: { color: c.onPrimary, fontSize: t.fs(12), fontWeight: "800", textDecorationLine: "underline" },
    foot: { flexDirection: "row", alignItems: "center", gap: 12 },
  }),
);

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [open, setOpen] = useState(true);
  return (
    <View style={s.group}>
      <Pressable onPress={() => setOpen(!open)} style={s.groupHead} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title}>
        <Text style={s.groupTitle} accessibilityRole="header">{title}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={c.ink} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  const s = useStyles();
  return (
    <>
      {rows.map(([k, v]) => (
        <View key={k} style={s.row} accessible accessibilityLabel={`${k}: ${v}`}>
          <Text style={s.key}>{k}</Text>
          <Text style={s.value}>{v}</Text>
        </View>
      ))}
    </>
  );
}

/**
 * "All details" (mockup screen 4b): at a glance, about the product, the details from the pack
 * (net quantity, best before, maker, address, customer care, country of origin, FSSAI for a loose
 * item), our promise and who sells it. Only rows with data: nothing is filled in for show
 * (nutrition and ingredients join once the catalogue carries them from the pack).
 */
export function AllDetails({ visible, onClose, product, size, details, fresh, voiceOn }: {
  visible: boolean;
  onClose: () => void;
  product: Product;
  size: Product;
  details: ProductDetails | null | undefined;
  fresh: Freshness | null | undefined;
  /** The shopping assistant is open to this customer (else "Questions?" points to help). */
  voiceOn: boolean;
}) {
  const s = useStyles();
  const company = useCompany();
  const basin = details?.kind === "loose" && details.basin_best_before
    ? new Date(details.basin_best_before).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
    : null;
  const per = unitPriceText(size.price, size.unit_label);
  const glance: [string, string][] = [
    ["Net quantity", details?.net_quantity || size.unit_label],
    ...(details?.best_before ? [["Best before", details.best_before] as [string, string]] : []),
    ...(product.is_veg != null ? [["Type", product.is_veg ? "Veg" : "Non-veg"] as [string, string]] : []),
    ...(per ? [["Price", per.replace(" per ", "/")] as [string, string]] : []),
    ...(details?.country_of_origin ? [["Made in", details.country_of_origin] as [string, string]] : []),
  ];
  const detailRows: [string, string][] = [
    ...(details?.kind ? productDetailRows(details, basin) : []),
    ...(details?.kind === "loose" && details.store_fssai ? [["FSSAI licence", details.store_fssai] as [string, string]] : []),
    ...(product.is_veg != null ? [["Diet", product.is_veg ? "Vegetarian" : "Non-vegetarian"] as [string, string]] : []),
  ];
  const promise: [string, string][] = [
    ...(fresh ? [["Fresh promise", `At least ${fresh.days} day${fresh.days === 1 ? "" : "s"} before its expiry date when it reaches you. Not right? Report it from your order.`] as [string, string]] : []),
    ["Good to know", "We keep these details true to the pack. If the pack you receive differs, the pack is right."],
  ];
  const sellerFssai = company.fssai ?? (company.fssaiApplied ? "Applied for; the number appears here once issued" : null);
  const seller: [string, string][] = [
    ["Seller", `${company.legalName} (${brandMark(company)})`],
    ...(sellerFssai ? [["Seller FSSAI", sellerFssai] as [string, string]] : []),
  ];
  const ask = () => {
    onClose();
    router.push(voiceOn ? { pathname: "/assistant", params: { say: `Tell me about ${product.name}` } } : "/account/support");
  };
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      footer={
        <View style={s.foot}>
          <View style={{ flex: 1 }}>
            <Typography variant="caption" tone="muted">{size.unit_label}</Typography>
            <Typography variant="heading" weight="black">{formatInr(size.price)}</Typography>
            <Typography variant="micro" tone="muted">{word("product.inclusiveOfAllTaxes2")}</Typography>
          </View>
          <AddButton product={size} />
        </View>
      }
    >
      <View style={{ gap: 12, paddingBottom: 8 }}>
        <View style={s.head}>
          <ProductImage uri={product.images[0]} size={56} />
          <Typography variant="cardTitle" weight="heavy" style={{ flex: 1 }} accessibilityRole="header">{product.name} · {size.unit_label}</Typography>
        </View>
        <Typography variant="cardTitle" weight="heavy">{word("product.atAGlance")}</Typography>
        <View style={s.glance}>
          {glance.map(([k, v]) => (
            <View key={k} style={s.chip} accessible accessibilityLabel={`${k}: ${v}`}>
              <Text style={s.chipLabel}>{k}</Text>
              <Text style={s.chipValue} numberOfLines={2}>{v}</Text>
            </View>
          ))}
        </View>
        {product.description ? (
          <Group title={word("product.aboutThisProduct")}><Text style={s.para}>{product.description}</Text></Group>
        ) : null}
        {detailRows.length ? <Group title={word("common.productDetails")}><Rows rows={detailRows} /></Group> : null}
        <Group title={word("product.ourPromise")}><Rows rows={promise} /></Group>
        <Group title={word("product.soldBy")}><Rows rows={seller} /></Group>
        <View style={s.ask}>
          <Text style={s.askTitle}>{word("product.questionsAboutThisProduct")}</Text>
          <Text style={s.askLine}>
            {voiceOn ? word("product.askOurAssistantOr") : word("product.writeTo")}
            <Text style={s.askLink} onPress={() => void Linking.openURL(`mailto:${company.supportEmail}`)} accessibilityRole="link">{company.supportEmail}</Text>.
          </Text>
          <Pressable onPress={ask} hitSlop={8} accessibilityRole="button" style={{ marginTop: 6 }}>
            <Text style={s.askLink}>{voiceOn ? word("product.askTheAssistant") : word("product.getHelp")}</Text>
          </Pressable>
        </View>
      </View>
    </Sheet>
  );
}
