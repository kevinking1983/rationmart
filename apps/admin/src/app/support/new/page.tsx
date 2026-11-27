"use client";

import type { Ticket } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { textarea, useDeskRefs } from "@/components/support";
import { PageHead } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner } from "@/components/ui";
import { useWalletOn } from "@/components/wallet-switch";
import { describeDeskError, desk, qk } from "@/lib/api";
import { TEST_NUMBERS } from "@/lib/env";

/**
 * Log a ticket for a customer who phoned, messaged on WhatsApp or emailed. It opens like any other
 * ticket (first-response clock included); the agent then works it on the ticket screen.
 */
export default function NewTicketPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { playbooks } = useDeskRefs();
  const [f, setF] = useState({ phone: "", order: "", category: "", body: "", source: "phone" as "phone" | "whatsapp" | "email", refund: "" as Ticket["refund_preference"] | "" });
  // Where the refund goes: the customer is always asked while the wallet is On; while Off it goes back
  // to how they paid and nothing is asked (0114).
  const wallet = useWalletOn();
  const [error, setError] = useState<string | null>(null);
  const book = playbooks.data?.find((p) => p.category === f.category);

  const log = useMutation({
    mutationFn: () => {
      const digits = f.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
      if (!(TEST_NUMBERS ? /^[5-9]\d{9}$/ : /^[6-9]\d{9}$/).test(digits)) throw new Error("Enter the customer's 10-digit mobile number");
      if (!book) throw new Error("Choose what the problem is about");
      if (book.item_issue && !f.order.trim()) throw new Error("Enter the order number: this kind of problem is about an order");
      if (!f.body.trim()) throw new Error("Write down what the customer said");
      if (wallet.on && book.remedy.kind === "refund" && !f.refund) throw new Error("Ask the customer: to their UPI/card or to their wallet?");
      return desk.logTicket({ phone: digits, order_number: f.order.trim() || undefined, category: f.category, body: f.body.trim(), source: f.source, refund_preference: wallet.on && f.refund ? f.refund : undefined });
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: qk.supportInbox() });
      router.push(`/support/${id}`);
    },
    onError: (e) => setError(describeDeskError(e)),
  });

  if (playbooks.isLoading) return <Spinner />;
  return (
    <div className="max-w-2xl space-y-4">
      <PageHead crumbs={[{ label: "Support inbox", href: "/support" }]} title="New ticket" sub="Log a phone call, WhatsApp message or email from a customer. Their words become the first message on the ticket." />
      <Card>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setError(null); log.mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer's mobile number" inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="10-digit number on their RATION account" autoFocus />
            <Field label={`Order number${book?.item_issue ? "" : " (optional)"}`} value={f.order} onChange={(e) => setF({ ...f, order: e.target.value.toUpperCase() })} placeholder="e.g. RT26482910365571" />
            <Select label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              <option value="">Choose…</option>
              {(playbooks.data ?? []).filter((p) => p.kind === "customer").map((p) => <option key={p.category} value={p.category}>{p.title}</option>)}
            </Select>
            <Select label="Contacted us by" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value as typeof f.source })}>
              <option value="phone">Phone</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
            </Select>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">What they said</span>
            <textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={5} maxLength={4000} className={textarea} placeholder="In the customer's words: what happened, which items, what they would like" />
          </label>
          {wallet.on ? (
            <Select label="If a refund is due: to their UPI/card or to their wallet? (ask the customer)" value={f.refund} onChange={(e) => setF({ ...f, refund: e.target.value as Ticket["refund_preference"] | "" })}>
              <option value="">Not asked yet</option>
              <option value="original">Back to how they paid (UPI, card or bank; a cash order by bank or UPI transfer)</option>
              <option value="wallet">RATION wallet (instant)</option>
              <option value="coupon">Coupon (one use, 90 days, any store, no minimum order)</option>
            </Select>
          ) : (
            <p className="text-xs text-muted">A refund goes back to how the customer paid (a cash order by bank or UPI transfer): the wallet is Off in Settings.</p>
          )}
          {book?.item_issue ? <p className="text-xs text-muted">Item problems: choose the affected items in the refund form on the ticket.</p> : null}
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
          <Button type="submit" loading={log.isPending}>Log ticket</Button>
        </form>
      </Card>
    </div>
  );
}
