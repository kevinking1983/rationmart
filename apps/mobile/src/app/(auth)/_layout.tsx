import { Stack } from "expo-router";

import { useTheme } from "@/lib/theme";

export default function AuthLayout() {
  const { colors: c } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        // The login screen's deep green shows behind the slide between the login screens.
        contentStyle: { backgroundColor: c.primaryDark },
        animation: "slide_from_right",
      }}
    />
  );
}
