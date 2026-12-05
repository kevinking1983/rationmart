"use client";

import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Button, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { describeFailedRefundError, failedRefunds, failedRefundsKey, NO_RETRY, type FailedRefund } from "@/lib/failed-refunds";
import { isAdmin, useAuth } from "@/stores/auth";

const SETTLED: Record<string, string> = { paid_outside: "Paid by transfer", pending: "Tried again", processing: "Tried again", submitted: "Tried again", processed: "Tried again: done", failed: "Failed again" };

/**
 * Failed refunds (money build, 0161, R50): a refund the gateway could not make after six tries, or that
 * it cancelled. The customer is owed it and the bill shows it as not gone through. Try it again, or pay
 * it by bank or UPI transfer and record the reference here. Each step is logged under you.
 */
export default function FailedRefundsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const ask = useDialog();
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({ queryKey: failedRefundsKey, queryFn: failedRefunds.list, enabled: adminUser, refetchInterval: 60_000 });
  const done = (text: string) => {
    setMsg(text);
    void qc.invalidateQueries({ queryKey: failedRefundsKey });
    void qc.invalidateQueries({ queryKey: ["console-alerts-ring"] });
  };
  const fail = (e: unknown) => setError(describeFailedRefundError(e) ?? describeError(e));
  const retry = useMutation({ mutationFn: (r: FailedRefund) => failedRefunds.retry(r.id), onSuccess: () => done("Sent to the gateway again. It shows here again if it fails."), onError: fail });
  const paid = useMutation({
    mutationFn: (v: { r: FailedRefund; reference: string; note: string | null }) => failedRefunds.paidOutside(v.r.id, v.reference, v.note),
    onSuccess: () => done("Recorded as paid by transfer. The customer's bill shows it as refunded."),
    onError: fail,
  });

  const onRetry = async (r: FailedRefund) => {
    setMsg(null);
    setError(null);
    if (await ask.confirm({ title: `Try the ${formatInr(r.amount)} refund again?`, body: `Order #${r.order_number}. The gateway is asked again within a few minutes.`, confirmLabel: "Try again" })) retry.mutate(r);
  };
  const onPaid = async (r: FailedRefund) => {
    setMsg(null);
    setError(null);
    const reference = await ask.prompt({ title: `${formatInr(r.amount)} paid by bank or UPI transfer?`, body: "Only after the money has gone to the customer.", label: "Transfer reference (UTR or UPI reference)", maxLength: 100 });
    if (reference === null) return;
    const note = await ask.prompt({ title: "Anything to note?", label: "Note (optional)", optional: true, maxLength: 300 });
    paid.mutate({ r, reference, note });
  };

  if (!adminUser) return <NotForRole crumbs={[{ label: "Support", href: "/support" }]} title="Failed refunds" />;
  const data = list.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "Support", href: "/support" }]} title="Failed refunds" sub={<>
        Refunds the payment gateway could not make (six tries, or cancelled by the gateway). The customer is still owed the money, and their bill shows the refund
        as not gone through. Try it again, or send it by bank or UPI transfer and record the reference. Each step is logged under you and in the order&apos;s history.
      </>} />
      {msg ? <p className="text-sm text-mint-ink">{msg}</p> : null}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{describeError(list.error)}</p> : !data ? null : (
        <>
          <Card title={`Waiting for you (${data.failed.length})`} flush>
            {data.failed.length === 0 ? <EmptyState compact title="No failed refunds." hint="A refund that fails rings here and on the Dashboard's alerts." /> : (
              <Table head={["Order", "Customer", "Amount", "Why it failed", "Asked", "Failed", ""]}>
                {data.failed.map((r) => (
                  <tr key={r.id} className="border-t border-line-soft align-top">
                    <td className="px-3 py-2"><Link className="font-bold text-primary-ink hover:underline" href={`/orders/${r.order_id}`}>#{r.order_number}</Link><span className="block text-xs text-muted">{r.store_code ?? ""}</span></td>
                    <td className="px-3 py-2">{r.customer_name ?? "—"}</td>
                    <td className="px-3 py-2 font-bold">{formatInr(r.amount)}<span className="block text-xs font-normal text-muted">{r.reason ?? ""}</span></td>
                    <td className="px-3 py-2 text-xs">{r.last_error ?? "—"}<span className="block text-muted">{r.provider}, {r.attempts} tr{r.attempts === 1 ? "y" : "ies"}</span></td>
                    <td className="px-3 py-2 text-xs">{fmtDate(r.asked_at)}</td>
                    <td className="px-3 py-2 text-xs">{fmtDate(r.failed_at)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        {r.can_retry ? <Button size="sm" loading={retry.isPending && retry.variables?.id === r.id} onClick={() => void onRetry(r)}>Try again</Button> : null}
                        <Button size="sm" variant="secondary" loading={paid.isPending && paid.variables?.r.id === r.id} onClick={() => void onPaid(r)}>Paid by transfer</Button>
                      </div>
                      {!r.can_retry && r.no_retry && NO_RETRY[r.no_retry] ? <p className="mt-1 text-xs text-muted">{NO_RETRY[r.no_retry]}</p> : null}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title="Settled in the last 30 days" flush>
            {data.settled.length === 0 ? <EmptyState compact title="Nothing settled in the last 30 days." /> : (
              <Table head={["Order", "Amount", "What was done", "By", "When"]}>
                {data.settled.map((r) => (
                  <tr key={r.id} className="border-t border-line-soft align-top">
                    <td className="px-3 py-2"><Link className="font-bold text-primary-ink hover:underline" href={`/orders/${r.order_id}`}>#{r.order_number}</Link></td>
                    <td className="px-3 py-2">{formatInr(r.amount)}</td>
                    <td className="px-3 py-2 text-xs">{SETTLED[r.status] ?? r.status}{r.paid_reference ? ` · ref ${r.paid_reference}` : ""}{r.resolve_note && r.status === "paid_outside" ? ` · ${r.resolve_note}` : ""}</td>
                    <td className="px-3 py-2 text-xs">{r.resolved_by_name ?? "—"}</td>
                    <td className="px-3 py-2 text-xs">{r.resolved_at ? fmtDate(r.resolved_at) : "—"}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
