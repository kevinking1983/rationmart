"use client";

import { TICKET_STATUS_LABEL } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { MAX_PHOTO_BYTES, PHOTO_TYPES, TicketPhoto, textarea, useDeskRefs } from "@/components/support";
import { Badge, Button, Card, Spinner, fmtDate } from "@/components/ui";
import { describeDeskError, qk, supportApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/** A store ticket from the store's side: the conversation with support, and a reply box. */
export default function StoreTicketPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const { playbookTitle } = useDeskRefs();
  const ticket = useQuery({ queryKey: qk.storeTicket(id), queryFn: () => supportApi.get(id), refetchInterval: 15_000 });
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [inputKey, setInputKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const reply = useMutation({
    mutationFn: () => {
      if (!body.trim()) throw new Error("Write your reply");
      for (const f of files) {
        if (!PHOTO_TYPES.includes(f.type)) throw new Error(`${f.name} is not a JPG, PNG or WebP image`);
        if (f.size > MAX_PHOTO_BYTES) throw new Error(`${f.name} is over 8 MB`);
      }
      return supportApi.reply(userId, id, body.trim(), files.map((f) => ({ body: f, contentType: f.type })));
    },
    onSuccess: () => {
      setBody("");
      setFiles([]);
      setInputKey((k) => k + 1);
      void qc.invalidateQueries({ queryKey: qk.storeTicket(id) });
    },
    onError: (e) => setError(describeDeskError(e)),
  });

  if (ticket.isLoading) return <Spinner />;
  if (ticket.error) return <p className="text-sm text-danger">{describeDeskError(ticket.error)}</p>;
  if (!ticket.data) return <p className="text-muted">Ticket not found. <Link href="/store-support" className="font-semibold text-primary">Back</Link></p>;
  const { ticket: t, messages } = ticket.data;

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/store-support" className="text-sm text-primary">← Store support</Link>
        <h1 className="text-2xl font-bold">{t.ticket_number}</h1>
        <Badge value={t.status} label={TICKET_STATUS_LABEL[t.status]} />
        <span className="text-sm text-muted">{playbookTitle(t.category)} · {fmtDate(t.created_at)}</span>
      </div>
      <Card title="Conversation with support">
        <ol className="space-y-3">
          {messages.map((m) => {
            const fromSupport = m.author_kind === "agent";
            return (
              <li key={m.id} className={`rounded-lg border p-3 text-sm ${fromSupport ? "border-primary-tint bg-primary-tint" : "border-border bg-surface-muted"}`}>
                <p className="mb-1 text-xs text-muted">{fromSupport ? "RATION support" : m.author_id === userId ? "You" : "Store staff"} · {fmtDate(m.created_at)}</p>
                <p className="whitespace-pre-wrap">{m.body}</p>
                {m.attachments.length ? <div className="mt-2 flex flex-wrap gap-2">{m.attachments.map((p) => <TicketPhoto key={p} path={p} />)}</div> : null}
              </li>
            );
          })}
        </ol>
        <form className="mt-4 space-y-2 border-t border-divider pt-4" onSubmit={(e) => { e.preventDefault(); setError(null); reply.mutate(); }}>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={4000} className={textarea} placeholder="Reply to support" />
          <div className="flex flex-wrap items-center gap-3">
            <input
              key={inputKey}
              type="file"
              multiple
              accept={PHOTO_TYPES.join(",")}
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-lg file:border file:border-primary file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary"
              aria-label="Attach photos"
            />
            <Button type="submit" loading={reply.isPending}>Send</Button>
          </div>
          {t.status === "resolved" || t.status === "closed" ? <p className="text-xs text-muted">Replying reopens this ticket.</p> : null}
          {error ? <p className="text-sm text-danger">{error}</p> : null}
        </form>
      </Card>
    </div>
  );
}
