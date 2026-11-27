import { Stack } from "expo-router";

import { useTheme } from "@/lib/theme";

export default function LocationLayout() {
  const { colors: c } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        presentation: "modal",
        contentStyle: { backgroundColor: c.page },
      }}
    />
  );
}
