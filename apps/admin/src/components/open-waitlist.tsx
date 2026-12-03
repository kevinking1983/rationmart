"use client";

import {
  createOpenWaitlistApi,
  describeOpenWaitlistAdminError,
  openWaitlistCsv,
  waitlistPhone,
  type OpenWaitlistView,
} from "@ration/api";
import { indiaDay } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, StatGrid, Tag } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { downloadCsv } from "@/lib/csv";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { Button, Card, Field, Spinner, Stat, Table, fmtDate } from "./ui";

// waitlist build (0139): the waitlist without a login. Built once here (Console 1), so Console 2 has it
// too. Fixed rules the team controls, not AI: an admin queues each area's "We're now open" by hand.

const api = createOpenWaitlistApi(supabase);
const viewKey = ["open-waitlist"] as const;

/** Settings > Waitlist without a login: the two daily limits. */
export function WaitlistLimitsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: viewKey, queryFn: api.view, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Waitlist without a login">
      <div className="space-y-3">
        <p className="text-xs text-muted">
          While Opening soon is on, people join the list on the website and in the app with their name, an Indian mobile number and their area: no
          login and no SMS. Each number once per area. These limits stop one person putting many numbers on the list. One phone or computer: the
          app&rsquo;s own id on that phone, or the browser&rsquo;s own id on the website (which also asks &ldquo;are you human?&rdquo;). One
          internet address: many people share one on mobile networks, so keep this one higher. A day is the India day. The list is on{" "}
          <Link href="/sections#open-waitlist" className="font-bold text-primary-ink">Sections</Link>.
        </p>
        {q.isLoading ? <Spinner /> : q.data ? <LimitsForm key={`${q.data.per_device_day}:${q.data.per_network_day}`} v={q.data} /> : <p className="text-sm text-danger-ink">{describeOpenWaitlistAdminError(q.error)}</p>}
        <SettingChanges setting="waitlist_open" className="" />
      </div>
    </Card>
  );
}

function LimitsForm({ v }: { v: OpenWaitlistView }) {
  const qc = useQueryClient();
  const [device, setDevice] = useState(String(v.per_device_day));
  const [network, setNetwork] = useState(String(v.per_network_day));
  const d = Number(device);
  const n = Number(network);
  const deviceOk = Number.isInteger(d) && d >= 1 && d <= 50;
  const networkOk = Number.isInteger(n) && n >= 1 && n <= 1000;
  const save = useMutation({ mutationFn: () => api.setLimits(d, n), onSuccess: () => void qc.invalidateQueries({ queryKey: viewKey }) });
  const changed = d !== v.per_device_day || n !== v.per_network_day;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Numbers a day from one phone or computer" type="number" min={1} max={50} value={device} onChange={(e) => setDevice(e.target.value)} error={deviceOk ? null : "1 to 50."} />
        <Field label="Numbers a day from one internet address" type="number" min={1} max={1000} value={network} onChange={(e) => setNetwork(e.target.value)} error={networkOk ? null : "1 to 1,000."} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed || !deviceOk || !networkOk} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeOpenWaitlistAdminError(save.error)}</span> : null}
        <span className="text-xs text-muted">Today: {v.today.joined} joined, {v.today.already} already on the list, {v.today.limited} turned away by these limits.</span>
      </div>
    </div>
  );
}

/**
 * Sections > Waitlist without a login: each area with its counts, the download, "Queue We're now
 * open" for an area that has opened, and removing a number when its person asks.
 */
export function OpenWaitlistCard({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const q = useQuery({ queryKey: viewKey, queryFn: api.view, enabled: canEdit });
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [phone, setPhone] = useState("");
  const done = (text: string) => { setMessage({ text, ok: true }); void qc.invalidateQueries({ queryKey: viewKey }); };
  const failed = (e: unknown) => setMessage({ text: describeOpenWaitlistAdminError(e), ok: false });
  const queue = useMutation({
    mutationFn: (area: string) => api.queue(area),
    onSuccess: (n, area) => done(n ? `"We're now open" queued for ${n} ${n === 1 ? "number" : "numbers"} in ${area}. They are sent once SMS works.` : `Nobody in ${area} was waiting.`),
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (p: string) => api.remove(p),
    onSuccess: (n) => { setPhone(""); done(n ? `Removed: the number was on the list for ${n} ${n === 1 ? "area" : "areas"}.` : "That number was not on the list."); },
    onError: failed,
  });
  if (!canEdit) return null;
  const v = q.data;
  const totals = v ? v.areas.reduce((t, a) => ({ total: t.total + a.total, waiting: t.waiting + a.waiting, queued: t.queued + a.queued, sent: t.sent + a.sent }), { total: 0, waiting: 0, queued: 0, sent: 0 }) : null;
  const ten = waitlistPhone(phone);
  return (
    <Card id="open-waitlist" title="Waitlist without a login"
      actions={v ? <Button size="sm" variant="secondary" disabled={!v.signups.length} onClick={() => downloadCsv(`ration-open-waitlist-${indiaDay()}.csv`, openWaitlistCsv(v.signups))}>Download CSV</Button> : null}>
      <div className="space-y-4">
        <p className="text-xs text-muted">
          People who joined &ldquo;Join the list&rdquo; with their name, number and area, without logging in (with their tick for one message).
          When an area opens, queue its &ldquo;We&rsquo;re now open&rdquo;: each number gets it once, sent as soon as SMS works (after DLT). A
          number is deleted when its person asks (below), once its message is sent, and in any case after {v?.months ?? 12} months. The daily limits
          are in <Link href="/settings#waitlist-without-a-login" className="font-bold text-primary-ink">Settings</Link>.
        </p>
        {!v || !totals ? (q.error ? <p className="text-sm text-danger-ink">{describeOpenWaitlistAdminError(q.error)}</p> : <Spinner />) : (
          <>
            <StatGrid cols={4}>
              <Stat label="On the list" value={totals.total} sub={`${v.areas.filter((a) => a.total).length} areas`} />
              <Stat label="Waiting" value={totals.waiting} sub="Area not opened yet" tone={totals.waiting ? "cream" : "card"} />
              <Stat label="We're now open: queued" value={totals.queued} sub="Sent once SMS works" tone={totals.queued ? "mint" : "card"} />
              <Stat label="Sent" value={totals.sent} sub={`Today: ${v.today.joined} joined, ${v.today.limited} turned away`} />
            </StatGrid>
            {v.areas.length ? (
              <Table head={["Area", "On the list", "Waiting", "Queued", "Sent", "Last joined", ""]}>
                {v.areas.map((a) => (
                  <tr key={a.area} className="border-b border-line-soft last:border-0">
                    <td className="px-2 py-2 font-semibold">{a.area} {a.planned ? <Tag tone="mint" title="One of Opening soon's planned areas">Planned</Tag> : null}</td>
                    <td className="px-2 py-2">{a.total}</td>
                    <td className="px-2 py-2">{a.waiting}</td>
                    <td className="px-2 py-2">{a.queued}</td>
                    <td className="px-2 py-2">{a.sent}</td>
                    <td className="px-2 py-2 text-muted">{a.last_at ? fmtDate(a.last_at) : "—"}</td>
                    <td className="px-2 py-2 text-right">
                      <Button size="sm" variant="secondary" disabled={!a.waiting} loading={queue.isPending && queue.variables === a.area}
                        onClick={async () => {
                          if (await ask.confirm({ title: `Has ${a.area} opened? Queue "We're now open" for its ${a.waiting} waiting ${a.waiting === 1 ? "number" : "numbers"}?`, body: "Each number gets it once, sent as soon as SMS works. This cannot be undone.", confirmLabel: "Queue the messages" })) queue.mutate(a.area);
                        }}>
                        Queue &ldquo;We&rsquo;re now open&rdquo;
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="Nobody on the list yet" hint="Numbers appear here per area as people join on the website or in the app." />}
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-64">
                <Field label="Remove a number (the person asked)" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" inputMode="tel" maxLength={16} />
              </div>
              <Button variant="secondary" disabled={!ten} loading={remove.isPending}
                onClick={async () => { if (ten && await ask.confirm({ title: `Remove +91 ${ten} from every area of the list?`, body: "Its sign-ups are deleted now; the log keeps only its last 4 digits.", confirmLabel: "Remove", danger: true })) remove.mutate(ten); }}>
                Remove
              </Button>
            </div>
            {message ? <p className={`text-sm ${message.ok ? "text-mint-ink" : "text-danger-ink"}`} role="status">{message.text}</p> : null}
            {v.log.length ? (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted hover:text-ink">What admins did ({v.log.length})</summary>
                <ul className="mt-1 space-y-1">
                  {v.log.map((l, i) => (
                    <li key={i}><span className="text-muted">{fmtDate(l.at)}</span> · {l.admin_name ?? "An admin"} · {l.action === "queued" ? `queued "We're now open" for ${l.count} in ${l.area ?? "an area"}` : `removed a number ending ${l.phone_end ?? "····"} (${l.count} ${l.count === 1 ? "area" : "areas"})`}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}
