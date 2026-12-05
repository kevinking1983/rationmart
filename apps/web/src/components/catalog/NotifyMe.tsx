"use client";

import { describeBrowseError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";

import { Button } from "@/components/ui";
import { preferencesApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * "Notify me when back" on an out-of-stock product: one message when it is back at this store
 * (stock_alerts, 0054); each counts in the unmet-demand report.
 */
export function NotifyMe({ storeId, productId }: { storeId: string; productId: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id);
  const alerts = useQuery({ queryKey: ["stock-alerts", userId], queryFn: preferencesApi.stockAlerts, enabled: !!userId });
  const on = (alerts.data ?? []).some((a) => a.store_id === storeId && a.product_id === productId && !a.back_at);
  const toggle = useMutation({
    mutationFn: (next: boolean) => preferencesApi.stockAlert(storeId, productId, next),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["stock-alerts", userId] }),
  });
  if (!userId) return <p className="mt-2 text-sm"><Link href="/login" className="font-semibold text-primary-ink underline">{word("common.logIn")}</Link>{word("catalog.toBeToldWhen")}</p>;
  return (
    <div className="mt-3 max-w-sm space-y-1" aria-live="polite">
      {on ? (
        <p className="flex items-center gap-2 rounded-xl bg-mint p-3 text-sm">
          <span className="flex-1">{word("catalog.weWillTellYou")}</span>
          <Button size="sm" variant="ghost" loading={toggle.isPending} onClick={() => toggle.mutate(false)}>{word("common.cancel")}</Button>
        </p>
      ) : (
        <Button variant="secondary" full loading={toggle.isPending} onClick={() => toggle.mutate(true)}>{word("catalog.notifyMeWhenBack")}</Button>
      )}
      {toggle.isError ? <p className="text-sm text-danger-ink" role="alert">{describeBrowseError(toggle.error)}</p> : null}
    </div>
  );
}
