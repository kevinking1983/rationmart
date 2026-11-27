import Ionicons from "@expo/vector-icons/Ionicons";
import type { Href } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { Card, Screen, Typography } from "@/components/ui";
import { useAiFeature } from "@/lib/api/ai";
import { openWithLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";

type IconName = keyof typeof Ionicons.glyphMap;

const useStyles = makeStyles(() =>
  StyleSheet.create({
    scroll: { padding: 16, gap: 10 },
    head: { gap: 2, marginBottom: 6 },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  }),
);

/**
 * For you: the customer's own shortcuts (theme build: a first version; the redesign's For you screen
 * with the pantry, the monthly ration, savings and the festival planner replaces it). Only what
 * already works is listed, so nothing here is empty.
 */
export default function ForYouScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const listOn = useAiFeature("list_to_cart");
  const voiceOn = useAiFeature("voice_order");
  const bottomSpace = useCartBarSpace({ inTabs: true });
  const items: { icon: IconName; title: string; body: string; href: Href; tone: "mint" | "cream"; reason: string; show: boolean }[] = [
    { icon: "repeat-outline", title: "Buy again", body: "Your regulars, one tap away", href: "/buy-again", tone: "mint", reason: "Log in to see what you bought before.", show: true },
    { icon: "calendar-outline", title: "Your monthly ration", body: "A month of staples within your budget, ready when you are", href: "/account/plan", tone: "cream", reason: "Log in to plan your monthly ration.", show: true },
    { icon: "camera-outline", title: "Got a handwritten list?", body: "Snap it; we build the bill and you approve it before anything is final", href: "/photo-order", tone: "cream", reason: "Log in to send your list.", show: true },
    { icon: "list-outline", title: "Paste any text", body: listOn ? "A message or a note becomes a cart, using AI. You check every item" : "Paste your list and we fill the cart. You check every item", href: "/list", tone: "mint", reason: "Log in to fill your cart from a list.", show: true },
    { icon: "mic-outline", title: "Talk to us", body: "Say what you need; you confirm every item", href: "/assistant", tone: "mint", reason: "Log in to talk to RationMart.", show: voiceOn },
    { icon: "bookmark-outline", title: "What RationMart remembers", body: "Your choices for out-of-stock items, and your history", href: "/account/memory", tone: "mint", reason: "Log in to see what we remember.", show: true },
  ];
  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: bottomSpace }]} showsVerticalScrollIndicator={false}>
        <View style={s.head}>
          <Typography variant="title" accessibilityRole="header">For you</Typography>
          <Typography variant="caption" tone="muted">Made from what you buy. Everything here only suggests; you decide.</Typography>
        </View>
        {items.filter((i) => i.show).map((i) => (
          <Card key={i.title} tone={i.tone} onPress={() => openWithLogin(i.href, i.reason)} accessibilityLabel={`${i.title}. ${i.body}`}>
            <View style={s.row}>
              <View style={[s.icon, { backgroundColor: c.card }]}>
                <Ionicons name={i.icon} size={20} color={i.tone === "cream" ? c.goldInk : c.primaryInk} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Typography variant="cardTitle">{i.title}</Typography>
                <Typography variant="caption" tone="muted">{i.body}</Typography>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.muted} />
            </View>
          </Card>
        ))}
      </ScrollView>
      <CartBar inTabs />
    </Screen>
  );
}
