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
import { accountKeys, familyCartApi, messagesApi, myAccountApi } from "@/lib/api/myAccount";
import { useSections } from "@/lib/api/sections";
import { b2bOrdersApi, businessDetailsComplete, businessTypeLabel, useBusinessProfile, type BusinessProfile } from "@/lib/api/b2b";
import { useReferralReward, useWalletOn } from "@/lib/api/wallet";
import { askLogin } from "@/lib/login";
import { registerForPush, usePushAllowed } from "@/lib/push";
import { makeStyles, useLightStatusBar, useTheme } from "@/lib/theme";
import { useAppearanceStore } from "@/stores/appearance";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const MODES: { value: AppearanceMode; label: string }[] = [
  { value: "light", label: word("common.light") },
  { value: "dark", label: word("common.dark") },
  { value: "auto", label: word("common.auto") },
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
  // messages build (0186): how many messages are not opened yet (the count on Messages).
  const unreadMessages = useQuery({ queryKey: accountKeys.messagesUnread(userId), queryFn: messagesApi.unread, enabled: on });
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
      () => Alert.alert(word("account.couldNotKeepIt"), word("common.checkYourInternetConnection")),
    );

  // The referral reward is wallet money: offered only while the wallet is On (0114).
  const code = profile?.referral_code ?? "";
  // money build (0161): the reward is a setting (Console > Settings > Wallet).
  const rewardPaise = useReferralReward();
  const reward = rewardPaise ? formatInr(rewardPaise) : word("account.aReward");
  const soonOn = useLocation((st) => !!st.openingSoon?.on);
  const soonCity = useLocation((st) => st.openingSoon?.city ?? "Hyderabad");
  const shareCode = () =>
    // Honest while Opening soon (waitlist build): no "in minutes" before a store opens.
    void Share.share({ message: word("account.useMyCodeFor", { value: soonOn ? word("account.rationmartIsOpeningSoon", { soonCity }) : word("account.getGroceriesInMinutes"), code, reward, SITE_URL: referralLink(SITE_URL, code) }) }).catch(() => undefined);

  const appearanceRow = (
    <SettingRow
      key="appearance"
      title={word("common.appearance")}
      subtitle={MODE_LINE[mode]}
      right={<Segmented options={MODES} value={mode} onChange={setMode} accessibilityLabel={word("common.appearance")} width={easyMode ? 190 : 168} />}
    />
  );
  const easyRow = (
    <SettingRow
      key="easy"
      title={word("common.easyMode")}
      subtitle={word("common.biggerTextFewerButtons")}
      right={<Switch value={easyMode} onValueChange={setEasyMode} trackColor={{ false: c.line, true: c.primary }} thumbColor={c.card} accessibilityLabel={word("account.easyModeBiggerText")} />}
    />
  );
  const legalRow = <SettingRow key="legal" title={word("account.termsPrivacyAndGrievance")} onPress={() => router.push("/account/legal")} />;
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
            <Typography variant="title" tone="onPrimary">{word("account.yourRationmartAccount")}</Typography>
            <Typography variant="body" tone="onPrimaryMuted">
              {word("account.logInWithYour")}{walletOn ? word("account.useYourWallet") : ""}{word("account.andShopTogetherWith")}
            </Typography>
            <Button title={word("common.logInOrSign")} variant="accent" onPress={() => askLogin()} style={{ alignSelf: "flex-start" }} />
          </View>
          <Group label={word("common.settings")}>
            {easyRow}
            {appearanceRow}
          </Group>
          <Group label={word("account.helpAndPrivacy")}>
            <SettingRow title={word("common.talkToUs2")} subtitle={word("account.chatCallOrWrite")} onPress={() => router.push("/account/support")} />
            {legalRow}
          </Group>
          <View style={s.footer}>
            <View />
            <Typography variant="caption" tone="muted">{brandMark(company)}{word("account.v")}{APP_VERSION ?? ""}</Typography>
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
    { key: "orders", label: word("account.orders"), icon: "bag-handle-outline", onPress: () => router.navigate("/(tabs)/orders") },
    { key: "again", label: word("common.orderAgain"), icon: "refresh-outline", onPress: () => router.push("/buy-again") },
    { key: "addresses", label: word("account.addresses"), icon: "location-outline", onPress: () => router.push("/account/addresses") },
    walletOn
      ? { key: "wallet", label: word("account.wallet"), icon: "wallet-outline", onPress: () => router.push("/account/wallet") }
      : { key: "payments", label: word("account.payments"), icon: "card-outline", onPress: () => router.push("/account/wallet") },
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
                ? word("account.yourAccountWillBeDeletedOn", { value: new Date(deletion.data.erase_after).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) })
                : word("account.youAskedUsTo")}
            </Typography>
            <Typography variant="caption" tone="muted">{word("account.changedYourMindKeep")}</Typography>
            <Button title={word("account.keepMyAccount")} size="sm" onPress={keepAccount} style={{ alignSelf: "flex-start" }} />
          </View>
        ) : null}

        {/* Cash on delivery is off while something is due: shown up here, where it is seen. */}
        {dues.data && dues.data.open_total > 0 ? (
          <Pressable onPress={() => router.push("/account/dues")} style={[s.notice, s.dues]} accessibilityRole="button">
            <Typography variant="label" weight="bold">{formatInr(dues.data.open_total)}{word("account.isDueFromA")}</Typography>
            <Typography variant="caption" tone="muted">{word("account.cashOnDeliveryIs")}</Typography>
          </Pressable>
        ) : null}

        <QuickLinks links={quick} />

        {lastOrder.data && lastOrder.data.rating == null ? <RateLastOrder key={lastOrder.data.order_id} order={lastOrder.data} userId={userId} /> : null}

        <Group label={word("common.forYourFamily")}>
          <SettingRow
            icon="people-outline"
            tint="cream"
            title={word("common.familyCart")}
            subtitle={household ? familyPeopleLine(household.members) : word("account.everyoneAddsOnePerson")}
            value={household?.lines.length ? `${household.lines.length} ${household.lines.length === 1 ? word("common.item3") : word("common.items2")}` : null}
            onPress={() => router.push("/family")}
          />
          <SettingRow icon="heart-outline" tint="cream" title={word("common.orderForYourParents")} subtitle={word("account.theirAddressYourPayment")} onPress={() => router.push({ pathname: "/account/addresses", params: { kind: "family" } })} />
        </Group>

        <Group label={word("account.yourShopping")}>
          <SettingRow
            icon="list-outline"
            title={word("account.monthlyList")}
            subtitle={word("account.editWhatComesEvery")}
            value={summary.data?.plan?.items ? `${summary.data.plan.items} ${summary.data.plan.items === 1 ? word("common.item3") : word("common.items2")}` : null}
            onPress={() => router.push("/account/plan")}
          />
          {/* morning build (0144): bookings, the calendar and the photo at the door. */}
          <SettingRow icon="sunny-outline" title={word("common.morningDeliveries2")} subtitle={word("account.milkBreadAndMore")} onPress={() => router.push("/account/morning")} />
          {easyMode ? null : (
            <SettingRow icon="add" title={word("account.requestAProduct")} subtitle={word("account.weTellYouWhen")} value={openRequests ? word("account.asked2", { openRequests }) : null} onPress={() => router.push("/account/requests")} />
          )}
          {!easyMode && b2b?.is_enabled ? (
            <SettingRow
              icon="business-outline"
              title={b2b.name || word("common.rationmartBusiness")}
              subtitle={word("account.forShopsHotelsAnd")}
              onPress={() => {
                setSection("b2b");
                router.navigate("/(tabs)");
              }}
            />
          ) : null}
          {/* b2border build (0151): the business form and standing orders (shown once the business is saved). */}
          {!easyMode && b2b?.is_enabled && business.data ? (
            <SettingRow icon="briefcase-outline" title={word("account.businessDetails")} subtitle={businessLine(business.data)} onPress={() => router.push("/account/business")} />
          ) : null}
          {!easyMode && b2b?.is_enabled && businessDetailsComplete(business.data) ? (
            <SettingRow
              icon="repeat-outline"
              title={word("account.standingOrders")}
              subtitle={word("account.theSameOrderOn")}
              value={standing.data?.standing.length ? word("account.active", { standing: standing.data.standing.length }) : null}
              onPress={() => router.push("/account/standing")}
            />
          ) : null}
          {/* statement build (0193, point 154): each month's statement and tax invoices. */}
          {!easyMode && b2b?.is_enabled && business.data ? (
            <SettingRow icon="document-text-outline" title={word("account.statements")} subtitle={word("account.statementsSub")} onPress={() => router.push("/account/statements")} />
          ) : null}
          <SettingRow icon="bookmark-outline" title={word("common.whatRationmartRemembers")} subtitle={word("account.yourChoicesAndShopping")} onPress={() => router.push("/account/memory")} />
          {dues.data?.dues.length && !(dues.data.open_total > 0) ? (
            <SettingRow icon="receipt-outline" title={word("account.dues")} subtitle={word("account.nothingDueNow")} onPress={() => router.push("/account/dues")} />
          ) : null}
          {!easyMode && walletOn && code ? (
            <SettingRow icon="gift-outline" title={word("account.referFriends")} subtitle={word("account.codeTheyGetOff", { code, reward })} onPress={shareCode} accessibilityHint={word("account.opensTheShareMenu")} />
          ) : null}
        </Group>

        <Group label={word("common.settings")}>
          {/* messages build (0186, point 150): every message we send, kept here. */}
          <SettingRow
            icon="mail-outline"
            title={word("smart.messages")}
            subtitle={word("account.messagesWeSentYou")}
            value={unreadMessages.data ? word("account.messagesNew", { count: unreadMessages.data }) : null}
            onPress={() => router.push("/account/messages")}
          />
          {easyRow}
          <SettingRow
            title={word("account.notifications")}
            subtitle={pushAllowed === false ? word("account.offOnThisPhone") : (notificationsSummary(prefs.data) ?? word("account.orderUpdatesAndOffers"))}
            onPress={() => router.push("/account/notifications")}
          />
          {assistantOn ? <SettingRow title={word("account.voiceAssistant")} subtitle={word("account.sayMiraAndAnswers")} onPress={() => router.push("/account/assistant")} /> : null}
          {appearanceRow}
        </Group>

        <Group label={word("account.helpAndPrivacy")}>
          <SettingRow title={word("common.talkToUs2")} subtitle={word("account.chatWithUsCall")} onPress={() => router.push("/account/support")} />
          <SettingRow title={word("account.yourData")} subtitle={word("account.seeWhatWeKeep")} onPress={() => router.push("/account/data")} />
          {deletion.data?.can_delete && !deletion.data.waiting ? (
            <SettingRow title={word("account.deleteMyAccount")} subtitle={word("account.yourBillsStayAs")} danger onPress={() => router.push("/account/delete")} />
          ) : null}
          {legalRow}
        </Group>

        <View style={s.footer}>
          <Pressable
            onPress={() => Alert.alert(word("account.signOut2"), word("account.yourCartDeliveryLocationSearches"), [{ text: word("common.cancel"), style: "cancel" }, { text: word("account.signOut"), style: "destructive", onPress: () => void signOut() }])}
            hitSlop={8}
            style={s.signOut}
            accessibilityRole="button"
          >
            <Typography variant="caption" tone="danger" weight="bold">{word("account.signOut")}</Typography>
          </Pressable>
          <Typography variant="caption" tone="muted">{brandMark(company)}{word("account.v")}{APP_VERSION ?? ""}</Typography>
        </View>
        {footer}
      </ScrollView>
      <CartBar inTabs />
    </Screen>
  );
}

/** b2border (0151): "Annapurna Tiffins · Tiffin centre, mess or canteen", or what is still to fill. */
const businessLine = (b: BusinessProfile): string =>
  b.business_type ? `${b.business_name} · ${businessTypeLabel(b.business_type)}` : word("account.addYourTypeOf", { business_name: b.business_name });
