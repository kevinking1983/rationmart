import { Stack } from "expo-router";
import { useState } from "react";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { goBack } from "@/lib/nav";
import { supabase } from "@/lib/supabase";
import { useAuth, type Profile } from "@/stores/auth";

export default function ProfileScreen() {
  const profile = useAuth((s) => s.profile);
  return (
    <Screen scroll keyboard edges={["bottom"]}>
      <Stack.Screen options={{ title: "Your profile" }} />
      {/* Remount when the profile arrives, so the fields start from the saved values. */}
      <ProfileForm key={profile?.id ?? "loading"} profile={profile} />
    </Screen>
  );
}

function ProfileForm({ profile }: { profile: Profile | null }) {
  const refreshProfile = useAuth((s) => s.refreshProfile);
  const [name, setName] = useState(profile?.full_name ?? "");
  const [email, setEmail] = useState(profile?.email ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [referral, setReferral] = useState("");
  const [applying, setApplying] = useState(false);
  const [referralMsg, setReferralMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const applyReferral = async () => {
    const code = referral.trim().toUpperCase();
    if (!code) return setReferralMsg({ text: "Enter a referral code.", ok: false });
    setApplying(true);
    setReferralMsg(null);
    try {
      const { data, error: e } = await supabase.rpc("apply_referral_code", { p_code: code });
      if (e) throw e;
      setReferralMsg(
        data
          ? { text: "Referral applied. You both get ₹50 after your first delivered order.", ok: true }
          : { text: "That code is not valid, or you have already used one.", ok: false },
      );
    } catch {
      setReferralMsg({ text: "Could not apply the code. Check your internet connection and try again.", ok: false });
    } finally {
      setApplying(false);
    }
  };

  const save = async () => {
    if (!profile) return setError("Your profile is still loading. Try again in a moment.");
    const cleanEmail = email.trim();
    if (name.trim().length < 2) return setError("Enter your name");
    if (cleanEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) return setError("Enter a valid email address");
    setSaving(true);
    setError(null);
    try {
      const { error: e } = await supabase.from("profiles").update({ full_name: name.trim(), email: cleanEmail || null }).eq("id", profile.id);
      if (e) throw e;
      await refreshProfile();
      goBack("/(tabs)/account");
    } catch {
      setError("Could not save. Check your internet connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Typography tone="muted" style={{ marginBottom: spacing.lg }}>Your name is used on invoices and by the delivery partner.</Typography>
      <TextField label="Full name" value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" autoComplete="name" />
      <TextField
        label="Email (optional)"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        textContentType="emailAddress"
        autoComplete="email"
        hint="For order invoices"
      />
      {error ? <Typography variant="label" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <Button title="Save" variant="accent" size="lg" fullWidth loading={saving} onPress={save} style={{ marginTop: spacing.xl }} />

      <Typography variant="heading" accessibilityRole="header" style={{ marginTop: spacing.xxxl, marginBottom: spacing.sm }}>Have a referral code?</Typography>
      <TextField
        accessibilityLabel="Referral code"
        placeholder="Referral code"
        value={referral}
        onChangeText={(v) => {
          setReferral(v);
          setReferralMsg(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        error={referralMsg && !referralMsg.ok ? referralMsg.text : null}
        hint={referralMsg?.ok ? referralMsg.text : "Applies once, before your first delivered order"}
      />
      <Button title="Apply code" variant="secondary" fullWidth loading={applying} onPress={applyReferral} style={{ marginTop: spacing.sm }} />
    </>
  );
}
