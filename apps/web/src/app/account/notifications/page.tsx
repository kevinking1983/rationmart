"use client";

import { BUSINESS_MESSAGES_LINE, type NotificationPrefs, type OffersFrequency } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Group, PageHead, Skeleton, Toggle } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button, Segmented } from "@/components/ui";
import { discoverApi } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";
import { word } from "@ration/shared/src/words";

const OFFERS: { value: OffersFrequency; label: string }[] = [
  { value: "off", label: word("account.off2") },
  { value: "weekly", label: word("account.weekly") },
  { value: "daily", label: word("account.daily") },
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
  // leftovers build (0185): the Business messages switch.
  const saveBusiness = useMutation({
    mutationFn: discoverApi.notifications.setBusiness,
    onSuccess: (next: NotificationPrefs) => qc.setQueryData(key, next),
  });
  const p = prefs.data;
  // b2border build (0151): a business saved on the account gets Business messages.
  const hasBusiness = !!useBusinessProfile(!!userId).data;
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title={word("account.notifications")} sub={word("account.whatWeMayTellYou")} back="/account" />
      {prefs.isError ? (
        <p className="text-body text-danger-ink">{word("account.couldnTLoadYour")}<button type="button" className="cursor-pointer font-bold underline" onClick={() => void prefs.refetch()}>{word("common.tryAgain")}</button></p>
      ) : !p ? <Skeleton className="h-48" /> : (
        <Group label={word("account.notifications")}>
          <li className="px-4 py-3">
            <Toggle checked={p.order_updates} disabled={save.isPending}
              onChange={(on) => (on ? save.mutate({ order_updates: true }) : setAsking(true))}
              label={<span className="text-card-title font-extrabold">{word("account.orderUpdates")}</span>}
              sub={word("account.packedOnTheWay")} />
            {asking ? (
              <div className="mt-3 rounded-card bg-cream p-3" role="alertdialog" aria-label={word("account.turnOffOrderUpdates")}>
                <p className="text-label font-bold text-ink">{word("account.turnOffOrderUpdates")}</p>
                <p className="mt-0.5 text-caption text-muted">{word("account.youWonTHear")}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setAsking(false)}>{word("account.keepThemOn")}</Button>
                  <Button size="sm" variant="ghost" loading={save.isPending} onClick={() => save.mutate({ order_updates: false })}>{word("account.turnOff")}</Button>
                </div>
              </div>
            ) : null}
          </li>
          {/* b2border build (0151): Business messages. The standing order's evening message is the business's own order: always sent. */}
          {/* leftovers build (0185): the Business reminders can be switched off here. */}
          {hasBusiness ? (
            <li className="px-4 py-3">
              <Toggle checked={p.business_messages ?? true} disabled={saveBusiness.isPending} onChange={(on) => saveBusiness.mutate(on)}
                label={<span className="text-card-title font-extrabold">{word("account.businessMessages")}</span>}
                sub={BUSINESS_MESSAGES_LINE} />
              {saveBusiness.isError ? <p className="mt-1 text-caption text-danger-ink" role="alert">{word("account.thatDidnTSave")}</p> : null}
            </li>
          ) : null}
          <li className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-40">
              <p className="text-card-title font-extrabold leading-tight">{word("account.offers")}</p>
              <p className="mt-0.5 text-caption text-muted">{word("account.dealsAndNewArrivals")}</p>
            </div>
            <Segmented options={OFFERS} value={p.offers} onChange={(offers) => save.mutate({ offers })} label={word("account.howOftenOffersMay")} className="w-52" />
          </li>
        </Group>
      )}
      {save.isError ? <p className="text-caption text-danger-ink" role="alert">{word("account.couldnTSaveThat")}</p> : null}
      <p className="px-1 text-caption text-muted">{word("account.yourPhoneShowsNotifications")}</p>
    </div>
  );
}
