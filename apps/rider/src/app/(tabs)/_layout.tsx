import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";

import { colors, fontSize, fontWeight } from "@/constants/theme";

type IconName = keyof typeof Ionicons.glyphMap;
const tab = (title: string, icon: IconName, iconActive: IconName) => ({
  title,
  tabBarIcon: ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? iconActive : icon} color={typeof color === "string" ? color : colors.textMuted} size={size} />
  ),
});

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: fontSize.xs, fontWeight: fontWeight.medium },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={tab("Deliveries", "bicycle-outline", "bicycle")} />
      <Tabs.Screen name="route" options={tab("Route", "map-outline", "map")} />
      <Tabs.Screen name="pool" options={tab("Available", "layers-outline", "layers")} />
      <Tabs.Screen name="history" options={tab("History", "time-outline", "time")} />
      <Tabs.Screen name="tab" options={tab("My tab", "wallet-outline", "wallet")} />
      <Tabs.Screen name="account" options={tab("Account", "person-outline", "person")} />
    </Tabs>
  );
}
