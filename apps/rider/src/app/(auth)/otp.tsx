import { loginCodeError, otpOptions, verifyLoginCode } from "@ration/api";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Screen, Typography } from "@/components/ui";
import { getCaptchaToken } from "@/lib/humanCheck";
import { formatIndianMobile } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";

const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

export default function OtpScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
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
    <Screen background={c.page} keyboard edges={["top", "bottom"]}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Change number">
        <Typography variant="label" weight="bold" tone="primary">‹ Change number</Typography>
      </Pressable>
      <Typography variant="title" accessibilityRole="header">Enter the code</Typography>
      <Typography variant="body" tone="muted">
        {given ? "For" : "Sent to"} {phone ? formatIndianMobile(phone) : "your number"}
      </Typography>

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
      {error ? <Typography variant="label" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      {notice ? <Typography variant="label" tone="success" accessibilityLiveRegion="polite">{notice}</Typography> : null}

      <Button title="Verify" size="xl" fullWidth loading={loading} disabled={code.length !== OTP_LENGTH} onPress={() => void verify(code)} style={styles.verify} />

      <Pressable onPress={() => void resend()} disabled={seconds > 0 || sending} style={styles.resend} accessibilityRole="button" accessibilityState={{ disabled: seconds > 0 || sending, busy: sending }}>
        <Typography variant="label" weight="bold" tone={seconds > 0 || sending ? "muted" : "primary"} center>
          {sending ? "Sending…" : seconds > 0 ? `Resend code in ${seconds}s` : "Resend code"}
        </Typography>
      </Pressable>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    back: { marginBottom: t.space.xl, minHeight: t.touch, justifyContent: "center", alignSelf: "flex-start" },
    boxes: { flexDirection: "row", gap: t.space.sm, marginVertical: t.space.xxl },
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
    boxError: { borderColor: c.dangerInk },
    overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, color: "transparent", fontSize: 1 },
    verify: { marginTop: t.space.xl },
    resend: { marginTop: t.space.lg, minHeight: t.touch, justifyContent: "center" },
  }),
);
