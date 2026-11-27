"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { describeError } from "@/lib/api";
import { bannedGoods, parseWords, type BannedGoods, type BannedHidden, type BannedListKind, type BannedLogRow, type BannedMark } from "@/lib/banned-goods";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges, settingChangesKey } from "./setting-changes";
import { Button, Card, Field, Spinner, Table, fmtDate } from "./ui";

// Settings > Banned goods (0110, the "banned" build): a fixed rule the team controls, not AI. The
// word lists, the products the rule keeps hidden (each waiting for an admin), the allowed and OTC
// marks with their reasons, and what happened. Built once here, so Console 2 has it too.

export const bannedGoodsKey = ["banned-goods"] as const;

const LISTS: { kind: BannedListKind; title: string; hint: string }[] = [
  {
    kind: "banned",
    title: "Banned words",
    hint: "A product whose name has one of these words is never added, renamed to it or put on sale, anywhere (the CSV import, the product form, a shop's own items, a store's new product, the catalogue import).",
  },
  {
    kind: "medicine",
    title: "Medicine words",
    hint: "A product whose name has one of these is a medicine: it can be saved hidden, and goes on sale only once an admin marks it sold without prescription (OTC) below.",
  },
  {
    kind: "allowed",
    title: "Allowed names",
    hint: "A banned or medicine word inside one of these names does not count: \"ginger beer\" lets Svami Ginger Beer through, while a plain beer is still refused.",
  },
];

const ACTION: Record<BannedLogRow["action"], string> = {
  hidden: "Hidden",
  back_on_sale: "No longer held back",
  allowed: "Marked allowed",
  otc: "Marked OTC",
  unmarked_allowed: "Allowed mark taken off",
  unmarked_otc: "OTC mark taken off",
};

const why = (h: { kind: "banned" | "medicine" | null; word: string | null }) =>
  h.kind === "banned" ? `banned word "${h.word}"` : h.kind === "medicine" ? (h.word ? `medicine ("${h.word}"), no OTC mark` : "medicine") : "";

/** Settings > Banned goods. */
export function BannedGoodsSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: bannedGoodsKey, queryFn: bannedGoods.get, enabled: admin });
  if (!admin) return null;
  return (
    <div id="banned-goods">
      <Card title="Banned goods">
        <p className="mb-3 text-xs text-muted">
          RationMart&apos;s payment partner refuses shops selling alcohol, cigarettes and tobacco and related products, and prescription medicines,
          so these can never be listed. Words match whole words in product names only (and their plural): &ldquo;rum&rdquo; never matches Rumali Roti,
          &ldquo;gin&rdquo; never Ginger. A change to a list checks every product at once: a product that now matches is hidden (taken off sale and off the
          active default lists into &ldquo;Batch N &middot; banned goods&rdquo; on the backup lists) and listed below; one that no longer matches goes back as it was.
          A fixed rule the team controls, not AI.
        </p>
        {q.isLoading ? <Spinner /> : q.data ? <BannedGoodsBody v={q.data} /> : <p className="text-sm text-danger-ink">{describeError(q.error)}</p>}
        <SettingChanges setting="banned_goods" />
      </Card>
    </div>
  );
}

function BannedGoodsBody({ v }: { v: BannedGoods }) {
  const qc = useQueryClient();
  const [note, setNote] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: bannedGoods.checkAll,
    onSuccess: (r) => {
      setNote(`Every product checked: ${r.hidden} hidden, ${r.back} no longer held back.`);
      void qc.invalidateQueries({ queryKey: bannedGoodsKey });
    },
  });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-3">
        {LISTS.map((l) => <WordList key={`${l.kind}-${v[l.kind].join(",")}`} kind={l.kind} title={l.title} hint={l.hint} words={v[l.kind]} onChecked={setNote} />)}
      </div>
      {note ? <p className="text-sm text-mint-ink">{note}</p> : null}
      <HiddenList rows={v.hidden} />
      <MarkList rows={v.marks} />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" loading={check.isPending} onClick={() => check.mutate()}>Check every product now</Button>
        {check.error ? <span className="text-sm text-danger-ink">{describeError(check.error)}</span> : null}
        <span className="text-xs text-muted">Runs by itself after every list change; this button is for peace of mind.</span>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted hover:text-ink">What happened ({v.log.length ? `last ${v.log.length}` : "nothing yet"})</summary>
        <ul className="mt-1 space-y-1">
          {v.log.map((l) => (
            <li key={l.id}>
              <span className="text-muted">{fmtDate(l.at)} · {l.admin_name ?? "System"}</span> {ACTION[l.action]}: {l.product_name}
              {l.action === "hidden" || l.action === "back_on_sale" ? ` (${why(l)})` : l.word ? ` (${l.word})` : ""}
              {l.reason ? ` · "${l.reason}"` : ""}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function WordList({ kind, title, hint, words, onChecked }: { kind: BannedListKind; title: string; hint: string; words: string[]; onChecked: (note: string) => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(words.join(", "));
  const next = parseWords(text);
  const changed = next.slice().sort().join(",") !== words.slice().sort().join(",");
  const save = useMutation({
    mutationFn: () => bannedGoods.setWords(kind, next),
    onSuccess: (r) => {
      qc.setQueryData(bannedGoodsKey, r);
      void qc.invalidateQueries({ queryKey: settingChangesKey("banned_goods") });
      if (r.checked) onChecked(`${title} saved. Every product checked: ${r.checked.hidden} hidden, ${r.checked.back} no longer held back.`);
    },
  });
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">{title} ({words.length})</p>
      <p className="text-xs text-muted">{hint}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} aria-label={title} className="w-full rounded-lg border border-line bg-card p-2 text-sm" placeholder="Words separated by commas" />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" loading={save.isPending} disabled={!changed} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-xs text-danger-ink">{describeError(save.error)}</span> : null}
      </div>
    </div>
  );
}

/** A reason, then the mark (allowed or OTC) or taking a mark off. */
function ReasonAction({ label, confirm, needReason, run }: { label: string; confirm: string; needReason: boolean; run: (reason: string) => Promise<unknown> }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const go = useMutation({
    mutationFn: () => run(reason.trim()),
    onSuccess: () => {
      setOpen(false);
      setReason("");
      void qc.invalidateQueries({ queryKey: bannedGoodsKey });
    },
  });
  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{label}</Button>;
  return (
    <span className="flex flex-wrap items-end justify-end gap-2">
      <Field aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={needReason ? "The reason (required)" : "The reason (optional)"} maxLength={300} className="w-56" />
      <Button size="sm" loading={go.isPending} disabled={needReason && !reason.trim()} onClick={() => go.mutate()}>{confirm}</Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      {go.error ? <span className="block w-full text-right text-xs text-danger-ink">{describeError(go.error)}</span> : null}
    </span>
  );
}

function HiddenList({ rows }: { rows: BannedHidden[] }) {
  return (
    <div>
      <p className="text-sm font-semibold">Hidden, waiting for a decision ({rows.length})</p>
      <p className="mb-2 text-xs text-muted">
        Off sale and off the active default lists. If one is not a banned good (a wine colour, a non-alcoholic drink), mark it allowed with the reason;
        a medicine sold without prescription, mark it OTC. It then goes back on sale and back on the active lists it left. Otherwise leave it hidden.
      </p>
      {rows.length ? (
        <Table head={["Product", "Why", "Since", ""]}>
          {rows.map((h) => (
            <tr key={h.product_id}>
              <td className="px-3 py-2"><span className="font-medium">{h.name}</span><span className="block text-xs text-muted">{h.unit_label}{h.item_code ? ` · ${h.item_code}` : ""}{h.shop ? ` · ${h.shop}'s own item` : ""}</span></td>
              <td className="px-3 py-2 text-sm">{why(h)}</td>
              <td className="px-3 py-2 text-xs text-muted">{fmtDate(h.hidden_at)}</td>
              <td className="px-3 py-2 text-right">
                {h.kind === "banned"
                  ? <ReasonAction label="Allow…" confirm="Mark allowed" needReason run={(r) => bannedGoods.mark(h.product_id, "allowed", r)} />
                  : <ReasonAction label="Sold without prescription (OTC)…" confirm="Mark OTC" needReason run={(r) => bannedGoods.mark(h.product_id, "otc", r)} />}
              </td>
            </tr>
          ))}
        </Table>
      ) : <p className="text-sm text-muted">Nothing hidden.</p>}
    </div>
  );
}

function MarkList({ rows }: { rows: BannedMark[] }) {
  return (
    <div>
      <p className="text-sm font-semibold">Marked by an admin ({rows.length})</p>
      <p className="mb-2 text-xs text-muted">An allowed mark covers the banned words the name had when marked: a rename to another banned word is refused again. Taking a mark off checks the product at once.</p>
      {rows.length ? (
        <Table head={["Product", "Mark", "Reason", "By", ""]}>
          {rows.map((m) => (
            <tr key={`${m.product_id}-${m.kind}`}>
              <td className="px-3 py-2"><span className="font-medium">{m.name}</span><span className="block text-xs text-muted">{m.unit_label}{m.shop ? ` · ${m.shop}'s own item` : ""}</span></td>
              <td className="px-3 py-2 text-sm">{m.kind === "allowed" ? `Allowed (${m.words.join(", ")})` : "Sold without prescription (OTC)"}</td>
              <td className="px-3 py-2 text-sm">{m.reason}</td>
              <td className="px-3 py-2 text-xs text-muted">{m.marked_by ?? "An admin"}, {fmtDate(m.marked_at)}</td>
              <td className="px-3 py-2 text-right"><ReasonAction label="Take the mark off…" confirm="Take it off" needReason={false} run={(r) => bannedGoods.unmark(m.product_id, m.kind, r || null)} /></td>
            </tr>
          ))}
        </Table>
      ) : <p className="text-sm text-muted">No marks yet.</p>}
    </div>
  );
}
