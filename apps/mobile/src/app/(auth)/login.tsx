import Ionicons from "@expo/vector-icons/Ionicons";
import { loginCodeError, openingSoonLine, requestLoginCode } from "@ration/api";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { LoginFooter } from "@/components/auth/LoginFooter";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { takeLoginReturn, useLoginReturn } from "@/lib/login";
import { normaliseIndianMobile } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { useLightStatusBar } from "@/lib/statusBar";
import { makeStyles, useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * The login screen, at /login (never "/"): the shop's home screen ((tabs)/index) is "/", so a
 * visitor who is not logged in opens the app on the shop and explores; this opens only when asked
 * (lib/login.ts). As (auth)/index it also matched "/", and a fresh install opened on login with
 * no way to close it (found on the first test build, 25 Nov 2026).
 *
 * One clear way in (login build, mockups Login-Customer-Phone and -PhoneError): the phone number,
 * then the SMS code. The event code is gone (decided 28 Nov 2026). The app never asks for the "are
 * you human?" check (the website only): its code request goes straight to the login service.
 */
export default function PhoneScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const soon = useLocation((st) => st.openingSoon);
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
    if (loading) return;
    const e164 = normaliseIndianMobile(phone);
    if (!e164) {
      setError(word("common.enterAValid10"));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const { error: otpError } = await requestLoginCode(supabase, e164);
      if (otpError) {
        setError(loginCodeError(otpError, true));
        return;
      }
      router.push({ pathname: "/(auth)/otp", params: { phone: e164 } });
    } finally {
      setLoading(false);
    }
  };

  // For a code the person was given (for example by RATION): asking for a new one would replace it.
  const haveCode = () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) {
      setError(word("common.enterAValid10"));
      return;
    }
    setError(null);
    router.push({ pathname: "/(auth)/otp", params: { phone: e164, given: "1" } });
  };

  return (
    <Screen background={c.primaryDark} keyboard scroll padded={false} style={styles.scroll}>
      {canClose ? (
        <Pressable onPress={close} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel={word("login.notNowBackTo")}>
          <Ionicons name="close" size={26} color={c.onPrimary} />
        </Pressable>
      ) : null}
      <View style={styles.hero}>
        <View style={styles.brandRow}>
          {/* The trademark coin as it is (no frame, nothing on top); the padding is its clear space. */}
          <View style={styles.coinSpace}>
            <Image source={require("../../../assets/images/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel={word("common.rationmart")} />
          </View>
          <View style={styles.brandText}>
            <Typography variant="title" tone="onPrimary" weight="black" style={styles.wordmark}>{word("common.rationmart")}</Typography>
            {/* Honest while Opening soon (waitlist build). */}
            <Typography variant="body" tone="onPrimaryMuted">{soon?.on ? word("login.groceriesAndDailyEssentials2", { soon: openingSoonLine(soon) }) : word("login.groceriesAndDailyEssentials")}</Typography>
          </View>
        </View>
        {/* The ration slip: the two promises, as on the opening animation. */}
        <View style={styles.slip} accessible accessibilityLabel={word("login.dailyNeedsInMinutesMonthly")}>
          <Text style={[styles.slipLine, styles.slipGreen]}>{word("login.dailyNeedsInMinutes")}</Text>
          <Text style={[styles.slipLine, styles.slipGold]}>{word("login.monthlyRationInTwo")}</Text>
        </View>
      </View>
      <View style={styles.sheet}>
        {reason ? (
          <View style={styles.reason}>
            <Ionicons name="cart-outline" size={20} color={c.goldInk} />
            <Typography variant="label" style={styles.reasonText}>{reason}</Typography>
          </View>
        ) : null}
        <Typography variant="title" accessibilityRole="header">{word("common.logInOrSign")}</Typography>
        <Typography variant="body" tone="muted" style={styles.intro}>{word("login.weLlSendA")}</Typography>
        <TextField
          label={word("common.mobileNumber")}
          prefix={<Text style={styles.prefix}>+91</Text>}
          keyboardType="number-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          maxLength={10}
          placeholder="98765 43210"
          value={phone}
          onChangeText={(t) => {
            setPhone(t.replace(/\D/g, ""));
            // Retyping clears the red box at once.
            if (error) setError(null);
          }}
          error={error}
          returnKeyType="done"
          onSubmitEditing={submit}
          autoFocus
        />
        <View style={styles.info}>
          <Ionicons name="chatbox-ellipses-outline" size={18} color={c.mintInk} />
          <Typography variant="caption" style={styles.infoText}>{word("login.theCodeComesBy")}</Typography>
        </View>
        <Button title={word("common.continue")} variant="accent" size="lg" fullWidth loading={loading} onPress={submit} style={styles.continue} />
        <Button title={word("login.iAlreadyHaveA")} variant="ghost" fullWidth onPress={haveCode} style={styles.haveCode} />
        <LoginFooter />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { flexGrow: 1 },
    close: { position: "absolute", top: t.space.sm, left: t.space.md, zIndex: 1, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    hero: { paddingHorizontal: t.space.xxl, paddingTop: 64, paddingBottom: t.space.xxl, gap: t.space.lg },
    brandRow: { flexDirection: "row", alignItems: "center", gap: t.space.xs },
    // A 72 px coin with 18 px (a quarter) clear around it.
    coinSpace: { padding: 18, margin: -18, marginRight: 0 },
    logo: { width: 72, height: 72 },
    brandText: { flex: 1, gap: 2 },
    wordmark: { fontSize: t.fs(26) },
    slip: {
      backgroundColor: c.page,
      borderRadius: t.radius.card,
      borderTopWidth: 3,
      borderStyle: "dashed",
      borderColor: c.gold,
      paddingHorizontal: t.space.lg,
      paddingVertical: t.space.md,
      transform: [{ rotate: "-1.2deg" }],
    },
    slipLine: { fontSize: t.fs(17), fontWeight: "900", letterSpacing: -0.3 },
    slipGreen: { color: c.primaryInk },
    slipGold: { color: c.goldInk },
    sheet: {
      flexGrow: 1,
      backgroundColor: c.page,
      borderTopLeftRadius: t.radius.sheet,
      borderTopRightRadius: t.radius.sheet,
      padding: t.space.xxl,
      paddingBottom: t.space.xxxl,
    },
    reason: { flexDirection: "row", gap: t.space.sm, alignItems: "flex-start", backgroundColor: c.cream, borderRadius: t.radius.card, padding: t.space.md, marginBottom: t.space.lg },
    reasonText: { flex: 1, color: c.ink },
    intro: { marginTop: 2, marginBottom: t.space.lg },
    info: { flexDirection: "row", gap: t.space.sm, alignItems: "flex-start", backgroundColor: c.mint, borderRadius: t.radius.card, padding: t.space.md, marginTop: t.space.md },
    infoText: { flex: 1, color: c.ink },
    continue: { marginTop: t.space.xl },
    haveCode: { marginTop: t.space.sm },
    prefix: { color: c.ink, fontSize: t.fs(15), fontWeight: "600" },
  }),
);
