"use client";

import { STATUS_LABEL, describeOrderError, firstName, forWhomOfKind, isActiveStatus } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { PageHead } from "@/components/account/parts";
import { Empty, Spinner, Tag, formatDate } from "@/components/ui";
import { b2bApi, ordersApi, queryKeys } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

export default function OrdersPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/account/orders");
  }, [status, router]);
  const qc = useQueryClient();
  const orders = useQuery({ queryKey: queryKeys.orders(userId), queryFn: ordersApi.list, enabled: !!userId });
  // Photo orders waiting for their bill (once billed, the bill is an order below).
  const photos = useQuery({ queryKey: queryKeys.photoRequests(userId), queryFn: b2bApi.myPhotoRequests, enabled: !!userId, refetchInterval: 30_000 });
  const pending = (photos.data ?? []).filter((p) => p.status === "pending");
  const cancelPhoto = useMutation({
    mutationFn: b2bApi.cancelPhotoRequest,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.photoRequests(userId) }),
    onError: (e) => alert(describeOrderError(e)),
  });
  if (orders.isLoading || status === "loading") return <div className="py-20 text-center"><Spinner /></div>;
  return (
    <div className="mx-auto max-w-2xl py-6">
      <div className="flex items-end justify-between gap-2">
        <PageHead title={word("common.yourOrders")} back="/account" />
        {orders.data?.length ? <Link href="/account/buy-again" className="mb-4 shrink-0 rounded-xl border-[1.5px] border-primary-ink px-3 py-1.5 text-label font-extrabold text-primary-ink hover:bg-mint">{word("common.buyAgain")}</Link> : null}
      </div>
      {pending.length ? (
        <ul className="mt-4 space-y-2">
          {pending.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 rounded-box border border-dashed border-primary-ink bg-mint p-4 text-body">
              <span><b>{word("common.photoOrder")}</b>{word("common.weAreBuildingYour")}{formatDate(p.created_at)}{word("common.youWillBeAsked")}</span>
              <button type="button" className="shrink-0 cursor-pointer font-bold text-danger-ink underline" onClick={() => confirm(word("account.withdrawThisPhotoRequest")) && cancelPhoto.mutate(p.id)}>{word("common.withdraw")}</button>
            </li>
          ))}
        </ul>
      ) : null}
      {orders.data?.length ? (
        <ul className="mt-4 space-y-3">
          {orders.data.map((o) => (
            <li key={o.id}>
              <Link href={`/account/orders/${o.id}`} className="block rounded-box border border-line bg-card p-4 hover:bg-sunken">
                <div className="flex items-center justify-between">
                  <span className="flex flex-wrap items-center gap-2 text-card-title font-extrabold"><Tag label={STATUS_LABEL[o.status]} tone={o.status === "cancelled" ? "danger" : isActiveStatus(o.status) ? "cream" : "mint"} />{forWhomOfKind(o.address_snapshot.kind) === "me" ? null : <span className="text-caption font-bold text-muted">{word("common.for2")}{o.address_snapshot.kind === "family" ? o.address_snapshot.for_name ?? o.address_snapshot.recipient_name : firstName(o.address_snapshot.recipient_name)}</span>}</span>
                  <span className="text-body text-muted">{formatDate(o.created_at)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-body text-muted">{o.order_items.map((i) => `${i.name} × ${i.quantity}`).join(", ")}</p>
                <div className="mt-2 flex items-center justify-between text-body"><span className="text-muted">#{o.order_number}</span><span className="font-extrabold">{formatInr(o.total)}</span></div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={word("common.noOrdersYet")} body={word("account.yourOrdersAndTheir")} action={word("common.startShopping")} href="/" />
      )}
    </div>
  );
}
