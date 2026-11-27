import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";

import { useTheme } from "@/lib/theme";

type IconName = keyof typeof Ionicons.glyphMap;

const tab = (title: string, icon: IconName, iconActive: IconName, fallback: string) => ({
  title,
  tabBarIcon: ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? iconActive : icon} color={typeof color === "string" ? color : fallback} size={size} />
  ),
});

/**
 * The bottom bar (the mockup's order, value first): Home, Order again (the orders list and buy
 * again), Categories, For you, Account.
 */
export default function TabsLayout() {
  const { colors: c, fs, easyMode } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.primaryInk,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line },
        tabBarLabelStyle: { fontSize: fs(easyMode ? 11 : 10), fontWeight: "700" },
        sceneStyle: { backgroundColor: c.page },
      }}
    >
      <Tabs.Screen name="index" options={tab("Home", "home-outline", "home", c.muted)} />
      <Tabs.Screen name="orders" options={tab("Order again", "repeat-outline", "repeat", c.muted)} />
      <Tabs.Screen name="categories" options={tab("Categories", "grid-outline", "grid", c.muted)} />
      <Tabs.Screen name="for-you" options={tab("For you", "sparkles-outline", "sparkles", c.muted)} />
      <Tabs.Screen name="account" options={tab("Account", "person-outline", "person", c.muted)} />
    </Tabs>
  );
}
