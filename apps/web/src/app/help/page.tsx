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
import { word } from "@ration/shared/src/words";

export default function HelpPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/help");
  }, [status, router]);
  const tickets = useQuery({ queryKey: queryKeys.myTickets(userId), queryFn: supportApi.mine, enabled: !!userId, refetchInterval: 30_000 });
  const playbooks = useQuery({ queryKey: queryKeys.supportPlaybooks, queryFn: () => supportApi.playbooks(), staleTime: 10 * 60_000 });
  const label = (category: string) => playbooks.data?.find((p) => p.category === category)?.customer_label ?? word("help.helpRequest");

  if (tickets.isLoading || status === "loading") return <div className="py-20 text-center"><Spinner /></div>;
  return (
    <div className="py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-display font-black">{word("common.yourHelpRequests")}</h1>
        <Link href="/help/new" className="rounded-xl bg-primary px-4 py-2 font-extrabold text-on-primary hover:bg-primary-dark">{word("common.newHelpRequest")}</Link>
      </div>
      <p className="mt-1 text-body text-muted">{word("help.forAProblemWith")}</p>
      {tickets.data?.length ? (
        <ul className="mt-4 space-y-3">
          {tickets.data.map((t) => (
            <li key={t.id}>
              <Link href={`/help/${t.id}`} className="block rounded-card border border-line bg-card p-4 hover:border-primary-ink">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 font-semibold">
                    <span className={`h-2 w-2 rounded-full ${t.status === "waiting_customer" ? "bg-gold" : isOpenTicket(t) ? "bg-mint-ink" : "bg-line"}`} />
                    {TICKET_STATUS_CUSTOMER[t.status]}
                  </span>
                  <span className="text-body text-muted">{word("help.updated")}{formatDate(t.updated_at)}, {formatTime(t.updated_at)}</span>
                </div>
                <p className="mt-1 text-body">{label(t.category)}</p>
                <p className="mt-1 text-caption text-muted">#{t.ticket_number}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={word("help.noHelpRequests")} body={word("help.ifSomethingGoesWrong")} />
      )}
    </div>
  );
}
