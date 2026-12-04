import { Stack } from "expo-router";
import { formatInr } from "@ration/shared";
import { useState } from "react";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { PhoneError, launchApi } from "@/lib/api/launch";
import { useReferralReward } from "@/lib/api/wallet";
import { goBack } from "@/lib/nav";
import { formatIndianMobile, normaliseIndianMobile } from "@/lib/phone";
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
  // money build (0161): the reward is a setting (Console > Settings > Wallet).
  const rewardPaise = useReferralReward();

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
          ? { text: `Referral applied. You both get ${rewardPaise ? formatInr(rewardPaise) : "a reward"} after your first delivered order.`, ok: true }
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
      {profile && !profile.phone ? <AddPhone onAdded={refreshProfile} /> : null}
      <Typography tone="muted" style={{ marginBottom: spacing.lg }}>Your name is used on invoices and by the delivery partner.</Typography>
      <TextField label="Full name" value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" autoComplete="name" />
      <TextField
        label="Link your email (optional)"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        textContentType="emailAddress"
        autoComplete="email"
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

/** An account made without a phone number (the event guests of before 0132) adds it here; the account stays the same. */
function AddPhone({ onAdded }: { onAdded: () => Promise<void> }) {
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof PhoneError ? e.message : "Something went wrong. Check your internet connection and try again.");
    } finally {
      setLoading(false);
    }
  };
  const send = () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) return setError("Enter a valid 10-digit Indian mobile number");
    void run(async () => {
      await launchApi.addPhone(e164);
      setSent(e164);
    });
  };
  const verify = () => {
    if (!sent || code.length !== 6) return;
    void run(async () => {
      await launchApi.verifyPhone(sent, code);
      await onAdded();
    });
  };

  return (
    <>
      <Typography variant="heading" accessibilityRole="header" style={{ marginBottom: spacing.xs }}>Add your phone number</Typography>
      <Typography tone="muted" style={{ marginBottom: spacing.md }}>
        {sent ? `Enter the code we sent to ${formatIndianMobile(sent)}.` : "So you can log in with it and get order updates. Your account stays the same."}
      </Typography>
      {!sent ? (
        <>
          <TextField
            label="Mobile number"
            keyboardType="number-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            maxLength={10}
            placeholder="98765 43210"
            value={phone}
            onChangeText={(t) => setPhone(t.replace(/\D/g, ""))}
            error={error}
          />
          <Button title="Send code" variant="secondary" fullWidth loading={loading} onPress={send} style={{ marginTop: spacing.sm, marginBottom: spacing.xxxl }} />
        </>
      ) : (
        <>
          <TextField
            label="6-digit code"
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            maxLength={6}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
            error={error}
          />
          <Button title="Verify" variant="secondary" fullWidth loading={loading} disabled={code.length !== 6} onPress={verify} style={{ marginTop: spacing.sm }} />
          <Button title="Change number" variant="ghost" fullWidth onPress={() => { setSent(null); setCode(""); setError(null); }} style={{ marginBottom: spacing.xxxl }} />
        </>
      )}
    </>
  );
}
