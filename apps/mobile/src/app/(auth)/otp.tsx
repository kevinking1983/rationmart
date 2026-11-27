import { loginCodeError, otpOptions, verifyLoginCode } from "@ration/api";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Screen, Typography } from "@/components/ui";
import { fontSize, fontWeight, radius, spacing } from "@/constants/theme";
import { getCaptchaToken } from "@/lib/humanCheck";
import { formatIndianMobile } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { goBack } from "@/lib/nav";
import { makeStyles } from "@/lib/theme";

const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

export default function OtpScreen() {
  const styles = useStyles();
  const { phone, given } = useLocalSearchParams<{ phone: string; given?: string }>();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // No code was just sent when the person already had one, so they can ask for one straight away.
  const [seconds, setSeconds] = useState(given ? 0 : RESEND_SECONDS);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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
      const { error: verifyError } = await verifyLoginCode(supabase, phone, token, "customer");
      if (verifyError) {
        setError("That code did not match. Check it and try again.");
        setCode("");
        input.current?.focus();
      }
      // On success the auth listener flips the route guards: the login screens close, back to where
      // the person was (the shop, the cart), and the root layout goes on to what they asked for.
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
      const { error: otpError } = await supabase.auth.signInWithOtp({ phone, options: otpOptions({ captchaToken: await getCaptchaToken() }) });
      if (otpError) throw otpError;
      setSeconds(RESEND_SECONDS);
      setNotice("A new code is on its way.");
    } catch (e) {
      setError(e instanceof Error && e.message ? loginCodeError(e, true) : "Could not send a code. Try again in a moment.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen keyboard>
      <Pressable onPress={() => goBack("/(auth)/login")} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Change number">
        <Typography variant="label" tone="muted">‹ Change number</Typography>
      </Pressable>
      <Typography variant="title">Enter the code</Typography>
      <Typography variant="body" tone="muted">
        {given ? "For" : "Sent to"} {phone ? formatIndianMobile(phone) : "your number"}
      </Typography>

      {/* The real input lies (invisibly) over the boxes, so a tap focuses it and long-press pastes. */}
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
            setError(null);
            if (digits.length === OTP_LENGTH) void verify(digits);
          }}
          editable={!loading}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          maxLength={OTP_LENGTH}
          autoFocus
          caretHidden
          accessibilityLabel={`Code, ${OTP_LENGTH} digits`}
          style={styles.overlay}
        />
      </View>
      {error ? <Typography variant="label" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      {notice ? <Typography variant="label" tone="success" accessibilityLiveRegion="polite">{notice}</Typography> : null}

      <Button title="Verify" variant="accent" size="lg" fullWidth loading={loading} disabled={code.length !== OTP_LENGTH} onPress={() => verify(code)} style={{ marginTop: spacing.xl }} />

      <Pressable
        onPress={resend}
        disabled={seconds > 0 || sending}
        style={styles.resend}
        accessibilityRole="button"
        accessibilityState={{ disabled: seconds > 0 || sending, busy: sending }}
      >
        <Typography variant="label" tone={seconds > 0 || sending ? "muted" : "accent"} center>
          {sending ? "Sending…" : seconds > 0 ? `Resend code in ${seconds}s` : given ? "Send me a code" : "Resend code"}
        </Typography>
      </Pressable>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    back: { marginBottom: spacing.xl },
    boxes: { flexDirection: "row", gap: spacing.sm, marginVertical: spacing.xxl, position: "relative" },
    box: {
      flex: 1,
      aspectRatio: 0.85,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.line,
      backgroundColor: c.card,
      alignItems: "center",
      justifyContent: "center",
    },
    boxActive: { borderColor: c.primaryInk, borderWidth: 1.5 },
    boxError: { borderColor: c.dangerInk },
    overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, color: "transparent", fontSize: 1 },
    resend: { marginTop: spacing.lg, paddingVertical: spacing.md, minHeight: 44, justifyContent: "center" },
    label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  }),
);
