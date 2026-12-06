"use client";

import type { ConsoleAlert } from "@ration/api";
import { formatIndiaDay, formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { describeError } from "@/lib/api";
import { closeBoardKey, closeDay, closeDayKey, closeDayNotThereYet, closeSettingsKey } from "@/lib/close-day";
import { closeDayErrorText, closeLineList, closeLineText, closeStatusText, clockText, staffCanOpen, type CloseLine, type DayClose } from "@/lib/close-day-words";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field, Spinner, fmtDate, fmtTime } from "./ui";

// closeday build (0187; review point 146): "Close the day" for each store, on the store's morning page. Built on
// Needs you today (0178) and the cash at the store (0171): no second checklist. A record only: it changes no order,
// stock or money, and nothing here is AI. Console 2 the same.

const errorText = (e: unknown) => closeDayErrorText(String((e as { message?: string })?.message ?? e)) ?? describeError(e);

/** The open lines: what each is, its count or amount, and Open (staff only where the list is theirs). */
function CloseLines({ lines, links }: { lines: CloseLine[]; links: "all" | "staff" | "none" }) {
  return (
    <ul className="divide-y divide-line-soft rounded-lg border border-line">
      {lines.map((l) => {
        const href = links === "all" || (links === "staff" && staffCanOpen(l.href)) ? l.href : null;
        return (
          <li key={l.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              {closeLineText(l)}
              {l.amount ? <span className="text-muted"> · {formatInr(l.amount)}</span> : null}
            </span>
            {href ? <Link href={href} className="font-bold text-primary-ink hover:underline">Open {closeLineList(l.key)} ›</Link> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** "Closed with 2 open at 10:41 pm by Ravi: note". */
function ClosedLine({ c, withDay }: { c: DayClose; withDay?: boolean }) {
  return (
    <span>
      <b className={c.open_count ? "text-gold-ink" : "text-mint-ink"}>{closeStatusText(c)}</b>
      {withDay ? ` on ${formatIndiaDay(c.day, { weekday: "short", day: "numeric", month: "short" })}` : ""}, at {fmtTime(c.closed_at)} by {c.closed_by_name}
      {c.closed_as === "admin" ? " (admin)" : ""}
      {c.note ? <span className="text-muted">: &ldquo;{c.note}&rdquo;</span> : null}
    </span>
  );
}

/**
 * The store's morning page: whether its day is closed; the button shows the open lines, and the person may close
 * anyway with a short note. Who closed it, when and what was open are saved under that person (the log below).
 */
export function CloseDayCard({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: closeDayKey(storeId), queryFn: () => closeDay.status(storeId), refetchInterval: 60_000, retry: (n, e) => !closeDayNotThereYet(e) && n < 2 });
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [showLog, setShowLog] = useState(false);
  const close = useMutation({
    mutationFn: () => closeDay.close(storeId, note),
    onSuccess: () => {
      setOpen(false);
      setNote("");
      void qc.invalidateQueries({ queryKey: closeDayKey(storeId) });
      void qc.invalidateQueries({ queryKey: ["close-day-board"] });
      void qc.invalidateQueries({ queryKey: ["console-alerts"] });
    },
  });
  if (q.error && closeDayNotThereYet(q.error)) return null;
  if (q.isLoading) return <Card title="Close the day"><Spinner /></Card>;
  if (q.error || !q.data) return <Card title="Close the day"><p className="text-sm text-danger-ink">{describeError(q.error)}</p></Card>;
  const s = q.data;
  const day = formatIndiaDay(s.day, { weekday: "long", day: "numeric", month: "short" });
  const lines = s.lines;
  return (
    <Card
      id="close-the-day"
      title="Close the day"
      sub={<>{s.store}, {day}. Not closed by {clockText(s.alert_at)} tells the admins quietly. A record only: it changes no order, stock or money.</>}
    >
      <div className="space-y-3 text-sm">
        {s.yesterday || s.day > s.started_on ? (
          <p className="text-muted">Yesterday: {s.yesterday ? <ClosedLine c={s.yesterday} /> : <b className="text-danger-ink">Not closed</b>}</p>
        ) : null}
        {s.closed ? (
          <p className="rounded-lg bg-mint p-2">Today: <ClosedLine c={s.closed} /></p>
        ) : !open ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => { close.reset(); setOpen(true); }}>Close the day</Button>
            <span className="text-muted">{lines.length ? `${lines.length} line${lines.length === 1 ? "" : "s"} still open` : "Nothing is open"}</span>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); close.mutate(); }}>
            {lines.length ? (
              <>
                <p className="font-semibold">Still open at this store:</p>
                <CloseLines lines={lines} links={admin ? "all" : "staff"} />
                <Field label="Note (needed to close anyway)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. One order still with the rider; cash goes to the admin tomorrow" autoFocus />
              </>
            ) : (
              <p className="text-mint-ink">Nothing is open at this store.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={close.isPending}>{lines.length ? "Close anyway" : "Close the day"}</Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Not now</Button>
            </div>
            {close.error ? <p className="text-danger-ink">{errorText(close.error)}</p> : null}
            <p className="text-xs text-muted">Your name, the time and these lines are saved with the day.</p>
          </form>
        )}
        {s.closed?.open_lines.length ? (
          <details>
            <summary className="cursor-pointer text-xs font-bold text-primary-ink">What was open when it was closed</summary>
            <div className="mt-2"><CloseLines lines={s.closed.open_lines} links="none" /></div>
          </details>
        ) : null}
        {s.log.length ? (
          <div>
            <button type="button" className="cursor-pointer text-xs font-bold text-primary-ink hover:underline" onClick={() => setShowLog((v) => !v)} aria-expanded={showLog}>
              {showLog ? "Hide" : "Show"} the days closed, last two weeks ({s.log.length})
            </button>
            {showLog ? (
              <ul className="mt-2 divide-y divide-line-soft rounded-lg border border-line">
                {s.log.map((c) => (
                  <li key={c.id} className="px-3 py-1.5 text-xs">
                    <ClosedLine c={c} withDay />
                    {c.open_lines.length ? <span className="block text-muted">{c.open_lines.map((l) => closeLineText(l)).join(" · ")}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** The all-stores morning page: each store's day, yesterday by default: "Closed with N open" or "Not closed". */
export function CloseDayBoardCard({ onOpenStore }: { onOpenStore: (storeId: string) => void }) {
  const q = useQuery({ queryKey: closeBoardKey(null), queryFn: () => closeDay.board(null), refetchInterval: 5 * 60_000, retry: (n, e) => !closeDayNotThereYet(e) && n < 2 });
  if (q.error && closeDayNotThereYet(q.error)) return null;
  if (q.isLoading) return <Card title="Close the day, yesterday"><Spinner /></Card>;
  if (q.error || !q.data) return <Card title="Close the day, yesterday"><p className="text-sm text-danger-ink">{describeError(q.error)}</p></Card>;
  const b = q.data;
  const notClosed = b.stores.filter((s) => !s.close).length;
  return (
    <Card
      title="Close the day, yesterday"
      sub={b.before_start ? "Close the day started after yesterday: tonight is the first day it counts." : `${notClosed ? `${notClosed} not closed` : "Every store closed"}. Each store closes its day on its own page (the button there).`}
    >
      {b.stores.length ? (
        <ul className="divide-y divide-line-soft rounded-lg border border-line text-sm">
          {b.stores.map((s) => (
            <li key={s.store_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="min-w-0 flex-1">
                <b>{s.name}</b> <span className="text-xs text-muted">{s.code}</span>
                <span className="block text-xs">
                  {s.close ? <ClosedLine c={s.close} /> : <b className={b.before_start ? "text-muted" : "text-danger-ink"}>Not closed</b>}
                </span>
                {s.close?.open_lines.length ? <span className="block text-xs text-muted">{s.close.open_lines.map((l) => closeLineText(l)).join(" · ")}</span> : null}
              </span>
              <Button size="sm" variant="ghost" onClick={() => onOpenStore(s.store_id)}>Open ›</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No dark stores or godowns yet.</p>}
    </Card>
  );
}

/** Dashboard > Alerts (admins): stores not closed by the time in Settings. Quiet: they never ring. */
export function CloseDayAlerts({ alerts, onSeen, busy }: { alerts: ConsoleAlert[]; onSeen: (id: string) => void; busy: boolean }) {
  const mine = (alerts as (Omit<ConsoleAlert, "kind"> & { kind: string })[]).filter((a) => a.kind === "close_day");
  if (!mine.length) return null;
  return (
    <div>
      <p className="mb-1 text-xs text-muted">
        Stores not closed for the day by the time in Settings. Each closes once the store closes its day.{" "}
        <Link href="/settings#close-the-day" className="font-semibold text-primary-ink">Time in Settings</Link>
      </p>
      <ul className="divide-y divide-line-soft rounded-lg border border-line bg-cream">
        {mine.map((a) => {
          const d = a.details as { store?: string; day?: string; alert_at?: string };
          return (
            <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
              <span className="min-w-0 flex-1">
                <b>{d.store ?? a.store_name ?? "A store"}</b> not closed for {d.day ? formatIndiaDay(d.day, { weekday: "short", day: "numeric", month: "short" }) : "the day"}
                {d.alert_at ? ` by ${clockText(d.alert_at)}` : ""}.{" "}
                {a.store_id ? <Link href={`/morning?store=${a.store_id}#close-the-day`} className="font-semibold text-primary-ink">Its morning page</Link> : null}
                <span className="text-muted"> · since {fmtDate(a.opened_at)}</span>
              </span>
              {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={busy} onClick={() => onSeen(a.id)}>Seen</Button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Settings > Close the day: the time a store not closed for the day raises the quiet alert. */
export function CloseDaySettingsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: closeSettingsKey, queryFn: closeDay.settings, retry: (n, e) => !closeDayNotThereYet(e) && n < 2 });
  const [at, setAt] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => closeDay.setAlertAt(at ?? ""),
    onSuccess: () => { setAt(null); void qc.invalidateQueries({ queryKey: closeSettingsKey }); },
  });
  if (q.error && closeDayNotThereYet(q.error)) return null;
  if (!q.data) return <Card title="Close the day">{q.error ? <p className="text-sm text-danger-ink">{describeError(q.error)}</p> : <Spinner />}</Card>;
  return (
    <Card title="Close the day">
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">
          Each store closes its day on its morning page (its staff, or an admin). A store not closed by this time (India time) raises a quiet alert on Dashboard &gt; Alerts, with no ring;
          the next morning&apos;s page shows each store closed or not.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Alert when a store is not closed by" type="time" value={at ?? q.data.alert_at} onChange={(e) => setAt(e.target.value)} min="12:00" max="23:59" className="w-36" />
          <Button disabled={at === null || at === q.data.alert_at} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </div>
        {save.error ? <p className="text-xs text-danger-ink">{errorText(save.error)}</p> : null}
      </div>
      <SettingChanges setting="close_day" />
    </Card>
  );
}
