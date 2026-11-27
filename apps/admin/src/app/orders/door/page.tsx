"use client";

import { DUES_PAID_VIA_LABEL, DUES_REASON_LABEL, DUES_STATUS_LABEL, describeDoorError, penaltyLines, type AdminDues, type DuesStatus } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { MockFlagsCard } from "@/components/riders-app";
import { EmptyState, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { door } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/**
 * At the door (0073): deliveries made away from the customer's pin (flagged for support), and
 * customers' dues from failed deliveries. Admins waive dues or record them paid in cash, with a
 * reason, under their name. Support agents read both and clear flags.
 */
export default function AtTheDoorPage() {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  const [allFlags, setAllFlags] = useState(false);
  const [duesStatus, setDuesStatus] = useState<DuesStatus | null>("open");
  const flags = useQuery({ queryKey: ["door-flags", allFlags], queryFn: () => door.admin.flags(!allFlags) });
  const dues = useQuery({ queryKey: ["door-dues", duesStatus], queryFn: () => door.admin.dues(duesStatus) });
  const [error, setError] = useState<string | null>(null);
  const settle = useMutation({
    mutationFn: ({ d, action }: { d: AdminDues; action: "waive" | "cash" }) => {
      const note = prompt(action === "waive" ? `Why waive ${formatInr(d.owed)} for order #${d.order_number}?` : `Record ${formatInr(d.owed)} for order #${d.order_number} as paid in cash. Where and to whom?`);
      if (!note?.trim()) throw new Error("REASON_REQUIRED");
      return door.admin.settleDues(d.id, action, note.trim());
    },
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["door-dues"] }); },
    onError: (e) => setError(describeDoorError(e)),
  });

  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "Orders", href: "/orders" }]} title="At the door" sub={<>Riders deliver within the distance set in <Link href="/riders/rules" className="text-primary-ink">Delivery rules</Link> of the customer&apos;s pin. Away from it they need a reason and the customer&apos;s code, and the order is flagged here for support. Not reachable or refused: support files the failed delivery, an admin approves, and the penalty is kept from the refund or owed as dues.</>} />

      {admin ? <MockFlagsCard /> : null}

      <Card title="Delivered away from the pin" actions={<Button size="sm" variant="ghost" onClick={() => setAllFlags(!allFlags)}>{allFlags ? "Open only" : "Show cleared too"}</Button>}>
        {flags.isLoading ? <Spinner /> : flags.error ? <p className="text-sm text-danger-ink">{describeDoorError(flags.error)}</p> : !flags.data?.length ? <EmptyState compact title="Nothing flagged" hint="Deliveries made away from the customer's pin show here to check." /> : (
          <Table head={["When", "Order", "Rider", "Distance", "Reason", "Status"]}>
            {flags.data.map((f) => (
              <tr key={f.order_id}>
                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(f.flagged_at)}</td>
                <td className="px-3 py-2"><Link href={`/orders/${f.order_id}`} className="font-semibold text-primary-ink">#{f.order_number}</Link><span className="block text-xs text-muted">{f.store} · {formatInr(f.total)} · {f.payment_method === "cod" ? "cash" : "prepaid"}</span></td>
                <td className="px-3 py-2">{f.rider ?? "—"}</td>
                <td className="px-3 py-2">{f.delivered_m !== null ? `${f.delivered_m} m` : "No location"}</td>
                <td className="px-3 py-2">“{f.away_reason}”{f.code_override ? <span className="block text-xs text-muted">Without the code (admin)</span> : null}</td>
                <td className="px-3 py-2">{f.flag_cleared_at ? <span className="text-xs text-muted">Cleared by {f.cleared_by} · {f.flag_note}</span> : <Badge value="open" label="Open" />}</td>
              </tr>
            ))}
          </Table>
        )}
        <p className="mt-2 text-xs text-muted">Open an order to see the rider&apos;s record at the door and clear its flag.</p>
      </Card>

      <Card
        title="Dues"
        actions={
          <select value={duesStatus ?? ""} onChange={(e) => setDuesStatus((e.target.value || null) as DuesStatus | null)} className="h-8 rounded-lg border border-line bg-card px-2 text-sm" aria-label="Show dues">
            <option value="open">Open</option>
            <option value="paid">Paid</option>
            <option value="waived">Waived</option>
            <option value="">All</option>
          </select>
        }
      >
        {dues.isLoading ? <Spinner /> : dues.error ? <p className="text-sm text-danger-ink">{describeDoorError(dues.error)}</p> : !dues.data?.length ? <EmptyState compact title="No dues here" /> : (
          <Table head={["When", "Customer", "Order", "Penalty", "Owed", "Status", ""]}>
            {dues.data.map((d) => (
              <tr key={d.id}>
                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(d.created_at)}</td>
                <td className="px-3 py-2">{d.customer ?? "—"}</td>
                <td className="px-3 py-2"><Link href={`/orders/${d.order_id}`} className="font-semibold text-primary-ink">#{d.order_number}</Link><span className="block text-xs text-muted">{DUES_REASON_LABEL[d.reason]}</span></td>
                <td className="px-3 py-2" title={penaltyLines(d.breakdown).map((l) => `${l.label} ${formatInr(l.amount)}`).join("\n")}>{formatInr(d.amount)}{d.from_refund > 0 ? <span className="block text-xs text-muted">{formatInr(d.from_refund)} from the refund</span> : null}</td>
                <td className="px-3 py-2 font-semibold">{formatInr(d.owed)}</td>
                <td className="px-3 py-2">
                  <Badge value={d.status === "open" ? "pending" : d.status === "paid" ? "approved" : "closed"} label={DUES_STATUS_LABEL[d.status]} />
                  {d.status !== "open" ? <span className="block text-xs text-muted">{d.paid_via ? DUES_PAID_VIA_LABEL[d.paid_via] : ""}{d.settled_by_name ? ` · ${d.settled_by_name}` : ""}{d.settle_note ? ` · ${d.settle_note}` : ""}</span> : null}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {admin && d.status === "open" ? (
                    <span className="flex gap-2">
                      <Button size="sm" variant="secondary" loading={settle.isPending && settle.variables?.d.id === d.id && settle.variables.action === "cash"} onClick={() => settle.mutate({ d, action: "cash" })}>Paid in cash</Button>
                      <Button size="sm" variant="ghost" loading={settle.isPending && settle.variables?.d.id === d.id && settle.variables.action === "waive"} onClick={() => settle.mutate({ d, action: "waive" })}>Waive</Button>
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        )}
        {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
        <p className="mt-2 text-xs text-muted">Customers pay dues online or from their RATION wallet (Account &gt; Dues); cash on delivery comes back when nothing is open.</p>
      </Card>
    </div>
  );
}
