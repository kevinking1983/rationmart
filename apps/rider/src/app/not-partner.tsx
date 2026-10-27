import { useState } from "react";

import { Button, Screen, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { formatIndianMobile } from "@/lib/phone";
import { isRider, useAuth } from "@/stores/auth";

export default function NotPartnerScreen() {
  const profile = useAuth((s) => s.profile);
  const failed = useAuth((s) => s.profileFailed);
  const signOut = useAuth((s) => s.signOut);
  const refresh = useAuth((s) => s.refreshProfile);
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
    <Screen edges={["top", "bottom"]} style={{ justifyContent: "center", gap: spacing.md }}>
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
      {checked ? <Typography variant="label" tone="danger" center accessibilityLiveRegion="polite">Partner access is not on yet.</Typography> : null}
      <Button title={failed ? "Try again" : "Check again"} variant="accent" fullWidth loading={checking} onPress={() => void check()} />
      <Button title="Log out" variant="ghost" fullWidth onPress={() => void signOut()} />
    </Screen>
  );
}
