import { Stack } from "expo-router";

import { useTheme } from "@/lib/theme";

export default function AuthLayout() {
  const { colors: c } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: c.primaryDark },
        animation: "slide_from_right",
      }}
    />
  );
}
