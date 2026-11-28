import Ionicons from "@expo/vector-icons/Ionicons";
import { loginCodeError, requestLoginCode, verifyLoginCode } from "@ration/api";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Screen, Typography } from "@/components/ui";
import { formatIndianMobile } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";

const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

/** The SMS code (mockups Login-Customer-Code and -CodeWrong). */
export default function OtpScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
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
      // Straight to the login service: the app never asks for the "are you human?" check.
      const { error: otpError } = await requestLoginCode(supabase, phone);
      if (otpError) {
        setError(otpError.message ? loginCodeError(otpError, true) : "Could not send a code. Try again in a moment.");
        return;
      }
      setSeconds(RESEND_SECONDS);
      setNotice("A new code is on its way.");
    } catch {
      setError("Could not send a code. Try again in a moment.");
    } finally {
      setSending(false);
    }
  };

  const shown = phone ? formatIndianMobile(phone) : "your number";
  return (
    <Screen keyboard scroll>
      <Pressable onPress={() => goBack("/(auth)/login")} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Change number">
        <Ionicons name="chevron-back" size={18} color={c.primaryInk} />
        <Typography variant="label" tone="primary" weight="heavy">Change number</Typography>
      </Pressable>
      <View style={styles.head}>
        <View style={styles.icon}>
          <Ionicons name="chatbox-ellipses-outline" size={26} color={c.mintInk} />
        </View>
        <View style={styles.headText}>
          <Typography variant="title" accessibilityRole="header">Enter the code</Typography>
          <Typography variant="body" tone="muted">
            {given ? "For " : "Sent to "}
            <Typography variant="body" weight="heavy">{shown}</Typography>
          </Typography>
        </View>
      </View>
      <View style={styles.info}>
        <Ionicons name="chatbox-ellipses-outline" size={18} color={c.mintInk} />
        <Typography variant="caption" style={styles.infoText}>
          {given ? "Enter the 6-digit code you were given. Need one? Tap Send me a code." : "We sent a 6-digit code by SMS. On most phones it fills in by itself."}
        </Typography>
      </View>

      {/* The real input lies (invisibly) over the boxes, so a tap focuses it and long-press pastes. */}
      <View style={styles.boxes}>
        {Array.from({ length: OTP_LENGTH }).map((_, i) => {
          const char = code[i] ?? "";
          const active = i === code.length && !error;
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
      {error ? <Typography variant="label" tone="danger" weight="heavy" accessibilityLiveRegion="polite">{error}</Typography> : null}

      <Button title="Verify" variant="accent" size="lg" fullWidth loading={loading} disabled={code.length !== OTP_LENGTH} onPress={() => verify(code)} style={styles.verify} />

      <Pressable
        onPress={resend}
        disabled={seconds > 0 || sending}
        style={styles.resend}
        accessibilityRole="button"
        accessibilityState={{ disabled: seconds > 0 || sending, busy: sending }}
      >
        <Typography variant="label" weight="heavy" tone={seconds > 0 || sending ? "muted" : "gold"} center>
          {sending ? "Sending…" : seconds > 0 ? `Resend code in ${seconds}s` : given ? "Send me a code" : "Resend code"}
        </Typography>
      </Pressable>
      {notice ? <Typography variant="label" tone="mint" weight="heavy" center accessibilityLiveRegion="polite">{notice}</Typography> : null}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    back: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: t.touch, marginBottom: t.space.md, alignSelf: "flex-start" },
    head: { flexDirection: "row", alignItems: "center", gap: t.space.md },
    icon: { width: 52, height: 52, borderRadius: t.radius.card, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    headText: { flex: 1 },
    info: { flexDirection: "row", gap: t.space.sm, alignItems: "flex-start", backgroundColor: c.mint, borderRadius: t.radius.card, padding: t.space.md, marginTop: t.space.lg },
    infoText: { flex: 1, color: c.ink },
    boxes: { flexDirection: "row", gap: t.space.sm, marginVertical: t.space.xxl, position: "relative" },
    box: {
      flex: 1,
      aspectRatio: 0.85,
      borderRadius: t.radius.card,
      borderWidth: 1,
      borderColor: c.line,
      backgroundColor: c.card,
      alignItems: "center",
      justifyContent: "center",
    },
    boxActive: { borderColor: c.primaryInk, borderWidth: 1.5 },
    boxError: { borderColor: c.dangerInk, backgroundColor: c.dangerTint },
    overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, color: "transparent", fontSize: 1 },
    verify: { marginTop: t.space.xl },
    resend: { marginTop: t.space.md, paddingVertical: t.space.md, minHeight: t.touch, justifyContent: "center" },
  }),
);
