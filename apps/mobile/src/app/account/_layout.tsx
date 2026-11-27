import { Stack } from "expo-router";

import { colors } from "@/constants/theme";
import { useAuth } from "@/stores/auth";

export default function AccountLayout() {
  const signedIn = useAuth((s) => s.status === "signed_in");
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: "600" },
        contentStyle: { backgroundColor: colors.background },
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
      </Stack.Protected>
    </Stack>
  );
}
