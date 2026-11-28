"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { Badge, Button, Card, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { clawbacks, type Clawback } from "@/lib/store-ops";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

const CLAWBACK_STATUS: Record<Clawback["status"], string> = { open: "To settle", waived: "Waived", settled: "Settled" };

/**
 * Shop clawbacks (0088, admins): a refund paid on a ticket for a B2B order's items is a proven
 * complaint (item problems need a photo), so the shop's goods are charged back to it. Settled ones
 * are deducted when the shop is paid; an admin may waive one with a reason (say, the rider's fault).
 */
export default function ClawbacksPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [status, setStatus] = useState<"open" | "waived" | "settled" | "">("open");
  const list = useQuery({ queryKey: ["clawbacks", status], queryFn: () => clawbacks.list(status || null), enabled: adminUser });
  const [error, setError] = useState<string | null>(null);
  const decide = useMutation({
    mutationFn: ({ id, s, note }: { id: string; s: Clawback["status"]; note?: string }) => clawbacks.decide(id, s, note),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["clawbacks"] }); },
    onError: (e) => setError(describeError(e)),
  });
  if (!adminUser) return <NotForRole crumbs={[{ label: "Stores", href: "/stores" }]} title="Shop clawbacks" />;
  // console3 build (p30): the reason is asked in the Console's own dialog (Waive stays off until one is typed).
  const waive = async (c: Clawback) => {
    const note = await ask.prompt({ title: `Why waive the ${formatInr(c.amount)} charge to ${c.store_name}?`, label: "Reason", confirmLabel: "Waive" });
    if (note?.trim()) decide.mutate({ id: c.id, s: "waived", note: note.trim() });
  };
  const rows = list.data ?? [];
  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "Stores", href: "/stores" }]} title="Shop clawbacks" sub={<>When support refunds a B2B order&apos;s items (missing, damaged, wrong or expired, with a photo), the amount is charged back to the shop, up to the items&apos; value.
          Mark it settled once it is deducted from the shop&apos;s payout, or waive it with a reason.</>} />
      <Toolbar card>
      <div className="w-48">
        <Select label="Show" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="open">To settle</option>
          <option value="settled">Settled</option>
          <option value="waived">Waived</option>
          <option value="">All</option>
        </Select>
      </div>
      </Toolbar>
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{describeError(list.error)}</p> : !rows.length ? <EmptyState title="Nothing here" hint="Complaints charged back to shops show here. Try another filter." /> : (
        <Card><Table head={["When", "Shop", "Order", "Ticket", "Items", "Amount", "Status", ""]}>
          {rows.map((c) => (
            <tr key={c.id}>
              <td className="px-3 py-2 text-xs">{fmtDate(c.created_at)}</td>
              <td className="px-3 py-2">{c.store_name} <span className="text-xs text-muted">{c.store_code}</span></td>
              <td className="px-3 py-2">{c.order_id ? <Link href={`/orders/${c.order_id}`} className="font-bold text-primary-ink">#{c.order_number}</Link> : `#${c.order_number}`}</td>
              <td className="px-3 py-2">{c.ticket_id ? <Link href={`/support/${c.ticket_id}`} className="font-bold text-primary-ink">{c.ticket_number ?? "Ticket"}</Link> : "—"}</td>
              <td className="px-3 py-2 text-xs">{c.items.map((i) => `${i.name} ${i.unit_label} × ${i.quantity}`).join(", ")}</td>
              <td className="px-3 py-2 font-semibold">{formatInr(c.amount)}</td>
              <td className="px-3 py-2"><Badge value={c.status === "open" ? "pending" : c.status === "settled" ? "delivered" : "closed"} label={CLAWBACK_STATUS[c.status]} />{c.note ? <span className="block text-xs text-muted">{c.note}{c.decided_by_name ? ` · ${c.decided_by_name}` : ""}</span> : null}</td>
              <td className="space-x-1 px-3 py-2">
                {c.status === "open" ? (
                  <>
                    <Button size="sm" variant="secondary" loading={decide.isPending && decide.variables?.id === c.id} onClick={() => decide.mutate({ id: c.id, s: "settled" })}>Settled</Button>
                    <Button size="sm" variant="ghost" onClick={() => void waive(c)}>Waive</Button>
                  </>
                ) : <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: c.id, s: "open" })}>Reopen</Button>}
              </td>
            </tr>
          ))}
        </Table></Card>
      )}
    </div>
  );
}
