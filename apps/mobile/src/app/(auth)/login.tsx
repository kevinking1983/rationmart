import Ionicons from "@expo/vector-icons/Ionicons";
import { loginCodeError, otpOptions } from "@ration/api";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { getCaptchaToken } from "@/lib/humanCheck";
import { takeLoginReturn, useLoginReturn } from "@/lib/login";
import { normaliseIndianMobile } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { useLightStatusBar } from "@/lib/statusBar";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * The login screen, at /login (never "/"): the shop's home screen ((tabs)/index) is "/", so a
 * visitor who is not logged in opens the app on the shop and explores; this opens only when asked
 * (lib/login.ts). As (auth)/index it also matched "/", and a fresh install opened on login with
 * no way to close it (found on the first test build, 25 Nov 2026).
 */
export default function PhoneScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  useLightStatusBar();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Asked while exploring (lib/login.ts): why, and a way back to the shop without logging in.
  const reason = useLoginReturn((r) => r.reason);
  const canClose = router.canGoBack();
  const close = () => {
    takeLoginReturn();
    router.back();
  };

  const submit = async () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) {
      setError("Enter a valid 10-digit Indian mobile number");
      return;
    }
    setError(null);
    setLoading(true);
    // "Are you human?" (point 61): no token until the app has the web view (lib/humanCheck.ts).
    const { error: otpError } = await supabase.auth.signInWithOtp({ phone: e164, options: otpOptions({ captchaToken: await getCaptchaToken() }) });
    setLoading(false);
    if (otpError) {
      setError(loginCodeError(otpError, true));
      return;
    }
    router.push({ pathname: "/(auth)/otp", params: { phone: e164 } });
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
      {canClose ? (
        <Pressable onPress={close} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Not now, back to the shop">
          <Ionicons name="close" size={26} color={c.onPrimary} />
        </Pressable>
      ) : null}
      <View style={styles.hero}>
        <Image source={require("../../../assets/images/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel="RationMart" />
        <Typography variant="body" tone="onDark" style={styles.tagline}>
          Groceries and daily essentials, delivered in minutes.
        </Typography>
      </View>
      <View style={styles.sheet}>
        <Typography variant="title">Log in or sign up</Typography>
        <Typography variant="body" tone="muted" style={{ marginBottom: spacing.lg }}>
          {reason ? `${reason} We will send a one-time password to your number.` : "We will send a one-time password to your number."}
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
        <Button title="Continue" variant="accent" size="lg" fullWidth loading={loading} onPress={submit} style={{ marginTop: spacing.xl }} />
        <Button title="I already have a code" variant="ghost" fullWidth onPress={haveCode} style={{ marginTop: spacing.sm }} />
        <Button title="Have an event code?" variant="ghost" fullWidth onPress={() => router.push("/(auth)/event")} />
        <Typography variant="caption" tone="muted" center style={{ marginTop: spacing.lg }}>
          By continuing you agree to the RationMart Terms of Service and Privacy Policy.
        </Typography>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    close: { position: "absolute", top: spacing.sm, left: spacing.md, zIndex: 1, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    hero: { flex: 1, justifyContent: "flex-end", padding: spacing.xxl, gap: spacing.sm },
    logo: { width: 132, height: 132, marginBottom: spacing.sm },
    tagline: { opacity: 0.85 },
    sheet: {
      backgroundColor: c.page,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      padding: spacing.xxl,
      paddingBottom: spacing.xxxl,
    },
    prefix: { color: c.ink, fontSize: 15, fontWeight: "600" },
  }),
);
