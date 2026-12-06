"use client";

import {
  createSourcesApi,
  describeSourcesError,
  HEARD_NAME,
  shortDay,
  SOURCE_LINK_KINDS,
  SOURCE_NAME,
  cleanSourceLabel,
  sourceLinkUrl,
  sourceQrUrl,
  type CustomerSourcesReport,
  type SourceLink,
  type SourceLinkKind,
  type SourceLinks,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, Tag, Toolbar } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionStatsFilter, useStatsSource } from "@/extension";
import { describeError } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

// sources build (0190, next-level review point 151): Reports > Where customers came from. Admins only; plain
// figures, no AI. (1) The labelled links: an admin makes one for each poster, leaflet or message
// (<website>/from/<label>, with its QR code drawn by the website), and sees how many customers each brought.
// (2) Per source, new customers each India week, their first orders and whether they came back within 30 days;
// the source is saved once, at the account's first order (a link > a friend's invite > a coupon > the Play Store
// app > don't know). (3) Per coupon, the new customers it brought and how many came back. (4) The answers to the
// optional one-tap "How did you hear about us?". Console 2 shows the same page with its real-figures filter.
// B2B orders are kept apart: they never count as a customer's first order here.

export const sourcesApi = createSourcesApi(supabase);
const err = (e: unknown) => describeSourcesError(e) ?? describeError(e);
const pct = (n: number, of: number) => (of ? `${Math.round((n * 100) / of)}%` : "–");
const linksKey = ["source-links"] as const;

export function CustomerSourcesPage() {
  const admin = isAdmin(useAuth((s) => s.profile));
  if (!admin) return <NotForRole crumbs={["Reports"]} title="Where customers came from" />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Reports"]} title="Where customers came from"
        sub={<>Plain figures for admins (no AI). Each customer&apos;s source is saved once, at their first order: the poster, leaflet or message link they came by,
          else a friend&apos;s invite, else a coupon on that order, else the Play Store app, else &ldquo;don&apos;t know&rdquo;. Only the label is kept: no trackers, nothing
          sent to other companies. Business (B2B) orders are not counted.</>} />
      <LinksCard />
      <SourcesCard />
    </div>
  );
}

// ---- The labelled links ----------------------------------------------------------------------------

function LinksCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: linksKey, queryFn: sourcesApi.links });
  const [editing, setEditing] = useState<{ label: string; title: string; kind: SourceLinkKind; isNew: boolean } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = useDialog();
  const done = (v: SourceLinks) => { qc.setQueryData(linksKey, v); setError(null); };
  const save = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error("Nothing to save.");
      const label = cleanSourceLabel(editing.label);
      if (!label) throw new Error("A label is 2 to 40 small letters, digits or dashes, like poster-kukatpally.");
      if (!editing.title.trim()) throw new Error("Give the link a title (what it is for).");
      return sourcesApi.saveLink(label, editing.title.trim(), editing.kind);
    },
    onSuccess: (v) => { done(v); setEditing(null); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : err(e)),
  });
  const archive = useMutation({
    mutationFn: ({ label, archived }: { label: string; archived: boolean }) => sourcesApi.archiveLink(label, archived),
    onSuccess: done,
    onError: (e) => setError(err(e)),
  });
  const v = q.data;
  const list = (v?.links ?? []).filter((l) => showArchived || !l.archived_at);
  const archivedCount = (v?.links ?? []).filter((l) => l.archived_at).length;
  return (
    <Card id="links" title="Links for posters, leaflets and messages"
      sub="Print the QR code on a poster or leaflet, or send the link in a message. Whoever opens it and orders is counted under it (the first link they opened, kept until their first order)."
      actions={!editing ? <Button size="sm" onClick={() => setEditing({ label: "", title: "", kind: "poster", isNew: true })}>+ New link</Button> : null}>
      <div className="space-y-3">
        {editing ? (
          <form className="grid gap-3 rounded-box border border-line p-3 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field label="Label (in the link)" value={editing.label} disabled={!editing.isNew} placeholder="poster-kukatpally"
              onChange={(e) => setEditing({ ...editing, label: e.target.value.toLowerCase() })} />
            <Field label="Title" value={editing.title} placeholder="Posters near Kukatpally metro" onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            <Select label="Kind" value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as SourceLinkKind })}>
              {SOURCE_LINK_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            </Select>
            <div className="flex items-end gap-2">
              <Button type="submit" loading={save.isPending}>Save</Button>
              <Button type="button" variant="ghost" onClick={() => { setEditing(null); setError(null); }}>Cancel</Button>
            </div>
            <p className="text-xs text-muted md:col-span-4">
              The label is part of the printed link, so it never changes once saved: 2 to 40 small letters, digits or dashes.
              {editing.isNew && cleanSourceLabel(editing.label) && v?.website ? <> The link will be <span className="font-mono">{sourceLinkUrl(v.website, cleanSourceLabel(editing.label))}</span>.</> : null}
            </p>
          </form>
        ) : null}
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        {q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : !v ? <Spinner /> : (
          <>
            {!v.website ? (
              <p role="status" className="rounded-card border border-danger/30 bg-danger-tint px-3 py-2 text-sm text-danger-ink">
                The website&apos;s address is not set, so the links cannot be shown yet. Set it on <Link href="/company" className="font-semibold underline">Company</Link>.
              </p>
            ) : null}
            {list.length ? (
              <Table head={["Link", "Kind", "Customers", "Waiting", "QR code", ""]}>
                {list.map((l) => <LinkRow key={l.label} l={l} website={v.website}
                  onEdit={() => { setEditing({ label: l.label, title: l.title, kind: l.kind, isNew: false }); setError(null); }}
                  onArchive={async () => {
                    if (l.archived_at) archive.mutate({ label: l.label, archived: false });
                    else if (await ask.confirm({ title: `Archive ${l.label}?`, body: "The link stops counting new people (its customers stay counted). You can bring it back.", confirmLabel: "Archive" })) archive.mutate({ label: l.label, archived: true });
                  }} />)}
              </Table>
            ) : <EmptyState compact title="No links yet" hint="Make one for each poster, leaflet or message with + New link." />}
            {archivedCount ? (
              <Button size="sm" variant="ghost" onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Hide archived links" : `Show archived links (${archivedCount})`}</Button>
            ) : null}
            <p className="text-xs text-muted">
              Customers: counted under the link at their first order. Waiting: accounts that opened it and have not ordered yet. The website keeps the label only while
              the tab is open (no cookie) until the person logs in; the app keeps it until it is handed to the account. The app opens these links once its next store
              build is out; until then they open the website.
            </p>
          </>
        )}
      </div>
    </Card>
  );
}

function LinkRow({ l, website, onEdit, onArchive }: { l: SourceLink; website: string | null; onEdit: () => void; onArchive: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = website ? sourceLinkUrl(website, l.label) : null;
  const qr = website ? sourceQrUrl(website, l.label) : null;
  return (
    <tr className={`border-b border-line-soft last:border-0 ${l.archived_at ? "text-muted" : ""}`}>
      <td className="px-2 py-2">
        <p className="font-semibold">{l.title}{l.archived_at ? <> <Tag>archived</Tag></> : null}</p>
        <p className="font-mono text-xs">{url ?? l.label}</p>
        <p className="text-xs text-muted">Made {fmtDate(l.created_at)}{l.created_by_name ? ` by ${l.created_by_name}` : ""}</p>
      </td>
      <td className="px-2 py-2">{SOURCE_LINK_KINDS.find((k) => k.kind === l.kind)?.label ?? l.kind}</td>
      <td className="px-2 py-2 font-semibold">{l.customers}</td>
      <td className="px-2 py-2">{l.waiting}</td>
      <td className="px-2 py-2">
        {qr ? (
          <a href={qr} target="_blank" rel="noreferrer" download={`${l.label}.svg`} title="Open or save the QR code (a picture to print)">
            {/* eslint-disable-next-line @next/next/no-img-element -- an SVG the website draws for this link */}
            <img src={qr} alt={`QR code for ${l.label}`} loading="lazy" className="h-16 w-16 rounded border border-line bg-white" />
          </a>
        ) : "–"}
      </td>
      <td className="px-2 py-2 text-right">
        <span className="flex flex-col items-end gap-1">
          {url ? <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(url).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy link"}</Button> : null}
          <Button size="sm" variant="ghost" onClick={onEdit}>Edit</Button>
          <Button size="sm" variant="ghost" onClick={onArchive}>{l.archived_at ? "Bring back" : "Archive"}</Button>
        </span>
      </td>
    </tr>
  );
}

// ---- The report ------------------------------------------------------------------------------------------

const WEEK_CHOICES = [4, 8, 12, 26] as const;

function SourcesCard() {
  const [weeks, setWeeks] = useState(8);
  const source = useStatsSource();
  const q = useQuery({
    queryKey: ["customer-sources", weeks, source?.key ?? ""],
    queryFn: () => (source ? source.load("customerSources", { weeks }) : sourcesApi.report(weeks)),
  });
  const r = q.data;
  return (
    <Card title="New customers by source" sub="India weeks, Monday to Sunday. A customer counts in the week of their first order.">
      <div className="space-y-4">
        <Toolbar right={<ExtensionStatsFilter report="customerSources" />}>
          <div className="w-48">
            <Select label="Weeks" value={String(weeks)} onChange={(e) => setWeeks(Number(e.target.value))}>
              {WEEK_CHOICES.map((w) => <option key={w} value={w}>Last {w} weeks</option>)}
            </Select>
          </div>
        </Toolbar>
        {q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : !r ? <Spinner /> : <SourcesReport r={r} />}
      </div>
    </Card>
  );
}

function SourcesReport({ r }: { r: CustomerSourcesReport }) {
  const t = r.totals;
  const heardAll = r.heard.reduce((n, h) => n + h.customers, 0);
  return (
    <>
      {r.sources.length ? (
        <Table head={["Source", ...r.weeks.map((w) => (w === r.this_week ? "This week" : shortDay(w))), "New customers", "First order", "Came back (30 days)", "Too early to tell"]}>
          {r.sources.map((s) => (
            <tr key={`${s.source}:${s.detail ?? ""}`} className="border-b border-line-soft last:border-0">
              <td className="px-2 py-2">
                <p className="font-semibold">{s.source === "link" ? (s.title ?? s.detail) : SOURCE_NAME[s.source]}</p>
                {s.source === "link" ? <p className="font-mono text-xs text-muted">{s.detail}</p> : null}
              </td>
              {s.weeks.map((n, i) => <td key={r.weeks[i]} className={`px-2 py-2 ${n ? "" : "text-muted"}`}>{n}</td>)}
              <td className="px-2 py-2 font-semibold">{s.new_customers}</td>
              <td className="px-2 py-2">{formatInr(s.first_order_avg)} <span className="text-xs text-muted">on average</span></td>
              <td className="px-2 py-2">{s.came_back} <span className="text-xs text-muted">({pct(s.came_back, s.new_customers - s.still_inside)})</span></td>
              <td className="px-2 py-2">{s.still_inside}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-line font-bold">
            <td className="px-2 py-2">All</td>
            {(t.weeks ?? r.weeks.map(() => 0)).map((n, i) => <td key={r.weeks[i]} className="px-2 py-2">{n}</td>)}
            <td className="px-2 py-2">{t.new_customers}</td>
            <td className="px-2 py-2">{t.first_order_avg === null ? "–" : <>{formatInr(t.first_order_avg)} <span className="text-xs font-normal text-muted">on average</span></>}</td>
            <td className="px-2 py-2">{t.came_back} <span className="text-xs font-normal text-muted">({pct(t.came_back, t.new_customers - t.still_inside)})</span></td>
            <td className="px-2 py-2">{t.still_inside}</td>
          </tr>
        </Table>
      ) : <EmptyState compact title="No new customers in these weeks" hint="A customer shows here once their first order is placed (paid, for online payment)." />}
      <p className="text-xs text-muted">
        Came back: ordered again within 30 days of the first order; the share leaves out customers whose first order was under 30 days ago and who have not
        come back yet (too early to tell). {r.waiting ? <>{r.waiting} account{r.waiting === 1 ? "" : "s"} opened a link and {r.waiting === 1 ? "has" : "have"} not ordered yet.</> : null}
        {r.lists ? " Console 2's lists are applied." : null}
      </p>

      <div>
        <h3 className="mb-1 text-sm font-bold">Coupons</h3>
        {r.coupons.length ? (
          <Table head={["Coupon", "Used", "Customers", "New customers", "Discount given", "Came back (30 days)"]}>
            {r.coupons.map((c) => (
              <tr key={c.code} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-2"><span className="font-mono font-bold">{c.code}</span> <span className="text-xs text-muted">{c.title}{c.first_order_only ? " · first order only" : ""}</span></td>
                <td className="px-2 py-2">{c.used}</td>
                <td className="px-2 py-2">{c.customers}</td>
                <td className="px-2 py-2 font-semibold">{c.new_customers}</td>
                <td className="px-2 py-2">{formatInr(c.discount)}</td>
                <td className="px-2 py-2">{c.came_back} <span className="text-xs text-muted">({pct(c.came_back, c.customers)})</span></td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="No coupons used in these weeks" />}
        <p className="mt-1 text-xs text-muted">
          Orders in these weeks that used each coupon. New customers: it was on their first order. Came back: ordered again within 30 days after using it. Coupons
          are made on <Link href="/coupons" className="font-semibold text-primary-ink">Coupons</Link>.
        </p>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-bold">&ldquo;How did you hear about us?&rdquo;</h3>
        {heardAll ? (
          <Table head={["Answer", "New customers", ""]}>
            {r.heard.map((h) => (
              <tr key={h.answer} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-1.5">{HEARD_NAME[h.answer]}</td>
                <td className="px-2 py-1.5 font-semibold">{h.customers}</td>
                <td className="px-2 py-1.5 text-xs text-muted">{pct(h.customers, heardAll)}</td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="No new customers in these weeks" />}
        <p className="mt-1 text-xs text-muted">The optional one-tap question on the page of a customer&apos;s first order (website and app). It can be skipped and is asked once.</p>
      </div>
    </>
  );
}
