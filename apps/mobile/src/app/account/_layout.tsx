import { Stack } from "expo-router";

import { useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";

export default function AccountLayout() {
  const signedIn = useAuth((s) => s.status === "signed_in");
  const { colors: c } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: c.page },
        headerTintColor: c.ink,
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: "800" },
        contentStyle: { backgroundColor: c.page },
      }}
    >
      {/* Open to visitors: how to reach us, and the terms. */}
      <Stack.Screen name="support" />
      <Stack.Screen name="legal" />
      <Stack.Screen name="about" />
      {/* The account itself needs a login; logging out closes these. */}
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="profile" />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="dues" />
        <Stack.Screen name="memory" />
        <Stack.Screen name="plan" />
        <Stack.Screen name="assistant" />
        <Stack.Screen name="delete" />
        {/* m-account build: notification choices, product requests, addresses by kind, your data. */}
        <Stack.Screen name="notifications" />
        {/* messages build (0186): Account > Messages. */}
        <Stack.Screen name="messages" />
        <Stack.Screen name="requests" />
        <Stack.Screen name="addresses" />
        <Stack.Screen name="data" />
        {/* morning build (0144): morning deliveries. */}
        <Stack.Screen name="morning" />
        <Stack.Screen name="morning-book" />
        <Stack.Screen name="morning-calendar" />
        {/* b2border build (0151): business details and standing orders. */}
        <Stack.Screen name="business" />
        <Stack.Screen name="standing" />
        <Stack.Screen name="standing-setup" />
        {/* statement build (0193): a business's monthly statements. */}
        <Stack.Screen name="statements" />
      </Stack.Protected>
    </Stack>
  );
}
