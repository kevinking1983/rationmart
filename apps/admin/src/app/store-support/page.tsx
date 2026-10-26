"use client";

import { TICKET_STATUS_LABEL } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { age, useDeskRefs } from "@/components/support";
import { Badge, Spinner, Table } from "@/components/ui";
import { describeDeskError, qk, supportApi } from "@/lib/api";
import { useNow } from "@/lib/live";
import { useWorkLocations } from "@/lib/shop";
import { useAuth } from "@/stores/auth";

/**
 * Store staff report stock problems here (goods received, wrong stock, damage, transfers). They
 * never change stock themselves: a support agent fixes it from the ticket.
 */
export default function StoreSupportPage() {
  const router = useRouter();
  const storeId = useAuth((s) => s.storeId);
  const { locations } = useWorkLocations();
  const { playbookTitle } = useDeskRefs();
  const now = useNow();
  const tickets = useQuery({ queryKey: qk.storeTickets(storeId), queryFn: () => supportApi.storeTickets(storeId), refetchInterval: 30_000 });
  const locationName = (id: string | null) => locations.find((l) => l.id === id)?.name ?? "—";
  const rows = tickets.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Store support</h1>
          <p className="text-sm text-muted">Stock is changed only by RATION support. Tell them about goods received, wrong stock, damage or moving stock, and they will fix it.</p>
        </div>
        <Link href="/store-support/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-white">Report a problem</Link>
      </div>
      {tickets.isLoading ? <Spinner /> : tickets.error ? <p className="text-sm text-danger">{describeDeskError(tickets.error)}</p> : !rows.length ? (
        <p className="text-sm text-muted">No store tickets yet.</p>
      ) : (
        <Table head={["Ticket", "Location", "Topic", "Raised by", "Age"]}>
          {rows.map((t) => (
            <tr key={t.id} onClick={() => router.push(`/store-support/${t.id}`)} className="cursor-pointer hover:bg-surface-muted/60">
              <td className="px-3 py-2">
                <Link href={`/store-support/${t.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-primary">{t.ticket_number}</Link>
                <span className="mt-0.5 block"><Badge value={t.status} label={TICKET_STATUS_LABEL[t.status]} /></span>
              </td>
              <td className="px-3 py-2">{locationName(t.store_id)}</td>
              <td className="px-3 py-2">{playbookTitle(t.category)}</td>
              <td className="px-3 py-2 text-muted">{t.profiles?.full_name ?? "Staff"}</td>
              <td className="px-3 py-2 text-muted">{age(t.created_at, now)}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
