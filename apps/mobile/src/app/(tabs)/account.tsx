import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Alert, Pressable, ScrollView, Share, StyleSheet, Switch, View } from "react-native";

import { accountHeaderLine, familyPeopleLine, monthlyListLine, notificationsSummary, referralLink, savedThisYear } from "@ration/api";
import { brandMark, companyLineOf, formatInr, type AppearanceMode } from "@ration/shared";

import { AccountHeader, QuickLinks, type QuickLink } from "@/components/account/AccountHeader";
import { RateLastOrder } from "@/components/account/RateLastOrder";
import { Group, SettingRow } from "@/components/account/SettingsList";
import { APP_VERSION } from "@/components/AppUpdate";
import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { SITE_URL } from "@/components/forOthers/api";
import { Button, Screen, Segmented, Typography } from "@/components/ui";
import { accountApi } from "@/lib/api/account";
import { useAiFeature } from "@/lib/api/ai";
import { useCompany } from "@/lib/api/company";
import { useMyDues } from "@/lib/api/door";
import { accountKeys, familyCartApi, myAccountApi } from "@/lib/api/myAccount";
import { useSections } from "@/lib/api/sections";
import { b2bOrdersApi, businessDetailsComplete, businessTypeLabel, useBusinessProfile, type BusinessProfile } from "@/lib/api/b2b";
import { useReferralReward, useWalletOn } from "@/lib/api/wallet";
import { askLogin } from "@/lib/login";
import { registerForPush, usePushAllowed } from "@/lib/push";
import { makeStyles, useLightStatusBar, useTheme } from "@/lib/theme";
import { useAppearanceStore } from "@/stores/appearance";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

const MODES: { value: AppearanceMode; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "auto", label: "Auto" },
];
const MODE_LINE: Record<AppearanceMode, string> = { light: "Always light", dark: "Always dark", auto: "Auto follows your phone" };

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { backgroundColor: c.page },
    notice: { marginHorizontal: 12, marginTop: 14, borderRadius: t.radius.box, padding: 14, gap: 6 },
    deleting: { backgroundColor: c.dangerTint },
    dues: { backgroundColor: c.cream },
    footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 20, marginHorizontal: 16 },
    signOut: { minHeight: t.touch, justifyContent: "center" },
    company: { marginTop: 4, marginHorizontal: 16 },
    visitor: { backgroundColor: c.primary, paddingHorizontal: 16, paddingTop: 22, paddingBottom: 22, borderBottomLeftRadius: t.radius.sheet, borderBottomRightRadius: t.radius.sheet, gap: 10 },
  }),
);

/**
 * Account and settings (mockup screen 8, the owner's yes of 28 Nov 2026), top to bottom: the green
 * header (savings this year, the monthly list), quick buttons, the one-tap rating of the last order,
 * For your family, Your shopping, Settings (Easy mode, Notifications, Appearance), Help and privacy,
 * Sign out. Rows that have nothing to show leave (the owner's rule 2). English only: no Language row (0096).
 */
export default function AccountScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  useLightStatusBar();
  const signedIn = useAuth((st) => st.status === "signed_in");
  const profile = useAuth((st) => st.profile);
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const signOut = useAuth((st) => st.signOut);
  const location = useLocation((st) => st.location);
  const setSection = useLocation((st) => st.setSection);
  const mode = useAppearanceStore((st) => st.mode);
  const setMode = useAppearanceStore((st) => st.setMode);
  const setEasyMode = useAppearanceStore((st) => st.setEasyMode);
  const company = useCompany();
  const walletOn = useWalletOn();
  const assistantOn = useAiFeature("voice_order");
  const bottomSpace = useCartBarSpace({ inTabs: true });
  const qc = useQueryClient();
  const on = signedIn && !!userId;

  // Each block reads its own data; one that fails or has nothing hides (never an error box here).
  const summary = useQuery({ queryKey: accountKeys.summary(userId), queryFn: myAccountApi.summary, enabled: on });
  const savings = useQuery({ queryKey: accountKeys.savingsYear(userId), queryFn: () => myAccountApi.savings("year"), enabled: on });
  const lastOrder = useQuery({ queryKey: accountKeys.lastOrder(userId), queryFn: myAccountApi.lastOrderToRate, enabled: on });
  const prefs = useQuery({ queryKey: accountKeys.notifications(userId), queryFn: myAccountApi.notifications.get, enabled: on });
  const family = useQuery({ queryKey: accountKeys.familyCart(userId), queryFn: familyCartApi.get, enabled: on });
  const requests = useQuery({ queryKey: accountKeys.requests(userId), queryFn: myAccountApi.myRequests, enabled: on });
  const deletion = useQuery({ queryKey: ["account-deletion", userId], queryFn: accountApi.mine, enabled: on });
  const dues = useMyDues();
  const b2b = useSections().data?.find((x) => x.channel === "b2b");
  // b2border (0151): the Business rows.
  const business = useBusinessProfile(signedIn && !!b2b?.is_enabled);
  const standing = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: signedIn && businessDetailsComplete(business.data) });

  // Notifications off on this phone: the Notifications row says so; allowed in the phone's settings
  // and back, this phone registers now, not at the next app start.
  const [pushAllowed] = usePushAllowed();
  const pushWasOff = useRef(false);
  useEffect(() => {
    if (pushAllowed === false) pushWasOff.current = true;
    else if (pushAllowed && pushWasOff.current && userId) {
      pushWasOff.current = false;
      void registerForPush(userId);
    }
  }, [pushAllowed, userId]);

  const keepAccount = () =>
    void accountApi.cancel().then(
      () => void qc.invalidateQueries({ queryKey: ["account-deletion", userId] }),
      () => Alert.alert("Could not keep it", "Check your internet connection and try again."),
    );

  // The referral reward is wallet money: offered only while the wallet is On (0114).
  const code = profile?.referral_code ?? "";
  // money build (0161): the reward is a setting (Console > Settings > Wallet).
  const rewardPaise = useReferralReward();
  const reward = rewardPaise ? formatInr(rewardPaise) : "a reward";
  const soonOn = useLocation((st) => !!st.openingSoon?.on);
  const soonCity = useLocation((st) => st.openingSoon?.city ?? "Hyderabad");
  const shareCode = () =>
    // Honest while Opening soon (waitlist build): no "in minutes" before a store opens.
    void Share.share({ message: `${soonOn ? `RationMart is opening soon in ${soonCity}.` : "Get groceries in minutes with RationMart."} Use my code ${code} for ${reward} off your first order: ${referralLink(SITE_URL, code)}` }).catch(() => undefined);

  const appearanceRow = (
    <SettingRow
      key="appearance"
      title="Appearance"
      subtitle={MODE_LINE[mode]}
      right={<Segmented options={MODES} value={mode} onChange={setMode} accessibilityLabel="Appearance" width={easyMode ? 190 : 168} />}
    />
  );
  const easyRow = (
    <SettingRow
      key="easy"
      title="Easy mode"
      subtitle="Bigger text, fewer buttons"
      right={<Switch value={easyMode} onValueChange={setEasyMode} trackColor={{ false: c.line, true: c.primary }} thumbColor={c.card} accessibilityLabel="Easy mode: bigger text, fewer buttons" />}
    />
  );
  const legalRow = <SettingRow key="legal" title="Terms, privacy and grievance officer" onPress={() => router.push("/account/legal")} />;
  const footer = (
    <>
      <Typography variant="caption" tone="muted" style={s.company}>{companyLineOf(company)}</Typography>
      <View style={{ height: 16 }} />
    </>
  );

  // A visitor: what an account gives, then the settings and help that need no login.
  if (!signedIn) {
    return (
      <Screen padded={false} background={c.primary}>
        <ScrollView style={s.scroll} contentContainerStyle={{ paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
          <View style={s.visitor}>
            <Typography variant="title" tone="onPrimary">Your RationMart account</Typography>
            <Typography variant="body" tone="onPrimaryMuted">
              Log in with your phone number to order, follow your deliveries, see what you save{walletOn ? ", use your wallet" : ""} and shop together with your family. Your cart comes with you.
            </Typography>
            <Button title="Log in or sign up" variant="accent" onPress={() => askLogin()} style={{ alignSelf: "flex-start" }} />
          </View>
          <Group label="Settings">
            {easyRow}
            {appearanceRow}
          </Group>
          <Group label="Help and privacy">
            <SettingRow title="Talk to us" subtitle="Chat, call or write to us" onPress={() => router.push("/account/support")} />
            {legalRow}
          </Group>
          <View style={s.footer}>
            <View />
            <Typography variant="caption" tone="muted">{brandMark(company)} v{APP_VERSION ?? ""}</Typography>
          </View>
          {footer}
        </ScrollView>
        <CartBar inTabs />
      </Screen>
    );
  }

  const name = profile?.full_name?.trim() || "Add your name";
  const area = location ? (location.addressId ? location.city : location.label.split(",")[0]) : null;
  const saved = savedThisYear(savings.data);
  const plan = monthlyListLine(summary.data?.plan);
  const household = family.data?.household ?? null;
  const openRequests = (requests.data ?? []).filter((r) => r.status === "open").length;
  const quick: QuickLink[] = [
    { key: "orders", label: "Orders", icon: "bag-handle-outline", onPress: () => router.navigate("/(tabs)/orders") },
    { key: "again", label: "Order again", icon: "refresh-outline", onPress: () => router.push("/buy-again") },
    { key: "addresses", label: "Addresses", icon: "location-outline", onPress: () => router.push("/account/addresses") },
    walletOn
      ? { key: "wallet", label: "Wallet", icon: "wallet-outline", onPress: () => router.push("/account/wallet") }
      : { key: "payments", label: "Payments", icon: "card-outline", onPress: () => router.push("/account/wallet") },
  ];

  return (
    <Screen padded={false} background={c.primary}>
      <ScrollView style={s.scroll} contentContainerStyle={{ paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        <AccountHeader
          name={name}
          line={accountHeaderLine(area, summary.data?.first_order_at)}
          saved={saved}
          plan={plan}
          onEdit={() => router.push("/account/profile")}
          onPlan={() => router.push("/account/plan")}
        />

        {deletion.data?.waiting ? (
          <View style={[s.notice, s.deleting]}>
            <Typography variant="label" weight="bold">
              {deletion.data.erase_after
                ? `Your account will be deleted on ${new Date(deletion.data.erase_after).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}.`
                : "You asked us to delete your account."}
            </Typography>
            <Typography variant="caption" tone="muted">Changed your mind? Keep it and nothing is deleted.</Typography>
            <Button title="Keep my account" size="sm" onPress={keepAccount} style={{ alignSelf: "flex-start" }} />
          </View>
        ) : null}

        {/* Cash on delivery is off while something is due: shown up here, where it is seen. */}
        {dues.data && dues.data.open_total > 0 ? (
          <Pressable onPress={() => router.push("/account/dues")} style={[s.notice, s.dues]} accessibilityRole="button">
            <Typography variant="label" weight="bold">{formatInr(dues.data.open_total)} is due from a missed delivery</Typography>
            <Typography variant="caption" tone="muted">Cash on delivery is back as soon as it is paid. Tap to see and pay.</Typography>
          </Pressable>
        ) : null}

        <QuickLinks links={quick} />

        {lastOrder.data && lastOrder.data.rating == null ? <RateLastOrder key={lastOrder.data.order_id} order={lastOrder.data} userId={userId} /> : null}

        <Group label="For your family">
          <SettingRow
            icon="people-outline"
            tint="cream"
            title="Family cart"
            subtitle={household ? familyPeopleLine(household.members) : "Everyone adds; one person pays"}
            value={household?.lines.length ? `${household.lines.length} ${household.lines.length === 1 ? "item" : "items"}` : null}
            onPress={() => router.push("/family")}
          />
          <SettingRow icon="heart-outline" tint="cream" title="Order for your parents" subtitle="Their address, your payment" onPress={() => router.push({ pathname: "/account/addresses", params: { kind: "family" } })} />
        </Group>

        <Group label="Your shopping">
          <SettingRow
            icon="list-outline"
            title="Monthly list"
            subtitle="Edit what comes every month"
            value={summary.data?.plan?.items ? `${summary.data.plan.items} ${summary.data.plan.items === 1 ? "item" : "items"}` : null}
            onPress={() => router.push("/account/plan")}
          />
          {/* morning build (0144): bookings, the calendar and the photo at the door. */}
          <SettingRow icon="sunny-outline" title="Morning deliveries" subtitle="Milk, bread and more at your door, 5:30 to 7 am" onPress={() => router.push("/account/morning")} />
          {easyMode ? null : (
            <SettingRow icon="add" title="Request a product" subtitle="We tell you when it arrives" value={openRequests ? `${openRequests} asked` : null} onPress={() => router.push("/account/requests")} />
          )}
          {!easyMode && b2b?.is_enabled ? (
            <SettingRow
              icon="business-outline"
              title={b2b.name || "RationMart Business"}
              subtitle="For shops, hotels and offices: GST bills, business prices"
              onPress={() => {
                setSection("b2b");
                router.navigate("/(tabs)");
              }}
            />
          ) : null}
          {/* b2border build (0151): the business form and standing orders (shown once the business is saved). */}
          {!easyMode && b2b?.is_enabled && business.data ? (
            <SettingRow icon="briefcase-outline" title="Business details" subtitle={businessLine(business.data)} onPress={() => router.push("/account/business")} />
          ) : null}
          {!easyMode && b2b?.is_enabled && businessDetailsComplete(business.data) ? (
            <SettingRow
              icon="repeat-outline"
              title="Standing orders"
              subtitle="The same order on the days you pick"
              value={standing.data?.standing.length ? `${standing.data.standing.length} active` : null}
              onPress={() => router.push("/account/standing")}
            />
          ) : null}
          <SettingRow icon="bookmark-outline" title="What RationMart remembers" subtitle="Your choices and shopping history" onPress={() => router.push("/account/memory")} />
          {dues.data?.dues.length && !(dues.data.open_total > 0) ? (
            <SettingRow icon="receipt-outline" title="Dues" subtitle="Nothing due now" onPress={() => router.push("/account/dues")} />
          ) : null}
          {!easyMode && walletOn && code ? (
            <SettingRow icon="gift-outline" title="Refer friends" subtitle={`Code ${code}: they get ${reward} off, you get ${reward} after their first order`} onPress={shareCode} accessibilityHint="Opens the share menu" />
          ) : null}
        </Group>

        <Group label="Settings">
          {easyRow}
          <SettingRow
            title="Notifications"
            subtitle={pushAllowed === false ? "Off on this phone. Tap to turn on" : (notificationsSummary(prefs.data) ?? "Order updates and offers")}
            onPress={() => router.push("/account/notifications")}
          />
          {assistantOn ? <SettingRow title="Voice assistant" subtitle="Say “Mira”, and answers out loud" onPress={() => router.push("/account/assistant")} /> : null}
          {appearanceRow}
        </Group>

        <Group label="Help and privacy">
          <SettingRow title="Talk to us" subtitle="Chat with us, call or write" onPress={() => router.push("/account/support")} />
          <SettingRow title="Your data" subtitle="See what we keep about you" onPress={() => router.push("/account/data")} />
          {deletion.data?.can_delete && !deletion.data.waiting ? (
            <SettingRow title="Delete my account" subtitle="Your bills stay, as the law requires" danger onPress={() => router.push("/account/delete")} />
          ) : null}
          {legalRow}
        </Group>

        <View style={s.footer}>
          <Pressable
            onPress={() => Alert.alert("Sign out?", "Your cart, delivery location, searches and saved photos are cleared from this phone. Your language and theme stay. You will need an OTP to log back in.", [{ text: "Cancel", style: "cancel" }, { text: "Sign out", style: "destructive", onPress: () => void signOut() }])}
            hitSlop={8}
            style={s.signOut}
            accessibilityRole="button"
          >
            <Typography variant="caption" tone="danger" weight="bold">Sign out</Typography>
          </Pressable>
          <Typography variant="caption" tone="muted">{brandMark(company)} v{APP_VERSION ?? ""}</Typography>
        </View>
        {footer}
      </ScrollView>
      <CartBar inTabs />
    </Screen>
  );
}

/** b2border (0151): "Annapurna Tiffins · Tiffin centre, mess or canteen", or what is still to fill. */
const businessLine = (b: BusinessProfile): string =>
  b.business_type ? `${b.business_name} · ${businessTypeLabel(b.business_type)}` : `${b.business_name} · add your type of business`;
