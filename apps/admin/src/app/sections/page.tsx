"use client";

import type { SectionRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AreaWaitlistCard } from "@/components/browse";
import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead, StatGrid } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Select, Spinner, Stat, Table, fmtDate } from "@/components/ui";
import { admin, describeError, qk } from "@/lib/api";
import { recordedCsv } from "@/lib/export-log";
import { useAuth } from "@/stores/auth";
import { indiaDay } from "@ration/shared";

/** Invites are stored as 91XXXXXXXXXX. */
const showPhone = (phone: string | null | undefined) => (phone ? `+${phone.slice(0, 2)} ${phone.slice(2)}` : "—");

function SectionCard({ s, canEdit }: { s: SectionRow; canEdit: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ is_enabled: s.is_enabled, invite_only: s.invite_only, tagline: s.tagline ?? "", closed_message: s.closed_message ?? "" });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => admin.sections.update(s.channel, { ...f, tagline: f.tagline.trim() || null, closed_message: f.closed_message.trim() || null }),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: qk.sections }); },
    onError: (e) => setError(describeError(e)),
  });
  const dirty = f.is_enabled !== s.is_enabled || f.invite_only !== s.invite_only || f.tagline !== (s.tagline ?? "") || f.closed_message !== (s.closed_message ?? "");
  const status = !s.is_enabled ? "Closed: customers see the closed message and can join the waitlist" : s.invite_only ? "Open to invited numbers only" : "Open to everyone";
  return (
    <Card title={s.name}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-xs text-muted">{status}</p>
        <Checkbox label="Taking orders" checked={f.is_enabled} onChange={(e) => setF({ ...f, is_enabled: e.target.checked })} disabled={!canEdit} />
        <Checkbox label="Invite-only" checked={f.invite_only} onChange={(e) => setF({ ...f, invite_only: e.target.checked })} disabled={!canEdit} />
        <Field label="Tagline" value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} disabled={!canEdit} />
        <label className="block space-y-1 text-sm"><span className="font-medium">Closed message</span><textarea value={f.closed_message} onChange={(e) => setF({ ...f, closed_message: e.target.value })} rows={2} disabled={!canEdit} className="w-full rounded-lg border border-line bg-card p-2 text-sm" /></label>
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        <Button type="submit" size="sm" disabled={!dirty || !canEdit} loading={save.isPending}>Save</Button>
      </form>
    </Card>
  );
}

function Invites({ sections, canEdit }: { sections: SectionRow[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const invites = useQuery({ queryKey: qk.invites, queryFn: admin.invites.list, enabled: canEdit });
  const [phone, setPhone] = useState("");
  const [channels, setChannels] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const names = new Map(sections.map((s) => [s.channel as string, s.name]));
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.invites });
  const add = useMutation({
    mutationFn: async () => {
      const digits = phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
      if (!/^[6-9]\d{9}$/.test(digits)) throw new Error("Enter a 10-digit mobile number");
      return admin.invites.add(digits, channels.length ? channels : null, note.trim() || null);
    },
    onSuccess: () => { setError(null); setPhone(""); setNote(""); refresh(); },
    onError: (e) => setError(describeError(e)),
  });
  const remove = useMutation({ mutationFn: (p: string) => admin.invites.remove(p), onSuccess: refresh, onError: (e) => setError(describeError(e)) });
  const ask = useDialog();
  const rows = (invites.data ?? []).filter((i) => `${i.phone} ${i.note ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Card title="Invites" actions={canEdit ? <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search phone or note" aria-label="Search phone or note" className="h-8 rounded-btn border border-line bg-card px-3 text-sm" /> : null}>
      {!canEdit ? <p className="text-sm text-muted">Only an admin can see and change invites.</p> : (
        <div className="space-y-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <div className="w-44"><Field label="Mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" inputMode="tel" required /></div>
            <div className="space-y-1 text-sm">
              <span className="font-medium">Sections (none = all)</span>
              <div className="flex h-10 items-center gap-3">
                {sections.map((s) => <Checkbox key={s.channel} label={s.name} checked={channels.includes(s.channel)} onChange={(e) => setChannels(e.target.checked ? [...channels, s.channel] : channels.filter((c) => c !== s.channel))} />)}
              </div>
            </div>
            <div className="min-w-48 flex-1"><Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Friends and family" /></div>
            <Button type="submit" loading={add.isPending}>Add invite</Button>
          </form>
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
          {invites.isLoading ? <Spinner /> : !rows.length ? (
            invites.data?.length ? <EmptyState compact title="No invite matches" hint="Clear the search to see every invited number." /> : <EmptyState compact title="No invites yet" hint="Add a mobile number above to let it order from an invite-only section." />
          ) : (
            <Table head={["Phone", "Sections", "Note", "Added", ""]}>
              {rows.map((i) => (
                <tr key={i.phone}>
                  <td className="px-3 py-2 font-medium">{showPhone(i.phone)}</td>
                  <td className="px-3 py-2">{i.channels?.length ? i.channels.map((c) => names.get(c) ?? c).join(", ") : "All sections"}</td>
                  <td className="px-3 py-2 text-muted">{i.note ?? "—"}</td>
                  <td className="px-3 py-2 text-muted">{fmtDate(i.created_at)}</td>
                  <td className="px-3 py-2 text-right"><Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === i.phone} onClick={async () => { if (await ask.confirm({ title: `Remove the invite for ${showPhone(i.phone)}?`, body: "They can no longer order from invite-only sections (unless they are staff).", confirmLabel: "Remove", danger: true })) remove.mutate(i.phone); }}>Remove</Button></td>
                </tr>
              ))}
            </Table>
          )}
          <p className="text-xs text-muted">{invites.data?.length ?? 0} invited number(s).</p>
        </div>
      )}
    </Card>
  );
}

function Waitlist({ sections, canEdit }: { sections: SectionRow[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const waitlist = useQuery({ queryKey: qk.waitlist, queryFn: admin.waitlist.list });
  const [channel, setChannel] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const names = new Map(sections.map((s) => [s.channel as string, s.name]));
  const all = useMemo(() => waitlist.data ?? [], [waitlist.data]);
  const rows = useMemo(() => all.filter((w) => !channel || w.channel === channel), [all, channel]);
  const counts = useMemo(() => sections.map((s) => {
    const of = all.filter((w) => w.channel === s.channel);
    return { s, total: of.length, waiting: of.filter((w) => !w.notified_at).length };
  }), [all, sections]);
  const notify = useMutation({
    mutationFn: () => admin.waitlist.markNotified([...selected]),
    onSuccess: () => { setError(null); setSelected(new Set()); void qc.invalidateQueries({ queryKey: qk.waitlist }); },
    onError: (e) => setError(describeError(e)),
  });
  const toggle = (id: string, on: boolean) => setSelected((cur) => { const next = new Set(cur); if (on) next.add(id); else next.delete(id); return next; });
  // console build (R26): the file is made only once its export is recorded.
  const csv = () => void recordedCsv("waitlist", `ration-waitlist${channel ? `-${channel}` : ""}-${indiaDay()}.csv`, [
    ["phone", "name", "section", "pincode", "lat", "lng", "joined", "notified"],
    ...rows.map((w) => [w.profiles?.phone ?? "", w.profiles?.full_name ?? "", names.get(w.channel) ?? w.channel, w.pincode, w.lat, w.lng, w.created_at, w.notified_at]),
  ], { section: channel }).then(() => setError(null), (e: unknown) => setError(describeError(e)));
  return (
    <Card title="Waitlist" actions={<Button size="sm" variant="secondary" onClick={csv} disabled={!rows.length}>Download CSV</Button>}>
      <div className="space-y-4">
        <StatGrid cols={counts.length >= 3 ? 3 : 2}>
          {counts.map(({ s, total, waiting }) => <Stat key={s.channel} label={s.name} value={total} sub={`${waiting} not notified`} tone={waiting ? "cream" : "card"} />)}
        </StatGrid>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48"><Select label="Section" value={channel} onChange={(e) => { setChannel(e.target.value); setSelected(new Set()); }}><option value="">All sections</option>{sections.map((s) => <option key={s.channel} value={s.channel}>{s.name}</option>)}</Select></div>
          <Button variant="ghost" onClick={() => setSelected(new Set(rows.filter((w) => !w.notified_at).map((w) => w.id)))} disabled={!rows.some((w) => !w.notified_at)}>Select all not notified</Button>
          {selected.size ? <Button variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button> : null}
          {canEdit ? <Button onClick={() => notify.mutate()} disabled={!selected.size} loading={notify.isPending}>{selected.size ? `Mark ${selected.size} notified` : "Mark notified"}</Button> : <span className="text-sm text-muted">Only an admin can mark people notified.</span>}
        </div>
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        {waitlist.isLoading ? <Spinner /> : !rows.length ? <EmptyState compact title="Nobody on the waitlist here" hint="People who join a closed or invite-only section's waitlist show here." /> : (
          <Table head={["", "Phone", "Name", "Section", "Pincode", "Joined", "Notified"]}>
            {rows.map((w) => (
              <tr key={w.id}>
                <td className="px-3 py-2"><input type="checkbox" checked={selected.has(w.id)} onChange={(e) => toggle(w.id, e.target.checked)} className="h-4 w-4 accent-primary" aria-label="Select" /></td>
                <td className="px-3 py-2 font-medium">{w.profiles?.phone ?? "—"}</td>
                <td className="px-3 py-2">{w.profiles?.full_name ?? "—"}</td>
                <td className="px-3 py-2">{names.get(w.channel) ?? w.channel}</td>
                <td className="px-3 py-2 text-muted">{w.pincode ?? "—"}</td>
                <td className="px-3 py-2 text-muted">{fmtDate(w.created_at)}</td>
                <td className="px-3 py-2 text-muted">{w.notified_at ? fmtDate(w.notified_at) : "No"}</td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </Card>
  );
}

export default function SectionsPage() {
  const isAdmin = useAuth((s) => s.profile?.role === "admin");
  const sections = useQuery({ queryKey: qk.sections, queryFn: admin.sections.list });
  if (sections.isLoading) return <Spinner />;
  const list = sections.data ?? [];
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main"]} title="Sections" sub="Switch each part of the app on or off and choose who can order. Staff can always order. Only admins can change these settings." />
      <div className="grid items-start gap-4 md:grid-cols-3">
        {list.map((s) => <SectionCard key={`${s.channel}-${s.is_enabled}-${s.invite_only}-${s.tagline}-${s.closed_message}`} s={s} canEdit={isAdmin} />)}
      </div>
      <Invites sections={list} canEdit={isAdmin} />
      <Waitlist sections={list} canEdit={isAdmin} />
      <AreaWaitlistCard canEdit={isAdmin} />
    </div>
  );
}
