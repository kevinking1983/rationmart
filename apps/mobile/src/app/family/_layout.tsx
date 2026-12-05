import { Stack } from "expo-router";

import { useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * The family cart (0122; m-account build). An invite link (/family/join?code=...) opens for anyone,
 * so a person without an account sees who asked them and logs in from there; the list needs a login.
 */
export default function FamilyLayout() {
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
      <Stack.Screen name="join" options={{ title: word("family.joinTheFamilyCart") }} />
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" options={{ title: word("common.familyCart") }} />
      </Stack.Protected>
    </Stack>
  );
}
