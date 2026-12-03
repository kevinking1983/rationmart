"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ROLE_LABEL, describeError } from "@/lib/api";
import { addOrderNote, orderNotes } from "@/lib/console-a";

import { Button, Card, Checkbox, Spinner, fmtDate } from "./ui";

/**
 * Private notes on an order, for the location's staff, support agents and admins: each with who and
 * when, never shown to the customer. A note marked "show to rider" also shows in the delivery app to
 * the rider the order is assigned to.
 */
export function OrderNotesCard({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const key = ["order-notes", orderId];
  const notes = useQuery({ queryKey: key, queryFn: () => orderNotes(orderId) });
  const [body, setBody] = useState("");
  const [rider, setRider] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => addOrderNote(orderId, body.trim(), rider),
    onSuccess: () => {
      setBody("");
      setRider(false);
      setError(null);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => setError(describeError(e)),
  });
  return (
    <Card title="Notes (private)">
      <p className="mb-2 text-xs text-muted">For RATION staff, support and admins. The customer never sees these.</p>
      {notes.isLoading ? <Spinner /> : notes.error ? <p className="text-sm text-danger-ink">{describeError(notes.error)}</p> : (
        <ul className="space-y-2 text-sm">
          {(notes.data ?? []).map((n) => (
            <li key={n.id} className="rounded-lg border border-line p-2">
              <p className="whitespace-pre-wrap">{n.body}</p>
              <p className="mt-1 text-xs text-muted">
                {/* heavy build (0150): the heavy-order rule's note has no author. */}
                {n.author_name ?? (!n.author_id && n.body.startsWith("Heavy order") ? "Delivery rules" : "Someone")}{n.author_role ? ` · ${ROLE_LABEL[n.author_role] ?? n.author_role}` : ""} · {fmtDate(n.created_at)}
                {n.show_to_rider ? <span className="ml-1 rounded-full bg-mint px-2 py-0.5 font-semibold text-primary-ink">Shown to rider</span> : null}
              </p>
            </li>
          ))}
          {!notes.data?.length ? <li className="text-xs text-muted">No notes yet.</li> : null}
        </ul>
      )}
      <form
        className="mt-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) add.mutate();
        }}
      >
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={1000} placeholder="Add a note…" aria-label="New note" className="w-full rounded-lg border border-line bg-card p-2 text-sm outline-none focus:border-primary-ink" />
        <div className="flex items-center gap-3">
          <Checkbox label="Show to rider" checked={rider} onChange={(e) => setRider(e.target.checked)} />
          <Button size="sm" type="submit" className="ml-auto" loading={add.isPending} disabled={!body.trim()}>Add note</Button>
        </div>
        {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
      </form>
    </Card>
  );
}
