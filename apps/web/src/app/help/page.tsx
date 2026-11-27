"use client";

import { TICKET_STATUS_CUSTOMER } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { Empty, Spinner, formatDate, formatTime } from "@/components/ui";
import { queryKeys, supportApi } from "@/lib/api";
import { isOpenTicket } from "@/lib/support";
import { useAuth } from "@/stores/auth";

export default function HelpPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/help");
  }, [status, router]);
  const tickets = useQuery({ queryKey: queryKeys.myTickets(userId), queryFn: supportApi.mine, enabled: !!userId, refetchInterval: 30_000 });
  const playbooks = useQuery({ queryKey: queryKeys.supportPlaybooks, queryFn: () => supportApi.playbooks(), staleTime: 10 * 60_000 });
  const label = (category: string) => playbooks.data?.find((p) => p.category === category)?.customer_label ?? "Help request";

  if (tickets.isLoading || status === "loading") return <div className="py-20 text-center"><Spinner /></div>;
  return (
    <div className="py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-display font-black">Your help requests</h1>
        <Link href="/help/new" className="rounded-xl bg-primary px-4 py-2 font-extrabold text-on-primary hover:bg-primary-dark">New help request</Link>
      </div>
      <p className="mt-1 text-body text-muted">For a problem with an order, you can also open the order and choose &ldquo;Get help with this order&rdquo;.</p>
      {tickets.data?.length ? (
        <ul className="mt-4 space-y-3">
          {tickets.data.map((t) => (
            <li key={t.id}>
              <Link href={`/help/${t.id}`} className="block rounded-card border border-line bg-card p-4 hover:border-primary-ink">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 font-semibold">
                    <span className={`h-2 w-2 rounded-full ${t.status === "waiting_customer" ? "bg-gold" : isOpenTicket(t) ? "bg-primary-light" : "bg-border"}`} />
                    {TICKET_STATUS_CUSTOMER[t.status]}
                  </span>
                  <span className="text-body text-muted">Updated {formatDate(t.updated_at)}, {formatTime(t.updated_at)}</span>
                </div>
                <p className="mt-1 text-body">{label(t.category)}</p>
                <p className="mt-1 text-caption text-muted">#{t.ticket_number}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No help requests" body="If something goes wrong with an order, tell us here and the RationMart support team will sort it out." />
      )}
    </div>
  );
}
