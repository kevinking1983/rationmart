"use client";

import {
  BUSINESS_OPEN_MESSAGE,
  businessTypeLabel,
  createOpenWaitlistApi,
  describeOpenWaitlistAdminError,
  openWaitlistCsv,
  waitlistPhone,
  type OpenWaitlistSignup,
  type OpenWaitlistView,
} from "@ration/api";
import { indiaDay } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, StatGrid, Tag } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { recordedCsv } from "@/lib/export-log";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { Button, Card, Field, Spinner, Stat, Table, fmtDate } from "./ui";

// waitlist build (0139): Main > Area waitlist, the waitlist without a login. Built once here (Console 1),
// so Console 2 has it too. Fixed rules the team controls, not AI: an admin queues each area's "We're now
// open" by hand. The logged-in customers' "Tell me when you deliver here" stays on Sections.
// b2border build (0151): each area has a household list and a business list ("No business delivery here
// yet", Business tag, business name and type optional); each is queued on its own ("Business delivery is open").
// waitlist build (0175, review point 132): the household list is told by location, automatically, when a store
// opens (a fixed rule, not AI): every app sign-up inside the store's area gets "We're now open" once, as an app
// notification and an SMS; website sign-ups get nothing. No queue button for it any more; every send is logged
// below ("We're now open: sends"). The business list is still queued by hand.

const api = createOpenWaitlistApi(supabase);
const viewKey = ["open-waitlist"] as const;

const showPhone = (p: string) => `+${p.slice(0, 2)} ${p.slice(2)}`;
const fileName = (what: string) => `ration-area-waitlist-${what.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "area"}-${indiaDay()}.csv`;

export function AreaWaitlistPage() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: viewKey, queryFn: api.view, enabled: admin });
  if (!admin) return <NotForRole crumbs={["Main"]} title="Area waitlist" />;
  const v = q.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main"]} title="Area waitlist"
        sub={<>People who joined &ldquo;Join the list&rdquo; on the website or in the app with their name, number and area, without logging in, and ticked
          the box. In the app they also choose their spot on the map. When a store opens, everyone who joined in the app with a spot inside its area
          gets &ldquo;We&rsquo;re now open&rdquo; once, automatically: an app notification and an SMS (the SMS only once its DLT template ID is in Settings;
          without it the SMS is skipped and logged). Website sign-ups are never messaged: they show where people want us. The business list is queued
          by hand. A number is deleted when its person asks, once its message is sent, and in any case after {v?.months ?? 12} months.
          Logged-in customers&rsquo; &ldquo;Tell me when you deliver here&rdquo; is on <Link href="/sections" className="font-bold text-primary-ink">Sections</Link>.</>} />
      {!v ? (q.error ? <p className="text-sm text-danger-ink">{describeOpenWaitlistAdminError(q.error)}</p> : <Spinner />) : <WaitlistBody v={v} />}
    </div>
  );
}

function WaitlistBody({ v }: { v: OpenWaitlistView }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [find, setFind] = useState("");
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [phone, setPhone] = useState("");
  const done = (text: string) => { setMessage({ text, ok: true }); void qc.invalidateQueries({ queryKey: viewKey }); };
  const failed = (e: unknown) => setMessage({ text: describeOpenWaitlistAdminError(e), ok: false });
  // console build (R26): the file is made only once its export is recorded.
  const exportCsv = (name: string, rows: (string | number | null | undefined)[][], filters?: object) =>
    recordedCsv("area_waitlist", name, rows, filters).then(() => setMessage(null), failed);
  const queue = useMutation({
    mutationFn: (a: { area: string; business: boolean }) => api.queue(a.area, a.business),
    onSuccess: (n, a) => done(n ? `"Business delivery is open" queued for ${n} ${n === 1 ? "number" : "numbers"} in ${a.area}. They are sent once SMS works.` : `Nobody in ${a.area}'s business list was waiting.`),
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (p: string) => api.remove(p),
    onSuccess: (n) => { setPhone(""); done(n ? `Removed: the number was on the list for ${n} ${n === 1 ? "area" : "areas"}.` : "That number was not on the list."); },
    onError: failed,
  });
  const del = useMutation({
    mutationFn: (w: OpenWaitlistSignup) => api.deleteOne(w.id),
    onSuccess: (_n, w) => done(`Deleted ${w.name} (${w.area}).`),
    onError: failed,
  });

  const byArea = useMemo(() => {
    const m = new Map<string, OpenWaitlistSignup[]>();
    for (const w of v.signups) {
      const k = w.area.trim().toLowerCase().replace(/\s+/g, " ");
      m.set(k, [...(m.get(k) ?? []), w]);
    }
    return m;
  }, [v.signups]);
  // The area's household or business list (b2border, 0151).
  const rowsOf = (area: string, business?: boolean) => (byArea.get(area.trim().toLowerCase().replace(/\s+/g, " ")) ?? []).filter((w) => business === undefined || !!w.business === business);
  const needle = find.trim().toLowerCase();
  const areas = v.areas.filter((a) => !needle || a.area.toLowerCase().includes(needle) || rowsOf(a.area).some((w) => (w.pincode ?? "").includes(needle)));
  const totals = v.areas.reduce((t, a) => ({ total: t.total + a.total, waiting: t.waiting + a.waiting, queued: t.queued + a.queued, sent: t.sent + a.sent }), { total: 0, waiting: 0, queued: 0, sent: 0 });
  const today = indiaDay();
  const joinedToday = v.signups.filter((w) => indiaDay(new Date(w.created_at)) === today);
  const ten = waitlistPhone(phone);

  return (
    <>
      <StatGrid cols={4}>
        <Stat label="On the list" value={totals.total} sub={`${v.areas.filter((a) => a.total).length} areas · ${totals.sent} told`} />
        <Stat label="Waiting" value={totals.waiting} sub="Their area has not opened yet" tone={totals.waiting ? "cream" : "card"} />
        <Stat label="We're now open: going out" value={totals.queued} sub="Told by a store's opening; sending now" tone={totals.queued ? "mint" : "card"} />
        <Stat label="Joined today" value={v.today.joined} sub={`${v.today.already} already on the list · ${v.today.limited} turned away by the limits`} />
      </StatGrid>
      {/* waitlist build (0175): without its DLT template ID the SMS part is skipped when a store opens. */}
      {v.sms_ready === false ? (
        <p className="text-sm text-muted" role="note">
          The &ldquo;We&rsquo;re now open&rdquo; SMS has no DLT template ID or sender ID yet (<Link href="/settings#sms-messages" className="font-bold text-primary-ink">Settings &gt; SMS messages</Link>):
          when a store opens now, the app notification goes and the SMS is skipped (logged below).
        </p>
      ) : null}
      {message ? <p className={`text-sm ${message.ok ? "text-mint-ink" : "text-danger-ink"}`} role="status">{message.text}</p> : null}

      <Card title="By area" actions={<Button size="sm" variant="secondary" disabled={!v.signups.length} onClick={() => void exportCsv(fileName("all"), openWaitlistCsv(v.signups))}>Download all (CSV)</Button>}>
        <div className="space-y-3">
          <div className="w-72"><Field label="Find an area or pincode" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Kondapur or 500084" /></div>
          {areas.length ? (
            <Table head={["Area", "On the list", "Waiting", "Queued", "Sent", "Last joined", ""]}>
              {areas.map((a) => (
                <tr key={`${a.area}:${a.business ? "b" : "h"}`} className="border-b border-line-soft last:border-0">
                  <td className="px-2 py-2 font-semibold">{a.area} {a.planned ? <Tag tone="mint" title="One of Opening soon's planned areas">Planned</Tag> : null} {a.business ? <Tag tone="primary" title="No business delivery here yet: wholesale shops for businesses">Business</Tag> : null}
                    {!a.business && (a.website || a.no_spot) ? <span className="block text-xs font-normal text-muted">{[a.website ? `${a.website} from the website (never messaged)` : "", a.no_spot ? `${a.no_spot} without a spot` : ""].filter(Boolean).join(" · ")}</span> : null}</td>
                  <td className="px-2 py-2">{a.total}</td>
                  <td className="px-2 py-2">{a.waiting}</td>
                  <td className="px-2 py-2">{a.queued}</td>
                  <td className="px-2 py-2">{a.sent}</td>
                  <td className="px-2 py-2 text-muted">{a.last_at ? fmtDate(a.last_at) : "—"}</td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="ghost" disabled={!a.total} onClick={() => void exportCsv(fileName(a.business ? `${a.area} business` : a.area), openWaitlistCsv(rowsOf(a.area, !!a.business)), { area: a.area })}>Download</Button>
                      {a.business ? (
                        <Button size="sm" variant="secondary" disabled={!a.waiting} loading={queue.isPending && queue.variables?.area === a.area && queue.variables.business}
                          onClick={async () => {
                            if (await ask.confirm({ title: `Does a wholesale shop deliver to ${a.area} now? Queue "Business delivery is open" for its ${a.waiting} waiting ${a.waiting === 1 ? "business" : "businesses"}?`, body: `"${BUSINESS_OPEN_MESSAGE(a.area)}" Each number gets it once, sent as soon as SMS works. This cannot be undone.`, confirmLabel: "Queue the messages" })) queue.mutate({ area: a.area, business: true });
                          }}>
                          Queue &ldquo;Business delivery is open&rdquo;
                        </Button>
                      ) : (
                        <span className="text-xs text-muted" title="Every app sign-up with a spot inside a store's area is told once, automatically, when the store opens">Told when a store opens near each spot</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : <EmptyState compact title={needle ? "No area matches" : "Nobody on the list yet"} hint={needle ? "Try part of the name, or a 6-digit pincode." : "Areas appear here as people join on the website or in the app; Opening soon's planned areas show at 0."} />}
        </div>
      </Card>

      <Card title="Joined today">
        {joinedToday.length ? (
          <Table head={["Name", "Phone", "Area", "Business", "From", "Spot", "At", ""]}>
            {joinedToday.map((w) => (
              <tr key={w.id} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-2 font-semibold">{w.name}</td>
                <td className="px-2 py-2">{showPhone(w.phone)}</td>
                <td className="px-2 py-2">{w.area}</td>
                {/* b2border (0151): the Business tag, with the business's name and type when given. */}
                <td className="px-2 py-2">{w.business ? <><Tag tone="primary">Business</Tag> <span className="text-xs text-muted">{[w.business_name, businessTypeLabel(w.business_type)].filter(Boolean).join(" · ")}</span></> : <span className="text-muted">—</span>}</td>
                <td className="px-2 py-2 text-muted">{w.source === "app" ? "App" : "Website"}</td>
                <td className="px-2 py-2 text-muted">{w.lat != null && w.lng != null ? "On the map" : "—"}</td>
                <td className="px-2 py-2 text-muted">{fmtDate(w.created_at)}</td>
                <td className="px-2 py-2 text-right">
                  <Button size="sm" variant="ghost" loading={del.isPending && del.variables?.id === w.id}
                    onClick={async () => { if (await ask.confirm({ title: `Delete ${w.name} (${showPhone(w.phone)}) from ${w.area}?`, body: "For a sign-up that is not real. It is deleted now; the log keeps only the number's last 4 digits.", confirmLabel: "Delete", danger: true })) del.mutate(w); }}>
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="Nobody joined today yet" />}
      </Card>

      <SendsCard v={v} />

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title="Daily limit">
          <LimitsForm key={`${v.per_device_day}:${v.per_network_day}`} v={v} />
        </Card>
        <Card title="Remove a number (the person asked)">
          <div className="space-y-3">
            <p className="text-xs text-muted">Deletes the number from every area now, with its record of tries. The log keeps only its last 4 digits.</p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-56"><Field label="Mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10 digits" inputMode="tel" maxLength={16} /></div>
              <Button variant="secondary" disabled={!ten} loading={remove.isPending}
                onClick={async () => { if (ten && await ask.confirm({ title: `Remove +91 ${ten} from every area of the list?`, body: "Its sign-ups are deleted now.", confirmLabel: "Remove", danger: true })) remove.mutate(ten); }}>
                Remove
              </Button>
            </div>
            {v.log.length ? (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted hover:text-ink">What admins did ({v.log.length})</summary>
                <ul className="mt-1 space-y-1">
                  {v.log.map((l, i) => (
                    <li key={i}><span className="text-muted">{fmtDate(l.at)}</span> · {l.action === "told" ? `${l.area ?? "A store"} opened${l.admin_name ? ` (switched by ${l.admin_name})` : ""}: "We're now open" for ${l.count} ${l.count === 1 ? "sign-up" : "sign-ups"} inside its area` : <>{l.admin_name ?? "An admin"} · {l.action === "queued" ? `queued ${l.area?.endsWith(" (Business)") ? `"Business delivery is open"` : `"We're now open"`} for ${l.count} in ${l.area ?? "an area"}` : l.action === "deleted" ? `deleted a sign-up in ${l.area ?? "an area"} (number ending ${l.phone_end ?? "····"})` : `removed a number ending ${l.phone_end ?? "····"} (${l.count} ${l.count === 1 ? "area" : "areas"})`}</>}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </Card>
      </div>
    </>
  );
}

/**
 * waitlist build (0175): every "We're now open" app notification and SMS (sent, not reached, failed or skipped),
 * newest first, with the store whose opening told them; numbers as their last 4 digits.
 */
function SendsCard({ v }: { v: OpenWaitlistView }) {
  const sends = v.sends ?? [];
  const told = v.signups.filter((w) => w.store_name);
  return (
    <Card title={`We're now open: sends (${sends.length})`}>
      <div className="space-y-2">
        <p className="text-xs text-muted">
          A fixed rule, not AI. Each sign-up is told once: the app notification is marked before it goes, and one SMS covers a number&rsquo;s sign-ups.
          {told.length ? ` ${told.length} ${told.length === 1 ? "sign-up has" : "sign-ups have"} been told and not yet deleted: ${told.filter((w) => w.push_state === "sent").length} by app notification, ${told.filter((w) => w.sms_skipped).length} with the SMS skipped.` : ""}
        </p>
        {sends.length ? (
          <Table head={["At", "Store", "List", "How", "What happened", "Number", "Sign-ups"]}>
            {sends.map((x, i) => (
              <tr key={i} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-2 text-muted">{fmtDate(x.at)}</td>
                <td className="px-2 py-2">{x.store_name ?? "—"}</td>
                <td className="px-2 py-2">{x.list === "business" ? <Tag tone="primary">Business</Tag> : "Household"}</td>
                <td className="px-2 py-2">{x.channel === "app" ? "App notification" : "SMS"}</td>
                <td className="px-2 py-2">{x.result === "sent" ? <Tag tone="mint">Sent</Tag> : <span className="text-xs">{x.result}</span>}</td>
                <td className="px-2 py-2 text-muted">{x.phone_end ? `ending ${x.phone_end}` : "—"}</td>
                <td className="px-2 py-2">{x.signups}</td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="Nothing sent yet" hint="When a store opens, each app sign-up inside its area shows here: its app notification and its SMS, sent or why not." />}
      </div>
    </Card>
  );
}

/** The daily limits (waitlist_settings): one phone or computer, and one internet address. */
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
      <p className="text-xs text-muted">
        Stops one person putting many numbers on the list. A phone or computer is the app&rsquo;s own id on that phone, or the browser&rsquo;s own id on
        the website (which also asks &ldquo;are you human?&rdquo;). Many people share one internet address on mobile networks, so keep that one higher.
        A day is the India day.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Numbers a phone or computer may add a day" type="number" min={1} max={50} value={device} onChange={(e) => setDevice(e.target.value)} error={deviceOk ? null : "1 to 50."} />
        <Field label="Numbers one internet address may add a day" type="number" min={1} max={1000} value={network} onChange={(e) => setNetwork(e.target.value)} error={networkOk ? null : "1 to 1,000."} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed || !deviceOk || !networkOk} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeOpenWaitlistAdminError(save.error)}</span> : null}
      </div>
      <SettingChanges setting="waitlist_open" className="" />
    </div>
  );
}
