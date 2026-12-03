"use client";

import { BUSINESS_MESSAGES_LINE, type NotificationPrefs, type OffersFrequency } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Group, PageHead, Skeleton, Toggle } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button, Segmented } from "@/components/ui";
import { discoverApi } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";

const OFFERS: { value: OffersFrequency; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "weekly", label: "Weekly" },
  { value: "daily", label: "Daily" },
];

/**
 * Account > Notifications (0118): order updates (on unless switched off; switching off asks first,
 * as the app does) and how often offers may come. Saved on the account, for the app and the website.
 */
export default function NotificationsPage() {
  const userId = useRequireLogin("/account/notifications");
  const qc = useQueryClient();
  const key = ["notification-prefs", userId];
  const prefs = useQuery({ queryKey: key, queryFn: discoverApi.notifications.get, enabled: !!userId });
  const [asking, setAsking] = useState(false);
  const save = useMutation({
    mutationFn: discoverApi.notifications.set,
    onSuccess: (p: NotificationPrefs) => {
      qc.setQueryData(key, p);
      setAsking(false);
    },
  });
  const p = prefs.data;
  // b2border build (0151): a business saved on the account gets Business messages.
  const hasBusiness = !!useBusinessProfile(!!userId).data;
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title="Notifications" sub="What we may tell you, on your phone and here." back="/account" />
      {prefs.isError ? (
        <p className="text-body text-danger-ink">Couldn&apos;t load your choices. <button type="button" className="cursor-pointer font-bold underline" onClick={() => void prefs.refetch()}>Try again</button></p>
      ) : !p ? <Skeleton className="h-48" /> : (
        <Group label="Notifications">
          <li className="px-4 py-3">
            <Toggle checked={p.order_updates} disabled={save.isPending}
              onChange={(on) => (on ? save.mutate({ order_updates: true }) : setAsking(true))}
              label={<span className="text-card-title font-extrabold">Order updates</span>}
              sub="Packed, on the way, at your door, and anything that needs you" />
            {asking ? (
              <div className="mt-3 rounded-card bg-cream p-3" role="alertdialog" aria-label="Turn off order updates?">
                <p className="text-label font-bold text-ink">Turn off order updates?</p>
                <p className="mt-0.5 text-caption text-muted">You won&apos;t hear when your order is on the way or at your door. You can still follow it on the order page.</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setAsking(false)}>Keep them on</Button>
                  <Button size="sm" variant="ghost" loading={save.isPending} onClick={() => save.mutate({ order_updates: false })}>Turn off</Button>
                </div>
              </div>
            ) : null}
          </li>
          {/* b2border build (0151): Business messages. The standing order's evening message is the business's own order: always sent. */}
          {hasBusiness ? (
            <li className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-40">
                <p className="text-card-title font-extrabold leading-tight">Business messages</p>
                <p className="mt-0.5 text-caption text-muted">{BUSINESS_MESSAGES_LINE}</p>
              </div>
              <span className="text-label font-extrabold text-muted">Always on</span>
            </li>
          ) : null}
          <li className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-40">
              <p className="text-card-title font-extrabold leading-tight">Offers</p>
              <p className="mt-0.5 text-caption text-muted">Deals and new arrivals, never more often than this</p>
            </div>
            <Segmented options={OFFERS} value={p.offers} onChange={(offers) => save.mutate({ offers })} label="How often offers may come" className="w-52" />
          </li>
        </Group>
      )}
      {save.isError ? <p className="text-caption text-danger-ink" role="alert">Couldn&apos;t save that. Check your internet and try again.</p> : null}
      <p className="px-1 text-caption text-muted">Your phone shows notifications from the RationMart app; on the website you see them on the order page.</p>
    </div>
  );
}
