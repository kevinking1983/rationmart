import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { BrandMark } from "@/components/BrandMark";
import { Button, Card, Screen, Typography } from "@/components/ui";
import { formatIndianMobile } from "@/lib/phone";
import { makeStyles, useTheme } from "@/lib/theme";
import { isRider, useAuth } from "@/stores/auth";

export default function NotPartnerScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const profile = useAuth((st) => st.profile);
  const failed = useAuth((st) => st.profileFailed);
  const signOut = useAuth((st) => st.signOut);
  const refresh = useAuth((st) => st.refreshProfile);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);

  const check = async () => {
    setChecking(true);
    await refresh();
    setChecking(false);
    // Still here after a successful check: access has not been enabled yet.
    setChecked(!isRider(useAuth.getState().profile) && !useAuth.getState().profileFailed);
  };

  return (
    <Screen scroll edges={["top", "bottom"]} style={s.wrap}>
      <BrandMark variant="stacked" coin={64} onDark={false} style={s.brand} />
      <Card style={s.card}>
        <View style={s.icon}><Ionicons name={failed ? "cloud-offline-outline" : "bicycle-outline"} size={32} color={c.primaryInk} /></View>
        {failed ? (
          <>
            <Typography variant="title" center accessibilityRole="header">Could not load your account</Typography>
            <Typography tone="muted" center>Check your internet connection, then try again.</Typography>
          </>
        ) : (
          <>
            <Typography variant="title" center accessibilityRole="header">Not a partner account yet</Typography>
            <Typography tone="muted" center>
              {profile?.phone ? formatIndianMobile(profile.phone) : "This number"} is registered as a customer. Ask your store manager to enable delivery partner access, then tap Check again.
            </Typography>
          </>
        )}
        {checked ? <Typography variant="label" weight="bold" tone="danger" center accessibilityLiveRegion="polite">Partner access is not on yet.</Typography> : null}
        <Button title={failed ? "Try again" : "Check again"} size="lg" fullWidth loading={checking} onPress={() => void check()} />
        <Button title="Log out" variant="ghost" fullWidth onPress={() => void signOut()} />
      </Card>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { flexGrow: 1, justifyContent: "center", gap: t.space.lg },
    brand: { alignSelf: "center" },
    card: { gap: t.space.md, padding: t.space.xl },
    icon: { alignSelf: "center", width: 64, height: 64, borderRadius: 32, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
  }),
);
