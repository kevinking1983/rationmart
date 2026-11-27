import { loginCodeError, otpOptions } from "@ration/api";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { getCaptchaToken } from "@/lib/humanCheck";
import { normaliseIndianMobile } from "@/lib/phone";
import { useLightStatusBar } from "@/lib/statusBar";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";

export default function PhoneScreen() {
  useLightStatusBar();
  const styles = useStyles();
  const { colors: c } = useTheme();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) {
      setError("Enter a valid 10-digit Indian mobile number");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      // "Are you human?" (point 61): no token until the app has the web view (lib/humanCheck.ts).
      const { error: otpError } = await supabase.auth.signInWithOtp({ phone: e164, options: otpOptions({ captchaToken: await getCaptchaToken(), shouldCreateUser: false }) });
      if (otpError) {
        setError(/signups not allowed/i.test(otpError.message) ? "This number is not registered as a delivery partner. Contact your store." : loginCodeError(otpError, true));
        return;
      }
      router.push({ pathname: "/(auth)/otp", params: { phone: e164 } });
    } catch {
      setError("Could not send the code. Check your internet connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  // For a code the person was given (for example by RATION): asking for a new one would replace it.
  const haveCode = () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) {
      setError("Enter a valid 10-digit Indian mobile number");
      return;
    }
    setError(null);
    router.push({ pathname: "/(auth)/otp", params: { phone: e164, given: "1" } });
  };

  return (
    <Screen background={c.primaryDark} keyboard padded={false}>
      <View style={styles.hero}>
        <Typography variant="eyebrow" tone="goldOnGreen">FOR DELIVERY PARTNERS</Typography>
        <Typography variant="display" tone="onPrimary">RationMart Delivery</Typography>
        <Typography variant="body" tone="onPrimaryMuted">
          Deliver orders, earn per delivery and per km, plus tips. Log in with your registered partner number.
        </Typography>
      </View>
      <View style={styles.sheet}>
        <Typography variant="title" accessibilityRole="header">Partner login</Typography>
        <Typography variant="body" tone="muted" style={styles.intro}>
          We will send a one-time password to your number.
        </Typography>
        <TextField
          label="Mobile number"
          prefix={<Text style={styles.prefix}>+91</Text>}
          keyboardType="number-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          maxLength={10}
          placeholder="98765 43210"
          value={phone}
          onChangeText={(t) => setPhone(t.replace(/\D/g, ""))}
          error={error}
          returnKeyType="done"
          onSubmitEditing={submit}
          autoFocus
        />
        <Button title="Continue" size="xl" fullWidth loading={loading} onPress={submit} style={styles.continue} />
        <Button title="I already have a code" variant="ghost" fullWidth onPress={haveCode} style={styles.have} />
        <Typography variant="caption" tone="muted" center style={styles.terms}>
          By continuing you agree to the{" "}
          <Typography variant="caption" weight="bold" tone="primary" accessibilityRole="link" onPress={() => router.push({ pathname: "/legal", params: { page: "terms" } })}>
            terms of use
          </Typography>{" "}
          and have read the{" "}
          <Typography variant="caption" weight="bold" tone="primary" accessibilityRole="link" onPress={() => router.push({ pathname: "/legal", params: { page: "privacy" } })}>
            privacy notice for delivery partners
          </Typography>
          .
        </Typography>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    hero: { flex: 1, justifyContent: "flex-end", padding: t.space.xxl, gap: t.space.sm },
    sheet: {
      backgroundColor: c.page,
      borderTopLeftRadius: t.radius.sheet,
      borderTopRightRadius: t.radius.sheet,
      padding: t.space.xxl,
      paddingBottom: t.space.xxxl,
    },
    intro: { marginBottom: t.space.lg },
    continue: { marginTop: t.space.xl },
    have: { marginTop: t.space.sm },
    terms: { marginTop: t.space.lg },
    prefix: { color: c.ink, fontSize: 16, fontWeight: "700" },
  }),
);
