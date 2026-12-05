import Ionicons from "@expo/vector-icons/Ionicons";
import { openingSoonLine, promiseLabel } from "@ration/api";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useSectionStatus } from "@/lib/api/sections";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 12 },
    address: { flex: 1, gap: 1 },
    eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 3 },
    eyebrow: { flexShrink: 1, color: c.onPrimaryMuted, fontSize: t.fs(11), fontWeight: "700", letterSpacing: 0.3 },
    title: { color: c.onPrimary, fontSize: t.fs(17), lineHeight: t.fs(23), fontWeight: "800" },
    business: { color: c.onPrimaryMuted, fontSize: t.fs(12), lineHeight: t.fs(16) },
    avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" },
  }),
);

/**
 * The top of Home, on the green header (the mockup): where and how fast first ("10 MINUTES ·
 * Madhapur ▾", tap to change), then a warm hello, and the account button on the right.
 */
export function DeliveryHeader({ business = null }: {
  // b2bhome build (0154): Business shows the business's name, then where and its receiving hours.
  business?: { name: string; line: string | null } | null;
} = {}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const { location, store, status, section } = useLocation();
  // Opening soon (0116): no store serves yet.
  const soon = useLocation((st) => st.openingSoon);
  const openingSoon = !!soon?.on;
  const firstName = useAuth((st) => st.profile?.full_name?.trim().split(/\s+/)[0] ?? null);
  const sectionStatus = useSectionStatus(section);
  // Honest while Opening soon (waitlist build): "Opening soon in Hyderabad" instead of a delivery time.
  const soonLine = openingSoon && soon && section !== "b2b" ? openingSoonLine(soon) : null;
  const eta = section === "two_day" ? "2 days, in your slot" : section === "b2b" ? (store?.name ?? "—") : store ? promiseLabel(store) : "—";
  // B2B names the chosen wholesale shop; with none chosen yet the home screen lists them.
  const eyebrow = section === "b2b" && location ? (store ? word("home.wholesaleFrom") : word("home.b2bChooseAShop")) : status === "ready" ? word("home.deliveryIn") : status === "unserviceable" ? (openingSoon ? word("common.openingSoon") : word("common.notServiceable")) : word("home.setYourLocation");
  const hello = firstName ? `Hi ${firstName}` : null;
  const tagline = soonLine ?? sectionStatus?.tagline ?? (section === "two_day" ? word("home.biggerShopsDeliveredIn") : word("home.groceriesIn10Minutes"));

  const account = (
    <Pressable onPress={() => router.navigate("/(tabs)/account")} hitSlop={6} style={s.avatar} accessibilityRole="button" accessibilityLabel={word("common.account")}>
      <Ionicons name="person-outline" size={18} color={c.onPrimary} />
    </Pressable>
  );

  // Before a location is set (10-minute and 2-day): no location bar, just the section (0098). The
  // customer sets the delivery address at checkout.
  if (!location && section !== "b2b") {
    return (
      <View style={s.wrap}>
        <View style={s.address} accessible accessibilityRole="header">
          <Text style={s.eyebrow} numberOfLines={1}>{hello ? tagline.toUpperCase() : word("home.rationmart")}</Text>
          <Text style={s.title} numberOfLines={1}>{hello ?? tagline}</Text>
        </View>
        {account}
      </View>
    );
  }

  const where = location ? location.label : "Tap to choose a delivery address";
  const line1 = soonLine ? soonLine.toUpperCase() : status === "ready" ? `${eyebrow} ${eta}`.toUpperCase() : eyebrow.toUpperCase();
  return (
    <View style={s.wrap}>
      <Pressable
        onPress={() => router.push("/location")}
        style={s.address}
        accessibilityRole="button"
        accessibilityLabel={location ? word("home.deliveringToChangeLocation", { value: soonLine ?? `${eyebrow} ${status === "ready" ? eta : ""}`, value2: business ? `${business.name}. ` : "", label: location.label }) : word("common.chooseADeliveryAddress")}
      >
        <View style={s.eyebrowRow}>
          <Text style={s.eyebrow} numberOfLines={1}>{business?.line ? line1 : `${line1} · ${where}`}</Text>
          <Ionicons name="chevron-down" size={12} color={c.onPrimaryMuted} />
        </View>
        <Text style={s.title} numberOfLines={1}>{business?.name ?? hello ?? (status === "ready" && !soonLine ? eta : where)}</Text>
        {/* b2bhome build (0154): "To Shop 4, Main Road · receiving 6 to 9:30 am". */}
        {business?.line ? <Text style={s.business} numberOfLines={1}>{business.line}</Text> : null}
      </Pressable>
      {account}
    </View>
  );
}
