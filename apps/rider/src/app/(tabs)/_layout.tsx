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

export default function TabsLayout() {
  const { colors: c } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.primaryInk,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "700" },
        sceneStyle: { backgroundColor: c.sunken },
      }}
    >
      <Tabs.Screen name="index" options={tab("Deliveries", "bicycle-outline", "bicycle", c.muted)} />
      <Tabs.Screen name="route" options={tab("Route", "map-outline", "map", c.muted)} />
      <Tabs.Screen name="pool" options={tab("Available", "layers-outline", "layers", c.muted)} />
      <Tabs.Screen name="history" options={tab("History", "time-outline", "time", c.muted)} />
      <Tabs.Screen name="tab" options={tab("My tab", "wallet-outline", "wallet", c.muted)} />
      <Tabs.Screen name="account" options={tab("Account", "person-outline", "person", c.muted)} />
    </Tabs>
  );
}
