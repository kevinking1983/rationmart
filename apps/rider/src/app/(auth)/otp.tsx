import { loginCodeError, otpOptions, verifyLoginCode } from "@ration/api";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandMark } from "@/components/BrandMark";
import { Button, Hint, Screen, Typography } from "@/components/ui";
import { getCaptchaToken } from "@/lib/humanCheck";
import { formatIndianMobile } from "@/lib/phone";
import { useLightStatusBar } from "@/lib/statusBar";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";

const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

export default function OtpScreen() {
  useLightStatusBar();
  const styles = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const { phone, given } = useLocalSearchParams<{ phone: string; given?: string }>();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  // No code was just sent when the person already had one, so they can ask for one straight away.
  const [seconds, setSeconds] = useState(given ? 0 : RESEND_SECONDS);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  const verify = async (token: string) => {
    if (!phone || token.length !== OTP_LENGTH || loading) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      // A reviewer login (Console > Settings, production only) is tried when the code is not an SMS code.
      const { error: verifyError } = await verifyLoginCode(supabase, phone, token, "delivery");
      if (verifyError) {
        setError("That code did not match. Try again.");
        setCode("");
        input.current?.focus();
      }
      // On success the auth listener flips the route guard and the tabs mount.
    } catch {
      setError("Could not check the code. Check your internet connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (!phone || seconds > 0 || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      // Partners are created by the store: never create an account for an unknown number here.
      const { error: otpError } = await supabase.auth.signInWithOtp({ phone, options: otpOptions({ captchaToken: await getCaptchaToken(), shouldCreateUser: false }) });
      if (otpError) setError(/signups not allowed/i.test(otpError.message) ? "This number is not registered as a delivery partner. Contact your store." : loginCodeError(otpError, true));
      else {
        setSeconds(RESEND_SECONDS);
        setNotice("A new code is on its way.");
      }
    } catch {
      setError("Could not send a new code. Check your internet connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen background={c.page} keyboard padded={false} edges={["bottom"]}>
      {/* The dark bar with the brand (the Login-Rider-Code mockup). */}
      <View style={[styles.bar, { paddingTop: insets.top + 12 }]}>
        <BrandMark variant="horizontal" coin={36} />
        <Typography variant="heading" tone="onPrimary" weight="black" numberOfLines={1} style={styles.barTitle}>Partner login</Typography>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Change number">
          <Ionicons name="chevron-back" size={20} color={c.primaryInk} />
          <Typography variant="label" weight="heavy" tone="primary">Change number</Typography>
        </Pressable>
        <Typography variant="title" accessibilityRole="header">Enter the code</Typography>
        <Typography variant="body" tone="muted">
          {given ? "For" : "Sent to"} <Typography variant="body" weight="heavy">{phone ? formatIndianMobile(phone) : "your number"}</Typography>
        </Typography>
        <View style={styles.hint}>
          <Hint>6 digits, by SMS. On most phones it fills in by itself.</Hint>
        </View>

        {/* The real input lies over the boxes (invisible), so tapping, pasting and SMS autofill all work. */}
        <View style={styles.boxes}>
          {Array.from({ length: OTP_LENGTH }).map((_, i) => {
            const char = code[i] ?? "";
            const active = i === code.length;
            return (
              <View key={i} style={[styles.box, active && styles.boxActive, error && styles.boxError]} importantForAccessibility="no-hide-descendants">
                <Typography variant="title">{char}</Typography>
              </View>
            );
          })}
          <TextInput
            ref={input}
            value={code}
            onChangeText={(t) => {
              const digits = t.replace(/\D/g, "").slice(0, OTP_LENGTH);
              setCode(digits);
              // The red boxes and their message clear as soon as the partner retypes.
              if (digits !== code) setError(null);
              if (digits.length === OTP_LENGTH) void verify(digits);
            }}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            maxLength={OTP_LENGTH}
            autoFocus
            caretHidden
            accessibilityLabel="6-digit code"
            style={styles.overlay}
          />
        </View>
        {error ? <Typography variant="label" weight="bold" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}

        <Button title="Verify" size="xl" fullWidth loading={loading} disabled={code.length !== OTP_LENGTH} onPress={() => void verify(code)} style={styles.verify} />

        <Pressable onPress={() => void resend()} disabled={seconds > 0 || sending} style={styles.resend} accessibilityRole="button" accessibilityState={{ disabled: seconds > 0 || sending, busy: sending }}>
          <Typography variant="body" weight="heavy" tone={seconds > 0 || sending ? "muted" : "primary"} center>
            {sending ? "Sending…" : seconds > 0 ? `Resend code in ${seconds}s` : "Resend code"}
          </Typography>
        </Pressable>
        {notice ? <Typography variant="label" weight="bold" tone="success" center accessibilityLiveRegion="polite">{notice}</Typography> : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { backgroundColor: c.primaryDark, flexDirection: "row", alignItems: "center", gap: t.space.md, paddingHorizontal: t.space.gutter, paddingBottom: 14 },
    barTitle: { flex: 1, textAlign: "right" },
    body: { padding: t.space.gutter, paddingBottom: t.space.xxl, gap: t.space.xs },
    back: { flexDirection: "row", alignItems: "center", gap: 2, marginLeft: -4, marginBottom: t.space.md, minHeight: t.touch, alignSelf: "flex-start" },
    hint: { marginTop: t.space.md },
    boxes: { flexDirection: "row", gap: t.space.sm, marginTop: t.space.xl, marginBottom: t.space.md },
    box: {
      flex: 1,
      aspectRatio: 0.85,
      borderRadius: t.radius.card - 2,
      borderWidth: 1,
      borderColor: c.line,
      backgroundColor: c.card,
      alignItems: "center",
      justifyContent: "center",
    },
    boxActive: { borderColor: c.primaryInk, borderWidth: 1.5 },
    boxError: { borderColor: c.dangerInk, backgroundColor: c.dangerTint },
    overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, color: "transparent", fontSize: 1 },
    verify: { marginTop: t.space.lg },
    resend: { marginTop: t.space.md, minHeight: t.touch, justifyContent: "center" },
  }),
);
