"use client";

import { TICKET_STATUS_LABEL } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { age, useDeskRefs } from "@/components/support";
import { EmptyState, LinkButton, PageHead } from "@/components/page-head";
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
      <PageHead
        crumbs={["Store support"]}
        title="Store support"
        sub="Stock is changed only by RATION support. Tell them about goods received, wrong stock, damage or moving stock, and they will fix it."
        actions={<LinkButton href="/store-support/new">Report a problem</LinkButton>}
      />
      {tickets.isLoading ? <Spinner /> : tickets.error ? <p className="text-sm text-danger-ink">{describeDeskError(tickets.error)}</p> : !rows.length ? (
        <EmptyState title="No store tickets yet" hint="Something wrong at the location? Report it and support answers here." action={<LinkButton href="/store-support/new">Report a problem</LinkButton>} />
      ) : (
        <Table head={["Ticket", "Location", "Topic", "Raised by", "Age"]}>
          {rows.map((t) => (
            <tr key={t.id} onClick={() => router.push(`/store-support/${t.id}`)} className="cursor-pointer hover:bg-sunken/60">
              <td className="px-3 py-2">
                <Link href={`/store-support/${t.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-primary-ink">{t.ticket_number}</Link>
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
