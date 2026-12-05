"use client";

import { TICKET_STATUS_CUSTOMER, describeSupportError, refundSplitText, type RefundDestination, type Ticket } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Attachments, PhotoPicker, toUploads } from "@/components/support/Photos";
import { Button, Card, Empty, Spinner, formatDate, formatTime } from "@/components/ui";
import { ordersApi, queryKeys, supportApi } from "@/lib/api";
import { isOpenTicket } from "@/lib/support";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

const REFUNDED_TO: Record<RefundDestination, string> = {
  wallet: "refunded to your RationMart wallet",
  original: "refunded to your original payment method",
  manual: "refunded by transfer",
  coupon: "refunded as a coupon (its code is in the messages; one use within 90 days, any store, no minimum order)",
};

const when = (iso: string) => `${formatDate(iso)}, ${formatTime(iso)}`;

function Rating({ ticket }: { ticket: Ticket }) {
  const qc = useQueryClient();
  const [stars, setStars] = useState(0);
  const [note, setNote] = useState("");
  const rate = useMutation({
    mutationFn: () => supportApi.rate(ticket.id, stars, note.trim()),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ticket(ticket.id) }),
  });
  if (ticket.rating) {
    return (
      <Card>
        <h2 className="text-card-title font-extrabold">{word("help.thanksForYourFeedback")}</h2>
        <p className="mt-1 text-heading text-gold-ink" aria-label={word("help.youRatedOutOf", { rating: ticket.rating })}>{"★".repeat(ticket.rating)}<span className="text-line">{"★".repeat(5 - ticket.rating)}</span></p>
        {ticket.rating_note ? <p className="mt-1 text-body text-muted">{ticket.rating_note}</p> : null}
      </Card>
    );
  }
  return (
    <Card>
      <h2 className="text-card-title font-extrabold">{word("help.howDidWeDo")}</h2>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label={word("help.rating")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} ${n === 1 ? word("help.star") : word("help.stars")}`} onClick={() => setStars(n)}
            className={`text-display leading-none ${n <= stars ? "text-gold-ink" : "text-line hover:text-gold-ink/60"}`}>★</button>
        ))}
      </div>
      {stars ? (
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); rate.mutate(); }}>
          <textarea name="rating_note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={word("help.anythingYouWouldLike")}
            className="w-full rounded-xl border border-line bg-card px-3 py-2 text-[15px] text-ink outline-none placeholder:text-muted focus:border-primary-ink focus:ring-1 focus:ring-primary-ink" />
          {rate.error ? <p className="text-body text-danger-ink">{describeSupportError(rate.error)}</p> : null}
          <Button type="submit" size="sm" loading={rate.isPending}>{word("common.sendRating")}</Button>
        </form>
      ) : null}
    </Card>
  );
}

function ReplyBox({ ticket, userId }: { ticket: Ticket; userId: string }) {
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const send = useMutation({
    mutationFn: () => {
      if (!body.trim()) throw new Error("Write a message first.");
      return supportApi.reply(userId, ticket.id, body.trim(), toUploads(files));
    },
    onSuccess: () => {
      setBody("");
      setFiles([]);
      void qc.invalidateQueries({ queryKey: queryKeys.ticket(ticket.id) });
      void qc.invalidateQueries({ queryKey: queryKeys.myTickets(userId) });
    },
  });
  return (
    <Card>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
        <label className="block space-y-1">
          <span className="text-body font-semibold">{ticket.status === "resolved" ? word("help.stillNeedHelpReply") : word("common.reply")}</span>
          <textarea name="body" rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={word("help.writeAMessageTo")}
            className="w-full rounded-xl border border-line bg-card px-3 py-2 text-[15px] text-ink outline-none placeholder:text-muted focus:border-primary-ink focus:ring-1 focus:ring-primary-ink" />
        </label>
        <PhotoPicker id="reply-photos" files={files} onChange={setFiles} />
        {send.error ? <p className="text-body text-danger-ink">{describeSupportError(send.error)}</p> : null}
        <Button type="submit" loading={send.isPending}>{word("common.send")}</Button>
      </form>
    </Card>
  );
}

export default function HelpRequestPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  useEffect(() => {
    if (status === "signed_out") router.replace(`/login?next=${encodeURIComponent(`/help/${id}`)}`);
  }, [status, router, id]);

  const qc = useQueryClient();
  // Live: new replies arrive over realtime; a slow poll covers status changes and dropped connections.
  const data = useQuery({ queryKey: queryKeys.ticket(id), queryFn: () => supportApi.get(id), enabled: !!id && !!userId, refetchInterval: 60_000 });
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`ticket-${id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages", filter: `ticket_id=eq.${id}` }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.ticket(id) });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, qc]);
  const playbooks = useQuery({ queryKey: queryKeys.supportPlaybooks, queryFn: () => supportApi.playbooks(), staleTime: 10 * 60_000 });
  const settings = useQuery({ queryKey: queryKeys.supportSettings, queryFn: supportApi.settings, staleTime: 10 * 60_000 });
  const orderId = data.data?.ticket.order_id;
  const order = useQuery({ queryKey: queryKeys.order(orderId ?? ""), queryFn: () => ordersApi.get(orderId!), enabled: !!orderId });

  if (data.isLoading || !userId) return <div className="py-20 text-center"><Spinner /></div>;
  if (!data.data) return <Empty title={word("help.helpRequestNotFound")} action={word("common.yourHelpRequests")} href="/help" />;

  const { ticket, messages, refunds } = data.data;
  const issue = playbooks.data?.find((p) => p.category === ticket.category)?.customer_label ?? "Help request";

  return (
    <div className="grid gap-6 py-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div>
          <p className="text-body text-muted"><Link href="/help" className="underline">{word("common.yourHelpRequests")}</Link></p>
          <h1 className="mt-1 text-display font-black">{issue}</h1>
          <p className="text-body text-muted">#{ticket.ticket_number}{word("help.opened")}{when(ticket.created_at)}</p>
        </div>
        <ol className="space-y-3" aria-label={word("common.conversation")}>
          {messages.filter((m) => !m.internal).map((m) =>
            m.author_kind === "system" ? (
              <li key={m.id} className="text-center text-caption text-muted">{m.body} · {when(m.created_at)}</li>
            ) : (
              <li key={m.id} className={`flex ${m.author_kind === "customer" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] rounded-card px-4 py-3 ${m.author_kind === "customer" ? "bg-primary text-on-primary" : "border border-line bg-card"}`}>
                  <p className={`text-caption font-semibold ${m.author_kind === "customer" ? "text-on-primary-muted" : "text-primary-ink"}`}>{m.author_kind === "customer" ? word("common.you") : word("help.rationmartSupport")}</p>
                  <p className="mt-1 whitespace-pre-wrap text-body">{m.body}</p>
                  <Attachments paths={m.attachments} className="mt-2" />
                  <p className={`mt-1 text-right text-[11px] ${m.author_kind === "customer" ? "text-on-primary-muted" : "text-muted"}`}>{when(m.created_at)}</p>
                </div>
              </li>
            ),
          )}
        </ol>
        {ticket.status === "closed" ? (
          <Card className="text-body">{word("help.thisRequestIsClosedNeed")}<Link href={`/help/new${ticket.order_id ? `?order=${ticket.order_id}` : ""}`} className="font-semibold text-primary-ink underline">{word("help.startANewRequest")}</Link></Card>
        ) : (
          <ReplyBox ticket={ticket} userId={userId} />
        )}
      </div>
      <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <Card>
          <p className="text-caption uppercase tracking-wide text-muted">{word("help.status")}</p>
          <p className="text-heading font-bold">{TICKET_STATUS_CUSTOMER[ticket.status]}</p>
          <p className="mt-1 text-body text-muted">
            {ticket.status === "waiting_customer" ? word("help.weNeedAReply") : isOpenTicket(ticket) ? word("help.theRationmartSupportTeam") : ticket.resolved_at ? word("help.resolved", { resolved_at: when(ticket.resolved_at) }) : ""}
          </p>
          {ticket.order_id ? (
            <p className="mt-3 text-body">
              <Link href={`/account/orders/${ticket.order_id}`} className="text-primary-ink underline">{order.data ? word("common.order3", { order_number: order.data.order_number }) : word("help.viewOrder")}</Link>
            </p>
          ) : null}
        </Card>
        {refunds.length ? (
          <Card>
            <h2 className="text-card-title font-extrabold">{word("common.refunds")}</h2>
            <ul className="mt-2 space-y-2 text-body">
              {refunds.map((r) => (
                <li key={r.id}>
                  <b>{formatInr(r.amount)}</b> {r.destination === "original" && r.to_wallet ? word("help.refunded2", { value: refundSplitText(r.amount - r.to_wallet, order.data?.payment_method, r.to_wallet) }) : REFUNDED_TO[r.destination]}
                  <span className="block text-caption text-muted">
                    {formatDate(r.created_at)}
                    {r.destination === "original" && r.amount > (r.to_wallet ?? 0) ? word("help.takes", { value: r.to_wallet ? word("help.thePaymentPart") : "", value2: settings.data?.refund_settlement_text ?? word("help.n5To7Working") }) : ""}
                    {r.destination === "manual" && r.reference ? word("help.reference2", { reference: r.reference }) : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        {ticket.status === "resolved" || ticket.status === "closed" ? <Rating ticket={ticket} /> : null}
      </aside>
    </div>
  );
}
