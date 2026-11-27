import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { EventSignUpError, launchApi } from "@/lib/api/launch";
import { getCaptchaToken } from "@/lib/humanCheck";
import { goBack } from "@/lib/nav";

/** The launch event: guests sign up with their name and the event code, without a phone number. */
export default function EventCodeScreen() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (name.trim().length < 2) return setError("Enter your name");
    if (!code.trim()) return setError("Enter the event code");
    setError(null);
    setLoading(true);
    try {
      await launchApi.eventSignUp({ code, name, captchaToken: await getCaptchaToken() });
      // On success the auth listener flips the route guard and the tabs mount.
    } catch (e) {
      setError(e instanceof EventSignUpError ? e.message : "Could not sign up. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen keyboard>
      <Pressable onPress={() => goBack("/(auth)/login")} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Log in with your phone number instead">
        <Typography variant="label" tone="muted">‹ Log in with your phone number</Typography>
      </Pressable>
      <Typography variant="title">Join with an event code</Typography>
      <Typography variant="body" tone="muted" style={{ marginBottom: spacing.lg }}>
        No phone number needed. You can add it later in your profile.
      </Typography>
      <TextField label="Your name" value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" autoComplete="name" maxLength={80} autoFocus />
      <TextField
        label="Event code"
        value={code}
        onChangeText={(t) => {
          setCode(t);
          setError(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={40}
        error={error}
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <Button title="Join" variant="accent" size="lg" fullWidth loading={loading} onPress={submit} style={{ marginTop: spacing.xl }} />
      <Typography variant="caption" tone="muted" center style={{ marginTop: spacing.lg }}>
        By continuing you agree to the RationMart Terms of Service and Privacy Policy.
      </Typography>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { marginBottom: spacing.xl },
});
