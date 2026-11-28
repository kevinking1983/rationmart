"use client";

import {
  REVIEWER_APP_LABEL,
  REVIEWER_TRY_LABEL,
  createOpeningSoonApi,
  describeOpeningSoonError,
  reviewerCodeOk,
  type OpeningSoonSettings,
  type ReviewerApp,
  type ReviewerLogin,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Checkbox, Field, Select, Spinner, Table, fmtDate } from "./ui";
import { useDialog } from "@/components/dialog";

// opensoon build (0116): applying before any store opens. Fixed settings the team controls (not AI),
// built once here so Console 2 has them too.

const api = createOpeningSoonApi(supabase);
const soonKey = ["opening-soon-settings"] as const;
const reviewersKey = ["reviewer-logins"] as const;

const phone10 = (p: string) => p.replace(/^91(?=\d{10}$)/, "");

/** Settings > Opening soon: on or off, the city and the planned areas. */
export function OpeningSoonCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: soonKey, queryFn: api.settings, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Opening soon">
      <p className="mb-3 text-xs text-muted">
        For applying before any store opens. While on, no dark store or godown serves customers (you, the owner, still see them, so a store can be
        tried before it opens). rationmart.in and the apps still show the whole catalogue with photos and prices (the default list); setting a
        location or checking out says &ldquo;We&rsquo;re opening soon in the city. Join the list and we&rsquo;ll tell you&rdquo;, with the area
        waitlist. The policy pages say &ldquo;launching soon&rdquo; with the planned areas. Switch it off on the day the first store opens.
      </p>
      {q.isLoading ? <Spinner /> : q.data ? <OpeningSoonForm key={q.data.updated_at} v={q.data} /> : <p className="text-sm text-danger-ink">{describeOpeningSoonError(q.error)}</p>}
    </Card>
  );
}

function OpeningSoonForm({ v }: { v: OpeningSoonSettings }) {
  const qc = useQueryClient();
  const [on, setOn] = useState(v.is_on);
  const [city, setCity] = useState(v.city);
  const [areas, setAreas] = useState(v.areas.join("\n"));
  const list = areas.split(/[\n,]/).map((a) => a.trim()).filter(Boolean);
  const save = useMutation({ mutationFn: () => api.save(on, city.trim(), list), onSuccess: (s) => qc.setQueryData(soonKey, s) });
  const changed = on !== v.is_on || city.trim() !== v.city || list.join("\n") !== v.areas.join("\n");
  return (
    <div className="space-y-3">
      <Checkbox label="Opening soon: no store serves customers yet" checked={on} onChange={(e) => setOn(e.target.checked)} />
      <Field label="City" value={city} onChange={(e) => setCity(e.target.value)} maxLength={60} error={city.trim() ? null : "Name the city."} />
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Planned areas (one per line), for the policy pages</span>
        <textarea className="min-h-24 w-full rounded-lg border border-line bg-card p-2 text-sm" value={areas} onChange={(e) => setAreas(e.target.value)} placeholder={"Kondapur\nGachibowli\nMadhapur"} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed || !city.trim()} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeOpeningSoonError(save.error)}</span> : null}
        <span className="text-xs text-muted">
          {v.is_on ? `On now: ${v.stores_hidden} store${v.stores_hidden === 1 ? "" : "s"} hidden from customers` : "Off now: stores serve their areas as usual"}
          {v.updated_by_name ? ` · last changed by ${v.updated_by_name}, ${fmtDate(v.updated_at)}` : ""}
        </span>
      </div>
      <SettingChanges setting="opening_soon" className="" />
    </div>
  );
}

/** Settings > Reviewer logins: the switch, the logins, the demo store and the last tries. */
export function ReviewerLoginsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const q = useQuery({ queryKey: reviewersKey, queryFn: api.reviewers, enabled: admin });
  const toggle = useMutation({ mutationFn: api.setReviewersOn, onSuccess: (r) => qc.setQueryData(reviewersKey, r) });
  if (!admin) return null;
  const r = q.data;
  return (
    <Card title="Reviewer logins and the demo store">
      <p className="mb-3 text-xs text-muted">
        For Google Play&rsquo;s and Cashfree&rsquo;s reviewers (Play Console&rsquo;s sign-in details): a fixed phone number and a 6-digit code that
        skip the SMS, one for the customer app and website and one for the delivery app. They work on production only (the test system only when its
        settings file has REVIEWER_LOGINS=on), only while switched on here, and only for these numbers. Five wrong codes lock a number for 15 minutes;
        every try is listed below. A reviewer sees only the store marked <b>Demo for reviewers</b> (Stores), wherever they are, and pays there in
        Cashfree&rsquo;s test mode: no real money, no real delivery. Customers never see the demo store. The delivery reviewer becomes the demo
        store&rsquo;s delivery partner and finds a test order waiting (delivery code 1234). To log in: type the number, tap &ldquo;I already have a
        code&rdquo;, type the code.
      </p>
      {q.isLoading ? <Spinner /> : !r ? <p className="text-sm text-danger-ink">{describeOpeningSoonError(q.error)}</p> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox label="Reviewer logins on" checked={r.is_on} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
            {toggle.error ? <span className="text-sm text-danger-ink">{describeOpeningSoonError(toggle.error)}</span> : null}
            <span className="text-xs text-muted">{r.is_on ? "On: the numbers below log in with their codes" : "Off: no reviewer login works"}</span>
          </div>
          <DemoStores stores={r.demo_stores} />
          {r.logins.length ? (
            <Table head={["Number", "App", "Note", "Last login", "Test order", ""]}>
              {r.logins.map((l) => <ReviewerRow key={`${l.id}:${l.enabled}:${l.note ?? ""}`} l={l} />)}
            </Table>
          ) : <p className="text-sm text-muted">No reviewer logins yet.</p>}
          <AddReviewer />
          <details className="text-xs">
            <summary className="cursor-pointer text-muted hover:text-ink">Last tries ({r.tries.length})</summary>
            {r.tries.length ? (
              <ul className="mt-1 space-y-1">
                {r.tries.map((t, i) => (
                  <li key={i}><span className="text-muted">{fmtDate(t.at)}</span> · {phone10(t.phone)} · {t.app === "delivery" ? "Delivery app" : "Customer app"} · {REVIEWER_TRY_LABEL[t.outcome] ?? t.outcome}{t.detail ? ` · ${t.detail}` : ""}</li>
                ))}
              </ul>
            ) : <p className="mt-1 text-muted">No tries yet.</p>}
          </details>
          <SettingChanges setting="reviewer_logins" className="" />
        </div>
      )}
    </Card>
  );
}

function DemoStores({ stores }: { stores: { id: string; name: string; code: string; kind: "dark_store" | "godown"; items: number; in_stock: number }[] }) {
  const qc = useQueryClient();
  const [units, setUnits] = useState("50");
  const stock = useMutation({ mutationFn: (id: string) => api.demoStock(id, Number(units)), onSuccess: () => void qc.invalidateQueries({ queryKey: reviewersKey }) });
  if (!stores.length) {
    return <p className="text-sm text-gold-ink">No store is marked Demo for reviewers yet. In <Link href="/stores" className="font-semibold underline">Stores</Link>, add a dark store at the office (open all day: the same time for opening and closing) and tick Demo for reviewers.</p>;
  }
  const unitsOk = /^\d{1,3}$/.test(units) && Number(units) >= 1 && Number(units) <= 500;
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      {stores.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center gap-3 text-sm">
          <span><b>{s.name}</b> ({s.code}, {s.kind === "dark_store" ? "10-minute" : "2-day"}): {s.in_stock} of {s.items} listed items in stock</span>
          <Button size="sm" variant="secondary" loading={stock.isPending && stock.variables === s.id} disabled={!unitsOk} onClick={() => stock.mutate(s.id)}>Put demo stock on</Button>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Demo units per item" value={units} onChange={(e) => setUnits(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="w-40" />
        <p className="text-xs text-muted">Each listed item gets at least this many units, recorded as stock adjustments named DEMO under you (not real goods).</p>
      </div>
      {stock.error ? <p className="text-sm text-danger-ink">{describeOpeningSoonError(stock.error)}</p> : null}
      {stock.data !== undefined ? <p className="text-sm text-mint-ink">{stock.data} item{stock.data === 1 ? "" : "s"} stocked.</p> : null}
    </div>
  );
}

function ReviewerRow({ l }: { l: ReviewerLogin }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [note, setNote] = useState(l.note ?? "");
  const [code, setCode] = useState("");
  const done = () => { setCode(""); void qc.invalidateQueries({ queryKey: reviewersKey }); };
  // Saving also makes the account when it is missing (a login added before 0132), as Add does.
  const save = useMutation({ mutationFn: async (enabled: boolean) => { const id = await api.saveReviewer({ id: l.id, code: code || null, note, enabled }); await api.prepareReviewer(id).catch(() => false); return id; }, onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.removeReviewer(l.id), onSuccess: done });
  const codeError = code && !reviewerCodeOk(code) ? "6 digits, not easy to guess" : null;
  const error = save.error ?? remove.error;
  return (
    <tr>
      <td className="px-3 py-2"><span className="font-medium">{phone10(l.phone)}</span>{l.enabled ? null : <span className="block text-xs text-danger-ink">Switched off</span>}{l.locked_until ? <span className="block text-xs text-danger-ink">Locked until {fmtDate(l.locked_until)}</span> : null}</td>
      <td className="px-3 py-2">{REVIEWER_APP_LABEL[l.app]}</td>
      <td className="px-3 py-2">
        <Field value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Who it is for" />
        <Field value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="New code (optional)" error={codeError} className="mt-1" />
      </td>
      <td className="px-3 py-2 text-xs">{l.last_login_at ? fmtDate(l.last_login_at) : "Never"}</td>
      <td className="px-3 py-2 text-xs">{l.app === "delivery" ? (l.test_order ?? (l.linked ? "None waiting: the next login makes one" : "Made at the first login")) : "—"}</td>
      <td className="px-3 py-2 text-right">
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" loading={save.isPending} disabled={!!codeError || (note === (l.note ?? "") && !code)} onClick={() => save.mutate(l.enabled)}>Save</Button>
          <Button size="sm" variant="secondary" loading={save.isPending} onClick={() => save.mutate(!l.enabled)}>{l.enabled ? "Switch off" : "Switch on"}</Button>
          <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => void ask.confirm({ title: `Remove the reviewer login ${phone10(l.phone)}?`, body: "Its account stays, without the demo store.", confirmLabel: "Remove", danger: true }).then((yes) => yes && remove.mutate())}>Remove</Button>
        </div>
        {error ? <span className="mt-1 block text-xs text-danger-ink">{describeOpeningSoonError(error)}</span> : null}
      </td>
    </tr>
  );
}

function AddReviewer() {
  const qc = useQueryClient();
  const [phone, setPhone] = useState("");
  const [app, setApp] = useState<ReviewerApp>("customer");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const add = useMutation({
    mutationFn: async () => {
      const id = await api.saveReviewer({ id: null, phone, app, code, note, enabled: true });
      // The delivery app sends codes only to numbers with an account: make it now (production).
      await api.prepareReviewer(id).catch(() => false);
      return id;
    },
    onSuccess: () => { setPhone(""); setCode(""); setNote(""); void qc.invalidateQueries({ queryKey: reviewersKey }); },
  });
  const phoneOk = /^[6-9]\d{9}$/.test(phone);
  const codeOk = reviewerCodeOk(code);
  return (
    <form className="grid gap-3 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); if (phoneOk && codeOk) add.mutate(); }}>
      <Field label="Phone number (10 digits)" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" placeholder="9000000001" error={phone && !phoneOk ? "A 10-digit Indian mobile number" : null} />
      <Select label="App" value={app} onChange={(e) => setApp(e.target.value as ReviewerApp)}>
        <option value="customer">{REVIEWER_APP_LABEL.customer}</option>
        <option value="delivery">{REVIEWER_APP_LABEL.delivery}</option>
      </Select>
      <Field label="Code (6 digits)" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" error={code && !codeOk ? "6 digits, not easy to guess" : null} />
      <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Google Play reviewer" />
      <div className="md:col-span-4 flex flex-wrap items-center gap-3">
        <Button type="submit" loading={add.isPending} disabled={!phoneOk || !codeOk}>Add reviewer login</Button>
        {add.error ? <span className="text-sm text-danger-ink">{describeOpeningSoonError(add.error)}</span> : null}
        <span className="text-xs text-muted">Write the code down now: it is kept only in a form nobody can read back. You can set a new one any time.</span>
      </div>
    </form>
  );
}
