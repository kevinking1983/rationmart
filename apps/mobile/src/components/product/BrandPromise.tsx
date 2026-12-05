import Ionicons from "@expo/vector-icons/Ionicons";
import type { Freshness } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { supportApi } from "@/lib/api/support";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginHorizontal: 16, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, overflow: "hidden" },
    row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: t.touch },
    split: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    logo: { width: t.fs(40), height: t.fs(40), borderRadius: 10, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    logoText: { color: c.primaryInk, fontSize: t.fs(13), fontWeight: "900" },
    title: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    sub: { fontSize: t.fs(12), color: c.muted },
    text: { flex: 1, fontSize: t.fs(13), lineHeight: t.fs(18), color: c.ink },
    bold: { fontWeight: "800" },
  }),
);

/** "RG" from "Right Grain Foods" (no logos are in the catalogue yet). */
export const initials = (name: string) =>
  name.split(/\s+/).filter((w) => /^[a-z0-9]/i.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || name.slice(0, 2).toUpperCase();

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/**
 * The brand row ("See everything from this brand") and the fresh promise (mockup screen 4). The
 * promise says only what the store's data backs: the days before expiry it keeps for every delivery
 * (product_freshness) and the time to report a problem (Settings > Support), as on the order page.
 */
export function BrandPromise({ brand, fresh, onBrand }: { brand: string | null; fresh: Freshness | null | undefined; onBrand: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const settings = useQuery({ queryKey: ["support-settings"], queryFn: supportApi.settings, staleTime: 60 * 60_000, retry: false, enabled: !!fresh });
  if (!brand && !fresh) return null;
  const hours = settings.data?.complaint_window_hours;
  return (
    <View style={s.box}>
      {brand ? (
        <Pressable onPress={onBrand} style={({ pressed }) => [s.row, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={word("product.seeEverythingFromThisBrand", { brand })}>
          <View style={s.logo}><Text style={s.logoText}>{initials(brand)}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.title} numberOfLines={1}>{brand}</Text>
            <Text style={s.sub}>{word("product.seeEverythingFromThis")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={c.muted} />
        </Pressable>
      ) : null}
      {fresh ? (
        <View style={[s.row, brand ? s.split : null]} accessible>
          <Ionicons name="shield-checkmark-outline" size={22} color={c.primaryInk} />
          <Text style={s.text}>
            <Text style={s.bold}>{word("product.freshPromise2")}</Text>
            {word("product.atLeast")}{fresh.days}{word("product.day")}{fresh.days === 1 ? "" : word("common.s")}{word("product.beforeItsExpiryDate")}
            {fresh.fresh_until ? word("product.todayBestBeforeOr", { fresh_until: shortDate(fresh.fresh_until) }) : ""}.
            {hours ? word("product.notRightReportIt", { hours }) : word("product.notRightReportItFrom")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
