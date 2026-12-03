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
import { accountApi, addressesApi, b2bOrdersApi, discoverApi, queryKeys } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";
import { useMyDues } from "@/lib/door";
import { useWalletOn } from "@/lib/wallet";
import { useAppearance } from "@/stores/appearance";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { useNameLang } from "@/stores/language";

/** "Order updates on; offers once a week". */
const notificationsLine = (p: NotificationPrefs | undefined): string => {
  if (!p) return "Order updates and offers";
  const offers = p.offers === "off" ? "no offers" : p.offers === "weekly" ? "offers once a week" : "offers daily";
  return `Order updates ${p.order_updates ? "on" : "off"}; ${offers}`;
};

/** b2border (0151): "Annapurna Tiffins · Tiffin centre, mess or canteen", or what is still to fill. */
const businessLine = (b: BusinessProfile): string =>
  b.business_type ? `${b.business_name} · ${businessTypeLabel(b.business_type)}` : `${b.business_name} · add your type of business`;

/** The green header: who, where and since when; the year's savings and the monthly list when there are some. */
function AccountHeader({ userId }: { userId: string }) {
  const profile = useAuth((s) => s.profile);
  const summary = useQuery({ queryKey: ["account-summary", userId], queryFn: discoverApi.summary, enabled: !!userId, staleTime: 5 * 60_000 });
  const savings = useQuery({ queryKey: ["savings", userId, "year"], queryFn: () => discoverApi.savings("year"), enabled: !!userId, staleTime: 5 * 60_000 });
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  const own = addresses.data?.filter((a) => a.kind === "mine") ?? [];
  const city = (own.find((a) => a.is_default) ?? own[0])?.city;
  const first = summary.data?.first_order_at;
  const line = [city, first ? `ordering with us ${sinceMonth(first)}` : null].filter(Boolean).join(" · ") || "Welcome to RationMart";
  const saved = savings.data && savings.data.total > 0 ? savings.data : null;
  const plan = summary.data?.plan && summary.data.plan.items > 0 ? summary.data.plan : null;
  return (
    <section aria-label="Your account" className="-mx-4 rounded-b-sheet bg-primary px-4 pb-5 pt-5 text-on-primary sm:mx-0 sm:rounded-tile sm:px-5 lg:flex lg:items-center lg:gap-6 lg:rounded-sheet lg:p-[22px]">
      {/* A laptop: who on the left, the savings and the monthly list beside it (the mockup). */}
      <div className="flex items-center gap-3 lg:flex-1 lg:gap-4">
        <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gold text-title font-black text-on-gold lg:h-[60px] lg:w-[60px] lg:text-[1.5rem]">{initialOf(profile?.full_name)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-title font-extrabold leading-tight lg:text-[1.375rem]">{profile?.full_name?.trim() || "Your account"}</h1>
          <p className="truncate text-caption text-on-primary-muted">{line}</p>
        </div>
        <Link href="/account/profile" className="text-label font-bold text-on-primary underline underline-offset-2">Edit</Link>
      </div>
      {saved || plan ? (
        <div className={`mt-4 grid gap-2.5 lg:mt-0 lg:gap-4 ${saved && plan ? "grid-cols-2 lg:flex-[2]" : "grid-cols-1 lg:flex-1"}`}>
          {saved ? (
            <div className="rounded-tile bg-white/10 p-3.5">
              <p className="text-caption font-bold text-on-primary-muted">You saved this year</p>
              <p className="text-display font-black leading-tight">{formatInr(saved.total)}</p>
              <p className="text-caption text-on-primary-muted">
                {saved.coupons > 0 && saved.on_mrp > 0 ? "on MRP and coupons" : saved.coupons > 0 ? "with coupons" : "on MRP"}, across {saved.orders} {saved.orders === 1 ? "order" : "orders"}
              </p>
            </div>
          ) : null}
          {plan ? (
            <div className="rounded-tile bg-cream p-3.5 text-ink">
              <p className="text-caption font-extrabold text-gold-ink">Your monthly list</p>
              <p className="mt-0.5 text-card-title font-extrabold leading-snug">{plan.items} {plan.items === 1 ? "item" : "items"}, ready for {dayOfMonth(plan.next_date)}</p>
              <Link href="/account/plan" className="mt-1 inline-block text-label font-extrabold text-primary-ink underline underline-offset-2">Review and order ›</Link>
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
        <p className="text-card-title font-extrabold">{thanked === "good" ? "Thank you! We'll tell your store." : "Sorry it wasn't great."}</p>
        {thanked === "not_great" ? (
          <p className="mt-1 text-caption text-muted">Tell us what went wrong and we&apos;ll put it right. <Link href={`/help/new?order=${o.order_id}`} className="font-bold text-primary-ink underline">Get help with this order</Link></p>
        ) : null}
      </div>
    );
  }
  if (!o || o.rating !== null) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-box border border-line bg-card p-4">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-card-title font-extrabold leading-snug">Your last order: {o.minutes !== null ? `delivered in ${o.minutes} ${o.minutes === 1 ? "minute" : "minutes"}` : "delivered"}</p>
        <p className="text-caption text-muted">How was it? One tap helps your store.</p>
      </div>
      <div className="flex gap-2" role="group" aria-label="Rate your last order">
        <Button size="sm" variant="secondary" disabled={rate.isPending} onClick={() => rate.mutate(true)}>Good</Button>
        <button type="button" disabled={rate.isPending} onClick={() => rate.mutate(false)} className="h-9 cursor-pointer rounded-xl border border-line bg-card px-3 text-label font-bold text-muted hover:bg-sunken disabled:opacity-50">Not great</button>
      </div>
      {rate.isError ? <p className="w-full text-caption text-danger-ink">Couldn&apos;t save that. Try again.</p> : null}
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
          <p className="text-card-title font-extrabold text-danger-ink">{deletion.data.erase_after ? `Your account will be deleted on ${formatDate(deletion.data.erase_after)}.` : "You asked us to delete your account."}</p>
          <p className="text-caption text-ink">Changed your mind? Keep it and nothing is deleted.</p>
          <Button size="sm" loading={keep.isPending} onClick={() => keep.mutate()}>Keep my account</Button>
        </div>
      ) : null}

      <nav aria-label="Quick links" className="mt-4 grid grid-cols-4 gap-1 sm:gap-3 lg:gap-4">
        <Quick href="/account/orders" icon="bag" label="Orders" />
        <Quick href="/account/buy-again" icon="again" label="Order again" />
        <Quick href="/account/addresses" icon="pin" label="Addresses" />
        {/* The wallet only while the Wallet switch is On (0114); otherwise help keeps the row full. */}
        {walletOn ? <Quick href="/account/wallet" icon="wallet" label="Wallet" /> : <Quick href="/help" icon="help" label="Help" />}
      </nav>

      {openDues > 0 ? (
        <Link href="/account/dues" className="mt-4 block rounded-box bg-danger-tint p-4">
          <span className="block text-card-title font-extrabold text-danger-ink">{formatInr(openDues)} is due</span>
          <span className="block text-caption text-ink">Cash on delivery is off until it&apos;s paid. Pay dues ›</span>
        </Link>
      ) : null}

      {profile.phone ? null : (
        <Link href="/account/profile" className="mt-4 block rounded-box bg-cream p-4">
          <span className="block text-card-title font-extrabold text-ink">Add your phone number</span>
          <span className="block text-caption text-muted">So you can log in with it and get order updates. Your account stays the same ›</span>
        </Link>
      )}

      <LastOrderRating userId={userId} />

      {/* Two columns of groups on a laptop (the mockup): family and shopping, then settings and help. */}
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-4">
      <div>
      <GroupTitle id="family-title">For your family</GroupTitle>
      <Group label="For your family">
        <Row href="/family" icon={<Icon name="people" />} tone="cream" title="Family cart" sub="Everyone adds; one person pays" />
        <Row href="/account/addresses#family" icon={<Icon name="heart" />} tone="cream" title="Order for your parents" sub="Their address, your payment" />
      </Group>

      <GroupTitle>Your shopping</GroupTitle>
      <Group label="Your shopping">
        <Row href="/account/plan" icon={<Icon name="list" />} title="Monthly list" sub="Edit what comes every month" right={planItems > 0 ? `${planItems} ${planItems === 1 ? "item" : "items"}` : undefined} />
        {/* morning build (0144): bookings, the calendar and the photo at the door. */}
        <Row href="/account/morning" icon={<Icon name="sun" />} title="Morning deliveries" sub="Milk, bread and more at your door, 5:30 to 7 am" />
        <Row href="/account/requests" icon={<Icon name="plus" />} title="Request a product" sub="We tell you when it arrives" />
        {!easyMode && business?.is_enabled ? (
          <Row icon={<Icon name="shop" />} title="RationMart Business" sub="For shops: GST bills, bulk prices" onClick={() => { setSection("b2b"); router.push("/"); }} />
        ) : null}
        {/* b2border build (0151): the business form and standing orders (shown once the business is saved). */}
        {!easyMode && business?.is_enabled && businessDetails.data ? (
          <Row href="/account/business" icon={<Icon name="shop" />} title="Business details" sub={businessLine(businessDetails.data)} />
        ) : null}
        {!easyMode && business?.is_enabled && businessDetailsComplete(businessDetails.data) ? (
          <Row href="/account/standing" icon={<Icon name="again" />} title="Standing orders" sub="The same order on the days you pick"
            right={standing.data?.standing.length ? `${standing.data.standing.length} active` : undefined} />
        ) : null}
        <Row href="/account/memory" icon={<Icon name="brain" />} title="What RationMart remembers" sub="Your choices and history; change or delete them" />
        {!easyMode && assistantOn ? <Row href="/account/assistant" icon={<Icon name="mic" />} title="Shopping assistant" sub="Speaking aloud and “Mira”" /> : null}
        {/* The reward is wallet money: offered only while the Wallet switch is On (0114). */}
        {!easyMode && walletOn && profile.referral_code ? <Row href="/account/refer" icon={<Icon name="gift" />} title="Refer friends" sub="You both get a reward" /> : null}
      </Group>

      </div>
      <div>
      <GroupTitle>Settings</GroupTitle>
      <Group label="Settings">
        <EasyModeRow />
        <Row href="/account/notifications" title="Notifications" sub={notificationsLine(notifications.data)} />
        <AppearanceRow />
        {/* Item names in another language stay hidden until the language upgrade (0096). */}
        {LOCAL_ITEM_NAMES_SHOWN ? <Row href="/account/profile" title="Item names" sub={lang === "en" ? "English only" : "Also in another language"} /> : null}
      </Group>

      <GroupTitle>Help and privacy</GroupTitle>
      <Group label="Help and privacy">
        <Row href="/help" title="Talk to us" sub="Chat with us about an order, or anything else" />
        {dues.data?.dues.length && openDues === 0 ? <Row href="/account/dues" title="Dues" sub="Nothing is due" /> : null}
        <Row href="/account/data" title="Your data" sub="See what we keep; delete your account" />
        <Row href="/terms" title="Terms, privacy and grievance officer" />
      </Group>
      </div>
      </div>

      <div className="mt-6 flex items-center justify-between px-1">
        <button type="button" className="cursor-pointer text-label font-extrabold text-danger-ink hover:underline" title="Your cart, delivery location and searches are cleared from this browser. Your language and theme stay."
          onClick={() => signOut().then(() => { qc.clear(); router.replace("/"); })}>Sign out</button>
        <span className="text-label text-muted">{brandMark()}</span>
      </div>
    </div>
  );
}
