"use client";

import { DUES_PAID_VIA_LABEL, DUES_REASON_LABEL, penaltyLines, type Dues } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Card } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

type Untyped = { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }> } } } };

/** A cancelled order the customer could not be reached for or refused at the door: the penalty and what is due. */
export function PenaltyNote({ orderId }: { orderId: string }) {
  const dues = useQuery({
    queryKey: ["order-dues", orderId],
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as Untyped).from("customer_dues")
        .select("id, order_id, order_number, reason, amount, breakdown, from_refund, owed, status, paid_via, settled_at, created_at").eq("order_id", orderId).maybeSingle();
      if (error) throw error;
      return data as Dues | null;
    },
  });
  const d = dues.data;
  if (!d) return null;
  return (
    <Card>
      <h2 className="text-card-title font-extrabold">{word("common.notDelivered")}{DUES_REASON_LABEL[d.reason].toLowerCase()}</h2>
      <p className="text-body text-muted">{word("common.theItemsWentBack")}</p>
      <dl className="mt-2 space-y-1 text-body">
        {penaltyLines(d.breakdown).map((l) => <div key={l.label} className="flex justify-between"><dt>{l.label}</dt><dd>{formatInr(l.amount)}</dd></div>)}
        <div className="flex justify-between font-semibold"><dt>{word("common.penalty")}</dt><dd>{formatInr(d.amount)}</dd></div>
      </dl>
      {d.from_refund > 0 ? <p className="mt-2 text-body text-muted">{formatInr(d.from_refund)}{word("common.wasKeptFromYour")}</p> : null}
      {d.status === "open" ? (
        <p className="mt-2 text-body text-danger-ink">{formatInr(d.owed)}{word("door.isDueCashOn")}<Link href="/account/dues" className="font-semibold text-primary-ink">{word("common.payDues")}</Link></p>
      ) : d.owed > 0 ? (
        <p className="mt-2 text-body text-mint-ink">{d.status === "waived" ? word("common.waivedByRationmart") : word("common.paid", { value: d.paid_via ? `, ${DUES_PAID_VIA_LABEL[d.paid_via]}` : "" })}</p>
      ) : null}
      <p className="mt-2 text-caption text-muted">{word("door.thinkThisIsWrong")}</p>
    </Card>
  );
}
