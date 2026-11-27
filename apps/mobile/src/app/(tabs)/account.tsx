import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Alert, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";

import { APP_VERSION } from "@/components/AppUpdate";
import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { LoginPrompt } from "@/components/LoginPrompt";
import { AppearanceSettings } from "@/components/preferences/Appearance";
import { Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { formatIndianMobile } from "@/lib/phone";
import { useAuth } from "@/stores/auth";
import { NAME_LANG_LABEL, useNameLang, type NameLang } from "@/stores/language";
import { brandMark, companyLineOf, formatInr } from "@ration/shared";
import { assistantLanguage, LANGUAGE_CHOICE_SHOWN, LOCAL_ITEM_NAMES_SHOWN } from "@ration/api";

import { accountApi } from "@/lib/api/account";
import { useAiFeature } from "@/lib/api/ai";
import { useCompany } from "@/lib/api/company";
import { useMyDues } from "@/lib/api/door";
import { useWalletOn } from "@/lib/api/wallet";
import { registerForPush, usePushAllowed } from "@/lib/push";
import { useAssistantLang } from "@/stores/voice";

interface RowProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  onPress: () => void;
  danger?: boolean;
}

function Row({ icon, title, subtitle, onPress, danger }: RowProps) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
      android_ripple={{ color: colors.primaryTint }}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
    >
      <Ionicons name={icon} size={22} color={danger ? colors.danger : colors.primary} />
      <View style={{ flex: 1 }}>
        <Typography variant="label" weight="medium" tone={danger ? "danger" : "default"}>{title}</Typography>
        {subtitle ? <Typography variant="caption" tone="muted">{subtitle}</Typography> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

export default function AccountScreen() {
  const assistantOn = useAiFeature("voice_order");
  const assistantLang = useAssistantLang();
  const { lang: nameLang, setLang: setNameLang } = useNameLang();
  // Item names in another language: hidden until the language upgrade (LOCAL_ITEM_NAMES_SHOWN, decided 25 Nov 2026).
  const chooseNameLang = () =>
    Alert.alert("Item names", "Also show item names in another language.", [
      ...(Object.keys(NAME_LANG_LABEL) as NameLang[]).map((l) => ({ text: NAME_LANG_LABEL[l], onPress: () => setNameLang(l) })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  const profile = useAuth((s) => s.profile);
  const signedIn = useAuth((s) => s.status === "signed_in");
  const dues = useMyDues();
  // Wallet build (0114): the wallet, its rewards and its screen show only while the Wallet switch is On.
  const walletOn = useWalletOn();
  // Notifications off on this phone: one tap asks kindly, or offers "Open settings" when Android blocked them.
  const userId = useAuth((s) => s.session?.user.id);
  const [pushAllowed, recheckPush] = usePushAllowed();
  const turnOnPush = async () => {
    if (userId) await registerForPush(userId, { ask: "tap" });
    recheckPush();
  };
  // Allowed in the phone's settings and back: register this phone now, not at the next app start.
  const pushWasOff = useRef(false);
  useEffect(() => {
    if (pushAllowed === false) pushWasOff.current = true;
    else if (pushAllowed && pushWasOff.current && userId) {
      pushWasOff.current = false;
      void registerForPush(userId);
    }
  }, [pushAllowed, userId]);
  const signOut = useAuth((s) => s.signOut);
  const code = profile?.referral_code ?? "";
  // A deletion asked for (here, on the website or by support) waits the grace days: "Keep my account" stops it (0112).
  const qc = useQueryClient();
  const deletion = useQuery({ queryKey: ["account-deletion", userId], queryFn: accountApi.mine, enabled: signedIn && !!userId });
  const keepAccount = () =>
    void accountApi.cancel().then(
      () => void qc.invalidateQueries({ queryKey: ["account-deletion", userId] }),
      () => Alert.alert("Could not keep it", "Check your internet connection and try again."),
    );

  const share = async () => {
    if (!code) return;
    await Share.share({ message: `Get groceries in minutes with RationMart. Use my code ${code} for ₹50 off your first order.` }).catch(() => undefined);
  };

  const copy = async () => {
    if (!code) return;
    try {
      await Clipboard.setStringAsync(code);
      Alert.alert("Copied", "Your referral code is on the clipboard.");
    } catch {
      Alert.alert("Could not copy", `Your code is ${code}.`);
    }
  };
  const bottomSpace = useCartBarSpace({ inTabs: true });
  // The brand line under the app version (brandlegal build): "RationMart, a brand of ...".
  const company = useCompany();
  const footer = (
    <View style={{ marginTop: spacing.lg, gap: spacing.xs }}>
      <Typography variant="caption" tone="muted" center>{brandMark(company)} v{APP_VERSION ?? ""}</Typography>
      <Typography variant="caption" tone="muted" center>{companyLineOf(company)}</Typography>
    </View>
  );

  const legal = (
    <View style={styles.group}>
      <Row icon="document-text-outline" title="Terms of service" onPress={() => router.push({ pathname: "/account/legal", params: { page: "terms" } })} />
      <Row icon="shield-checkmark-outline" title="Privacy policy" onPress={() => router.push({ pathname: "/account/legal", params: { page: "privacy" } })} />
      <Row icon="refresh-outline" title="Refund and cancellation policy" onPress={() => router.push({ pathname: "/account/legal", params: { page: "refunds" } })} />
      <Row icon="bicycle-outline" title="Shipping and delivery policy" onPress={() => router.push({ pathname: "/account/legal", params: { page: "shipping" } })} />
      <Row icon="business-outline" title={`About ${company.brand}`} subtitle="Company details and how to reach us" onPress={() => router.push("/account/about")} />
    </View>
  );

  // A visitor (explore without logging in): what an account gives, how to reach us, the terms.
  if (!signedIn) {
    return (
      <Screen padded={false}>
        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: bottomSpace }]} showsVerticalScrollIndicator={false}>
          <LoginPrompt
            card
            icon="person-circle-outline"
            title="Your RationMart account"
            body={`Log in with your phone number to order, follow your deliveries${walletOn ? ", use your wallet" : ""} and get help. Your cart comes with you.`}
          />
          <View style={styles.group}>
            {LOCAL_ITEM_NAMES_SHOWN ? <Row icon="language-outline" title="Item names" subtitle={NAME_LANG_LABEL[nameLang]} onPress={chooseNameLang} /> : null}
            <Row icon="call-outline" title="Contact us" subtitle="Call or chat with us" onPress={() => router.push("/account/support")} />
          </View>
          {/* Theme build: Settings > Appearance and Easy mode (the Account redesign places it). */}
          <AppearanceSettings />
          {legal}
          {footer}
        </ScrollView>
        <CartBar inTabs />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: bottomSpace }]} showsVerticalScrollIndicator={false}>
        <Pressable
          onPress={() => router.push("/account/profile")}
          style={styles.profile}
          accessibilityRole="button"
          accessibilityLabel={`${profile?.full_name ?? "Add your name"}. Edit profile`}
        >
          <View style={styles.avatar}>
            <Typography variant="title" tone="onPrimary">{(profile?.full_name ?? "R").charAt(0).toUpperCase()}</Typography>
          </View>
          <View style={{ flex: 1 }}>
            <Typography variant="heading">{profile?.full_name ?? "Add your name"}</Typography>
            <Typography variant="caption" tone="muted">{profile?.phone ? formatIndianMobile(profile.phone) : ""}</Typography>
          </View>
          <Ionicons name="create-outline" size={20} color={colors.textMuted} />
        </Pressable>

        {deletion.data?.waiting ? (
          <View style={styles.deleting}>
            <Typography variant="label" weight="semibold">{deletion.data.erase_after ? `Your account will be deleted on ${new Date(deletion.data.erase_after).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}.` : "You asked us to delete your account."}</Typography>
            <Typography variant="caption" tone="muted">Changed your mind? Keep it and nothing is deleted.</Typography>
            <Pressable onPress={keepAccount} style={styles.keep} accessibilityRole="button" accessibilityLabel="Keep my account">
              <Typography variant="label" weight="bold" tone="onPrimary">Keep my account</Typography>
            </Pressable>
          </View>
        ) : null}

        {walletOn ? <View style={styles.wallet}>
          <View style={{ flex: 1 }}>
            <Typography variant="caption" tone="onDark" style={{ opacity: 0.8 }}>RATIONMART WALLET</Typography>
            <Typography variant="title" tone="onDark">{formatInr(profile?.wallet_balance ?? 0)}</Typography>
            <Typography variant="caption" tone="onDark" style={{ opacity: 0.8 }}>Use it at checkout. Refunds come here only when you choose it</Typography>
          </View>
          <Pressable onPress={() => router.push("/account/wallet")} style={styles.walletCta} accessibilityRole="button" accessibilityLabel="Wallet history">
            <Typography variant="label" weight="bold" style={{ color: colors.textOnAccent }}>History</Typography>
          </Pressable>
        </View> : null}

        {/* The referral reward is wallet money: offered only while the wallet is On. */}
        {walletOn ? <View style={styles.referral}>
          <Ionicons name="gift-outline" size={24} color={colors.goldText} />
          <View style={{ flex: 1 }}>
            <Typography variant="label" weight="semibold">Refer friends, earn rewards</Typography>
            <Typography variant="caption" tone="muted">{code ? `Share code ${code} · they get ₹50 off, you get ₹50 after their first order` : "Your referral code is loading…"}</Typography>
          </View>
          <Pressable onPress={copy} disabled={!code} hitSlop={8} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Copy referral code" accessibilityState={{ disabled: !code }}>
            <Ionicons name="copy-outline" size={20} color={code ? colors.primary : colors.border} />
          </Pressable>
          <Pressable onPress={share} disabled={!code} hitSlop={8} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Share referral code" accessibilityState={{ disabled: !code }}>
            <Ionicons name="share-social-outline" size={20} color={code ? colors.primary : colors.border} />
          </Pressable>
        </View> : null}

        <View style={styles.group}>
          <Row icon="receipt-outline" title="Your orders" onPress={() => router.navigate("/(tabs)/orders")} />
          <Row icon="repeat-outline" title="Buy again" subtitle="Everything you ordered before, one tap to add" onPress={() => router.push("/buy-again")} />
          <Row icon="location-outline" title="Saved addresses" onPress={() => router.push("/location")} />
          {walletOn ? <Row icon="wallet-outline" title="Wallet and refunds" onPress={() => router.push("/account/wallet")} /> : null}
          {dues.data?.dues.length ? (
            <Row icon="alert-circle-outline" title="Dues" subtitle={dues.data.open_total > 0 ? `${formatInr(dues.data.open_total)} due · cash on delivery is off` : "Nothing due"} onPress={() => router.push("/account/dues")} />
          ) : null}
          <Row icon="calendar-outline" title="Monthly ration plan" subtitle="A month of staples within your budget" onPress={() => router.push("/account/plan")} />
          {LOCAL_ITEM_NAMES_SHOWN ? <Row icon="language-outline" title="Item names" subtitle={NAME_LANG_LABEL[nameLang]} onPress={chooseNameLang} /> : null}
          {assistantOn ? <Row icon="mic-outline" title="Shopping assistant" subtitle={LANGUAGE_CHOICE_SHOWN ? `Voice and language: ${assistantLanguage(assistantLang).native}` : "Voice and speaking aloud"} onPress={() => router.push("/account/assistant")} /> : null}
          <Row icon="bookmark-outline" title="What RationMart remembers" subtitle="Out-of-stock choices and shopping history" onPress={() => router.push("/account/memory")} />
          <Row icon="help-circle-outline" title="Help and support" subtitle="Chat with us about an order" onPress={() => router.push("/account/support")} />
          {pushAllowed === false ? (
            <Row icon="notifications-off-outline" title="Turn on notifications" subtitle="Know when your order is on its way and when support answers" onPress={() => void turnOnPush()} />
          ) : null}
        </View>

        {/* Theme build: Settings > Appearance and Easy mode (the Account redesign places it). */}
        <AppearanceSettings />

        {legal}

        <View style={styles.group}>
          <Row
            icon="log-out-outline"
            title="Log out"
            danger
            onPress={() => Alert.alert("Log out?", "Your cart and delivery location are cleared from this phone. You will need an OTP to log back in.", [{ text: "Cancel", style: "cancel" }, { text: "Log out", style: "destructive", onPress: () => void signOut() }])}
          />
          {deletion.data?.can_delete && !deletion.data.waiting ? (
            <Row icon="trash-outline" title="Delete my account" subtitle="Your orders and bills are kept as the law requires" danger onPress={() => router.push("/account/delete")} />
          ) : null}
        </View>
        {footer}
      </ScrollView>
      <CartBar inTabs />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.lg, gap: spacing.md },
  iconButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  profile: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  wallet: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.primaryDark, borderRadius: radius.lg, padding: spacing.lg },
  walletCta: { backgroundColor: colors.accent, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  referral: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.accentTint, borderRadius: radius.lg, padding: spacing.md },
  group: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  deleting: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.danger, backgroundColor: colors.dangerTint },
  keep: { alignSelf: "flex-start", marginTop: spacing.xs, backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: 40, justifyContent: "center" },
});
