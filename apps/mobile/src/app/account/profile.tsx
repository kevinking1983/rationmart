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
import { word } from "@ration/shared/src/words";

export default function ProfileScreen() {
  const profile = useAuth((s) => s.profile);
  return (
    <Screen scroll keyboard edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.yourProfile") }} />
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
  // money build (0161): the reward is a setting (Console > Settings > Wallet). leftovers build: the words say it is
  // wallet money for both once the first order is delivered (point 16), never a discount.
  const rewardPaise = useReferralReward();

  const applyReferral = async () => {
    const code = referral.trim().toUpperCase();
    if (!code) return setReferralMsg({ text: word("account.enterAReferralCode"), ok: false });
    setApplying(true);
    setReferralMsg(null);
    try {
      const { data, error: e } = await supabase.rpc("apply_referral_code", { p_code: code });
      if (e) throw e;
      setReferralMsg(
        data
          ? { text: word("account.referralAppliedYouBothGet", { value: rewardPaise ? formatInr(rewardPaise) : word("account.aReward") }), ok: true }
          : { text: word("account.thatCodeIsNot"), ok: false },
      );
    } catch {
      setReferralMsg({ text: word("account.couldNotApplyThe"), ok: false });
    } finally {
      setApplying(false);
    }
  };

  const save = async () => {
    if (!profile) return setError(word("account.yourProfileIsStill"));
    const cleanEmail = email.trim();
    if (name.trim().length < 2) return setError(word("account.enterYourName"));
    if (cleanEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) return setError(word("account.enterAValidEmail"));
    setSaving(true);
    setError(null);
    try {
      const { error: e } = await supabase.from("profiles").update({ full_name: name.trim(), email: cleanEmail || null }).eq("id", profile.id);
      if (e) throw e;
      await refreshProfile();
      goBack("/(tabs)/account");
    } catch {
      setError(word("account.couldNotSaveCheck"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {profile && !profile.phone ? <AddPhone onAdded={refreshProfile} /> : null}
      <Typography tone="muted" style={{ marginBottom: spacing.lg }}>{word("account.yourNameIsUsed")}</Typography>
      <TextField label={word("account.fullName")} value={name} onChangeText={setName} autoCapitalize="words" textContentType="name" autoComplete="name" />
      <TextField
        label={word("account.linkYourEmailOptional")}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        textContentType="emailAddress"
        autoComplete="email"
      />
      {error ? <Typography variant="label" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <Button title={word("common.save")} variant="accent" size="lg" fullWidth loading={saving} onPress={save} style={{ marginTop: spacing.xl }} />

      <Typography variant="heading" accessibilityRole="header" style={{ marginTop: spacing.xxxl, marginBottom: spacing.sm }}>{word("account.haveAReferralCode")}</Typography>
      <TextField
        accessibilityLabel={word("account.referralCode")}
        placeholder={word("account.referralCode")}
        value={referral}
        onChangeText={(v) => {
          setReferral(v);
          setReferralMsg(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        error={referralMsg && !referralMsg.ok ? referralMsg.text : null}
        hint={referralMsg?.ok ? referralMsg.text : word("account.appliesOnceBeforeYour")}
      />
      <Button title={word("account.applyCode")} variant="secondary" fullWidth loading={applying} onPress={applyReferral} style={{ marginTop: spacing.sm }} />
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
      setError(e instanceof PhoneError ? e.message : word("account.somethingWentWrongCheck"));
    } finally {
      setLoading(false);
    }
  };
  const send = () => {
    const e164 = normaliseIndianMobile(phone);
    if (!e164) return setError(word("common.enterAValid10"));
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
      <Typography variant="heading" accessibilityRole="header" style={{ marginBottom: spacing.xs }}>{word("account.addYourPhoneNumber")}</Typography>
      <Typography tone="muted" style={{ marginBottom: spacing.md }}>
        {sent ? word("account.enterTheCodeWe", { sent: formatIndianMobile(sent) }) : word("account.soYouCanLogIn")}
      </Typography>
      {!sent ? (
        <>
          <TextField
            label={word("common.mobileNumber")}
            keyboardType="number-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            maxLength={10}
            placeholder="98765 43210"
            value={phone}
            onChangeText={(t) => setPhone(t.replace(/\D/g, ""))}
            error={error}
          />
          <Button title={word("account.sendCode")} variant="secondary" fullWidth loading={loading} onPress={send} style={{ marginTop: spacing.sm, marginBottom: spacing.xxxl }} />
        </>
      ) : (
        <>
          <TextField
            label={word("common.n6DigitCode")}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            maxLength={6}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
            error={error}
          />
          <Button title={word("common.verify")} variant="secondary" fullWidth loading={loading} disabled={code.length !== 6} onPress={verify} style={{ marginTop: spacing.sm }} />
          <Button title={word("common.changeNumber")} variant="ghost" fullWidth onPress={() => { setSent(null); setCode(""); setError(null); }} style={{ marginBottom: spacing.xxxl }} />
        </>
      )}
    </>
  );
}
