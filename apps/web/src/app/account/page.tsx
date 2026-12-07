"use client";

import { businessDetailsComplete, businessTypeLabel, LOCAL_ITEM_NAMES_SHOWN, type BusinessProfile, type NotificationPrefs } from "@ration/api";
import { brandMark, formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useAiFeature } from "@/components/ai";
import { dayOfMonth, initialOf, sinceMonth } from "@/components/account/format";
import { Icon, type IconName } from "@/components/account/icons";
import { Group, GroupTitle, Row, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { AppearanceRow, EasyModeRow } from "@/components/preferences/Appearance";
import { useSectionStatus } from "@/components/sections/sections";
import { Button, formatDate } from "@/components/ui";
import { accountApi, addressesApi, b2bOrdersApi, discoverApi, messagesApi, queryKeys } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";
import { useMyDues } from "@/lib/door";
import { useWalletOn } from "@/lib/wallet";
import { useAppearance } from "@/stores/appearance";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { useNameLang } from "@/stores/language";
import { word } from "@ration/shared/src/words";

/** "Order updates on; offers once a week". */
const notificationsLine = (p: NotificationPrefs | undefined): string => {
  if (!p) return word("account.orderUpdatesAndOffers");
  const offers = p.offers === "off" ? "no offers" : p.offers === "weekly" ? "offers once a week" : "offers daily";
  return word("account.orderUpdates2", { value: p.order_updates ? word("account.on3") : word("account.off3"), offers });
};

/** b2border (0151): "Annapurna Tiffins · Tiffin centre, mess or canteen", or what is still to fill. */
const businessLine = (b: BusinessProfile): string =>
  b.business_type ? `${b.business_name} · ${businessTypeLabel(b.business_type)}` : word("account.addYourTypeOf", { business_name: b.business_name });

/** The green header: who, where and since when; the year's savings and the monthly list when there are some. */
function AccountHeader({ userId }: { userId: string }) {
  const profile = useAuth((s) => s.profile);
  const summary = useQuery({ queryKey: ["account-summary", userId], queryFn: discoverApi.summary, enabled: !!userId, staleTime: 5 * 60_000 });
  const savings = useQuery({ queryKey: ["savings", userId, "year"], queryFn: () => discoverApi.savings("year"), enabled: !!userId, staleTime: 5 * 60_000 });
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  const own = addresses.data?.filter((a) => a.kind === "mine") ?? [];
  const city = (own.find((a) => a.is_default) ?? own[0])?.city;
  const first = summary.data?.first_order_at;
  const line = [city, first ? `ordering with us ${sinceMonth(first)}` : null].filter(Boolean).join(" · ") || word("account.welcomeToRationmart");
  const saved = savings.data && savings.data.total > 0 ? savings.data : null;
  const plan = summary.data?.plan && summary.data.plan.items > 0 ? summary.data.plan : null;
  return (
    <section aria-label={word("account.yourAccount")} className="-mx-4 rounded-b-sheet bg-primary px-4 pb-5 pt-5 text-on-primary sm:mx-0 sm:rounded-tile sm:px-5 lg:flex lg:items-center lg:gap-6 lg:rounded-sheet lg:p-[22px]">
      {/* A laptop: who on the left, the savings and the monthly list beside it (the mockup). */}
      <div className="flex items-center gap-3 lg:flex-1 lg:gap-4">
        <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gold text-title font-black text-on-gold lg:h-[60px] lg:w-[60px] lg:text-[1.5rem]">{initialOf(profile?.full_name)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-title font-extrabold leading-tight lg:text-[1.375rem]">{profile?.full_name?.trim() || word("account.yourAccount")}</h1>
          <p className="truncate text-caption text-on-primary-muted">{line}</p>
        </div>
        <Link href="/account/profile" className="text-label font-bold text-on-primary underline underline-offset-2">{word("common.edit")}</Link>
      </div>
      {saved || plan ? (
        <div className={`mt-4 grid gap-2.5 lg:mt-0 lg:gap-4 ${saved && plan ? "grid-cols-2 lg:flex-[2]" : "grid-cols-1 lg:flex-1"}`}>
          {saved ? (
            <div className="rounded-tile bg-white/10 p-3.5">
              <p className="text-caption font-bold text-on-primary-muted">{word("account.youSavedThisYear")}</p>
              <p className="text-display font-black leading-tight">{formatInr(saved.total)}</p>
              <p className="text-caption text-on-primary-muted">
                {saved.coupons > 0 && saved.on_mrp > 0 ? word("account.onMrpAndCoupons") : saved.coupons > 0 ? word("account.withCoupons") : word("account.onMrp")}{word("account.across")}{saved.orders} {saved.orders === 1 ? word("account.order") : word("account.orders2")}
              </p>
            </div>
          ) : null}
          {plan ? (
            <div className="rounded-tile bg-cream p-3.5 text-ink">
              <p className="text-caption font-extrabold text-gold-ink">{word("common.yourMonthlyList")}</p>
              <p className="mt-0.5 text-card-title font-extrabold leading-snug">{plan.items} {plan.items === 1 ? word("common.item3") : word("common.items2")}{word("account.readyFor")}{dayOfMonth(plan.next_date)}</p>
              <Link href="/account/plan" className="mt-1 inline-block text-label font-extrabold text-primary-ink underline underline-offset-2">{word("account.reviewAndOrder")}</Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Quick({ href, icon, label }: { href: string; icon: IconName; label: string }) {
  return (
    // A tablet or laptop: four even cards with the icon beside the name (the mockup); a phone: icons over names.
    <Link href={href} className="flex flex-col items-center gap-1.5 rounded-box py-2 text-center hover:bg-sunken sm:flex-row sm:justify-center sm:gap-3 sm:border sm:border-line sm:bg-card sm:py-3.5">
      <span aria-hidden className="grid h-12 w-12 place-items-center rounded-card border border-line bg-card text-primary-ink sm:h-9 sm:w-9 sm:border-0 sm:bg-mint"><Icon name={icon} size={22} /></span>
      <span className="text-label font-bold text-ink sm:text-card-title">{label}</span>
    </Link>
  );
}

/** "Your last order: delivered in 9 minutes. How was it?" One tap; hidden once rated. */
function LastOrderRating({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const key = ["last-order-to-rate", userId];
  const last = useQuery({ queryKey: key, queryFn: discoverApi.lastOrderToRate, enabled: !!userId });
  const [thanked, setThanked] = useState<null | "good" | "not_great">(null);
  const rate = useMutation({
    mutationFn: (good: boolean) => discoverApi.rateLastOrder(good),
    onSuccess: (_, good) => {
      setThanked(good ? "good" : "not_great");
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const o = last.data;
  if (thanked && o) {
    return (
      <div className="mt-4 rounded-box border border-line bg-card p-4" role="status">
        <p className="text-card-title font-extrabold">{thanked === "good" ? word("account.thankYouWeLl") : word("account.sorryItWasnT")}</p>
        {thanked === "not_great" ? (
          <p className="mt-1 text-caption text-muted">{word("account.tellUsWhatWent")}<Link href={`/help/new?order=${o.order_id}`} className="font-bold text-primary-ink underline">{word("common.getHelpWithThis")}</Link></p>
        ) : null}
      </div>
    );
  }
  if (!o || o.rating !== null) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-box border border-line bg-card p-4">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-card-title font-extrabold leading-snug">{word("account.yourLastOrder")}{o.minutes !== null ? word("account.deliveredIn", { minutes: o.minutes, value: o.minutes === 1 ? word("account.minute") : word("account.minutes") }) : word("account.delivered2")}</p>
        <p className="text-caption text-muted">{word("account.howWasItOne")}</p>
      </div>
      <div className="flex gap-2" role="group" aria-label={word("account.rateYourLastOrder")}>
        <Button size="sm" variant="secondary" disabled={rate.isPending} onClick={() => rate.mutate(true)}>{word("account.good")}</Button>
        <button type="button" disabled={rate.isPending} onClick={() => rate.mutate(false)} className="h-9 cursor-pointer rounded-xl border border-line bg-card px-3 text-label font-bold text-muted hover:bg-sunken disabled:opacity-50">{word("account.notGreat")}</button>
      </div>
      {rate.isError ? <p className="w-full text-caption text-danger-ink">{word("account.couldnTSaveThatTry")}</p> : null}
    </div>
  );
}

/** Account (mockup screen 9): value first (savings, the monthly list, quick links, the last order), then family, shopping, settings, help. */
export default function AccountPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const userId = useRequireLogin("/account");
  const profile = useAuth((s) => s.profile);
  const signOut = useAuth((s) => s.signOut);
  const { easyMode } = useAppearance();
  const assistantOn = useAiFeature("voice_order");
  const walletOn = useWalletOn();
  const business = useSectionStatus("b2b");
  const setSection = useLocation((s) => s.setSection);
  const { lang } = useNameLang();
  // A deletion asked for (here, in the app or by support) waits the grace days: "Keep my account" stops it (0112).
  const deletion = useQuery({ queryKey: ["account-deletion", userId], queryFn: accountApi.mine, enabled: !!userId });
  const keep = useMutation({ mutationFn: accountApi.cancel, onSuccess: () => void deletion.refetch() });
  const dues = useMyDues();
  const summary = useQuery({ queryKey: ["account-summary", userId], queryFn: discoverApi.summary, enabled: !!userId, staleTime: 5 * 60_000 });
  const notifications = useQuery({ queryKey: ["notification-prefs", userId], queryFn: discoverApi.notifications.get, enabled: !!userId });
  // messages build (0186): how many messages are not opened yet.
  const unreadMessages = useQuery({ queryKey: ["account-messages-unread", userId], queryFn: messagesApi.unread, enabled: !!userId });
  // b2border build (0151): the business details and standing orders rows.
  const businessDetails = useBusinessProfile(!!userId && !!business?.is_enabled);
  const standing = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: !!userId && businessDetailsComplete(businessDetails.data) });

  if (!profile) {
    return (
      <div className="space-y-3 py-4" aria-busy="true">
        <Skeleton className="h-36" />
        <Skeleton className="h-20" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  const planItems = summary.data?.plan?.items ?? 0;
  const openDues = dues.data?.open_total ?? 0;

  return (
    <div className="pb-8 sm:pt-4">
      <AccountHeader userId={userId} />

      {deletion.data?.waiting ? (
        <div className="mt-4 space-y-2 rounded-box bg-danger-tint p-4" role="status">
          <p className="text-card-title font-extrabold text-danger-ink">{deletion.data.erase_after ? word("account.yourAccountWillBeDeleted", { erase_after: formatDate(deletion.data.erase_after) }) : word("account.youAskedUsTo")}</p>
          <p className="text-caption text-ink">{word("account.changedYourMindKeep")}</p>
          <Button size="sm" loading={keep.isPending} onClick={() => keep.mutate()}>{word("account.keepMyAccount")}</Button>
        </div>
      ) : null}

      <nav aria-label={word("account.quickLinks")} className="mt-4 grid grid-cols-4 gap-1 sm:gap-3 lg:gap-4">
        <Quick href="/account/orders" icon="bag" label={word("account.orders")} />
        <Quick href="/account/buy-again" icon="again" label={word("common.orderAgain")} />
        <Quick href="/account/addresses" icon="pin" label={word("account.addresses")} />
        {/* The wallet only while the Wallet switch is On (0114); otherwise help keeps the row full. */}
        {walletOn ? <Quick href="/account/wallet" icon="wallet" label={word("account.wallet")} /> : <Quick href="/help" icon="help" label={word("account.help")} />}
      </nav>

      {openDues > 0 ? (
        <Link href="/account/dues" className="mt-4 block rounded-box bg-danger-tint p-4">
          <span className="block text-card-title font-extrabold text-danger-ink">{formatInr(openDues)}{word("account.isDue")}</span>
          <span className="block text-caption text-ink">{word("account.cashOnDeliveryIsOff")}</span>
        </Link>
      ) : null}

      {profile.phone ? null : (
        <Link href="/account/profile" className="mt-4 block rounded-box bg-cream p-4">
          <span className="block text-card-title font-extrabold text-ink">{word("account.addYourPhoneNumber")}</span>
          <span className="block text-caption text-muted">{word("account.soYouCanLog")}</span>
        </Link>
      )}

      <LastOrderRating userId={userId} />

      {/* Two columns of groups on a laptop (the mockup): family and shopping, then settings and help. */}
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-4">
      <div>
      <GroupTitle id="family-title">{word("common.forYourFamily")}</GroupTitle>
      <Group label={word("common.forYourFamily")}>
        <Row href="/family" icon={<Icon name="people" />} tone="cream" title={word("common.familyCart")} sub={word("account.everyoneAddsOnePerson")} />
        <Row href="/account/addresses#family" icon={<Icon name="heart" />} tone="cream" title={word("common.orderForYourParents")} sub={word("account.theirAddressYourPayment")} />
      </Group>

      <GroupTitle>{word("account.yourShopping")}</GroupTitle>
      <Group label={word("account.yourShopping")}>
        <Row href="/account/plan" icon={<Icon name="list" />} title={word("account.monthlyList")} sub={word("account.editWhatComesEvery")} right={planItems > 0 ? `${planItems} ${planItems === 1 ? "item" : "items"}` : undefined} />
        {/* morning build (0144): bookings, the calendar and the photo at the door. */}
        <Row href="/account/morning" icon={<Icon name="sun" />} title={word("common.morningDeliveries2")} sub={word("account.milkBreadAndMore")} />
        <Row href="/account/requests" icon={<Icon name="plus" />} title={word("account.requestAProduct")} sub={word("account.weTellYouWhen")} />
        {!easyMode && business?.is_enabled ? (
          <Row icon={<Icon name="shop" />} title={word("common.rationmartBusiness")} sub={word("account.forShopsGstBills")} onClick={() => { setSection("b2b"); router.push("/"); }} />
        ) : null}
        {/* b2border build (0151): the business form and standing orders (shown once the business is saved). */}
        {!easyMode && business?.is_enabled && businessDetails.data ? (
          <Row href="/account/business" icon={<Icon name="shop" />} title={word("account.businessDetails")} sub={businessLine(businessDetails.data)} />
        ) : null}
        {!easyMode && business?.is_enabled && businessDetailsComplete(businessDetails.data) ? (
          <Row href="/account/standing" icon={<Icon name="again" />} title={word("account.standingOrders")} sub={word("account.theSameOrderOn")}
            right={standing.data?.standing.length ? `${standing.data.standing.length} active` : undefined} />
        ) : null}
        {/* statement build (0193, point 154): each month's statement and tax invoices. */}
        {!easyMode && business?.is_enabled && businessDetails.data ? (
          <Row href="/account/statements" icon={<Icon name="list" />} title={word("account.statements")} sub={word("account.statementsSub")} />
        ) : null}
        <Row href="/account/memory" icon={<Icon name="brain" />} title={word("common.whatRationmartRemembers")} sub={word("account.yourChoicesAndHistory")} />
        {!easyMode && assistantOn ? <Row href="/account/assistant" icon={<Icon name="mic" />} title={word("account.shoppingAssistant")} sub={word("account.speakingAloudAndMira")} /> : null}
        {/* The reward is wallet money: offered only while the Wallet switch is On (0114). */}
        {!easyMode && walletOn && profile.referral_code ? <Row href="/account/refer" icon={<Icon name="gift" />} title={word("account.referFriends")} sub={word("account.youBothGetA")} /> : null}
      </Group>

      </div>
      <div>
      <GroupTitle>{word("common.settings")}</GroupTitle>
      <Group label={word("common.settings")}>
        {/* messages build (0186, point 150): every message we send, kept here. */}
        <Row href="/account/messages" title={word("smart.messages")} sub={word("account.messagesWeSentYou")}
          right={unreadMessages.data ? word("account.messagesNew", { count: unreadMessages.data }) : undefined} />
        <EasyModeRow />
        <Row href="/account/notifications" title={word("account.notifications")} sub={notificationsLine(notifications.data)} />
        <AppearanceRow />
        {/* Item names in another language stay hidden until the language upgrade (0096). */}
        {LOCAL_ITEM_NAMES_SHOWN ? <Row href="/account/profile" title={word("account.itemNames")} sub={lang === "en" ? word("account.englishOnly") : word("account.alsoInAnotherLanguage")} /> : null}
      </Group>

      <GroupTitle>{word("account.helpAndPrivacy")}</GroupTitle>
      <Group label={word("account.helpAndPrivacy")}>
        <Row href="/help" title={word("common.talkToUs2")} sub={word("account.chatWithUsAbout")} />
        {dues.data?.dues.length && openDues === 0 ? <Row href="/account/dues" title={word("account.dues")} sub={word("account.nothingIsDue")} /> : null}
        <Row href="/account/data" title={word("account.yourData")} sub={word("account.seeWhatWeKeepDelete")} />
        <Row href="/terms" title={word("account.termsPrivacyAndGrievance")} />
      </Group>
      </div>
      </div>

      <div className="mt-6 flex items-center justify-between px-1">
        <button type="button" className="cursor-pointer text-label font-extrabold text-danger-ink hover:underline" title={word("account.yourCartDeliveryLocation")}
          onClick={() => signOut().then(() => { qc.clear(); router.replace("/"); })}>{word("account.signOut")}</button>
        <span className="text-label text-muted">{brandMark()}</span>
      </div>
    </div>
  );
}
