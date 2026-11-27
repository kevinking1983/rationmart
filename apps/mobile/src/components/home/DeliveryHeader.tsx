import Ionicons from "@expo/vector-icons/Ionicons";
import { promiseLabel } from "@ration/api";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, spacing } from "@/constants/theme";
import { useSectionStatus } from "@/lib/api/sections";
import { useLocation } from "@/stores/location";

export function DeliveryHeader() {
  const { location, store, status, section } = useLocation();
  // Opening soon (0116): no store serves yet.
  const openingSoon = useLocation((s) => !!s.openingSoon?.on);
  const sectionStatus = useSectionStatus(section);
  const eta = section === "two_day" ? "2 days, in your slot" : section === "b2b" ? (store?.name ?? "—") : store ? promiseLabel(store) : "—";
  // B2B names the chosen wholesale shop; with none chosen yet the home screen lists them.
  const eyebrow = section === "b2b" && location ? (store ? "Wholesale from" : "B2B · choose a shop") : status === "ready" ? "Delivery in" : status === "unserviceable" ? (openingSoon ? "Opening soon" : "Not serviceable") : "Set your location";

  const account = (
    <Pressable onPress={() => router.navigate("/(tabs)/account")} hitSlop={8} style={styles.avatar} accessibilityRole="button" accessibilityLabel="Account">
      <Ionicons name="person-circle-outline" size={32} color={colors.textOnDark} />
    </Pressable>
  );

  // Before a location is set (10-minute and 2-day): no location bar, just the section (0098). The
  // customer sets the delivery address at checkout.
  if (!location && section !== "b2b") {
    return (
      <View style={styles.wrap}>
        <View style={styles.address} accessible accessibilityRole="header">
          <Typography variant="caption" tone="onDark" style={styles.eyebrow}>RationMart</Typography>
          <Typography variant="title" tone="onDark" numberOfLines={1}>
            {sectionStatus?.tagline ?? (section === "two_day" ? "Bigger shops, delivered in your slot" : "Groceries in 10 minutes")}
          </Typography>
        </View>
        {account}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => router.push("/location")}
        style={styles.address}
        accessibilityRole="button"
        accessibilityLabel={location ? `${eyebrow} ${status === "ready" ? eta : ""}. Delivering to ${location.label}. Change location` : "Choose a delivery address"}
      >
        <Typography variant="caption" tone="onDark" style={styles.eyebrow}>
          {eyebrow}
        </Typography>
        <View style={styles.row}>
          {status === "ready" ? (
            <Typography variant="title" tone="onDark" numberOfLines={1}>{eta}</Typography>
          ) : null}
        </View>
        <View style={styles.row}>
          <Ionicons name="location" size={14} color={colors.accent} />
          <Typography variant="label" tone="onDark" numberOfLines={1} style={{ flexShrink: 1 }}>
            {location ? `${location.label}` : "Tap to choose a delivery address"}
          </Typography>
          <Ionicons name="chevron-down" size={16} color={colors.textOnDark} />
        </View>
      </Pressable>
      {account}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.md, gap: spacing.md },
  address: { flex: 1, gap: 2 },
  eyebrow: { opacity: 0.8, letterSpacing: 0.4, textTransform: "uppercase" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  avatar: { paddingLeft: spacing.sm },
});
