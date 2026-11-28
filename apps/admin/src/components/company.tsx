"use client";

// The Company page (points 64, 68, 90): the company and brand details the legal pages show, the
// registrations with their dates (GSTIN with its start date, CIN, the company's FSSAI licence with
// its expiry), each RATION location's FSSAI licence, and the payment accounts (identifiers only).
// Admins change them here (Console 1, and Console 2, the same Console); Console 2's Books show the
// same panel, read-only for the accountant.
import { REGISTRATION_LABEL, describeCompanyError, errorMessage, type CompanyField, type CompanyInfo, type RegistrationKind } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { brandMark, type TrademarkStatus } from "@ration/shared";

import { company, describeError } from "@/lib/api";

import { Button, Card, Field, Select, Spinner, Table } from "./ui";
import { useDialog } from "@/components/dialog";

const COMPANY_KEY = ["admin-company"] as const;

const describe = (e: unknown) => describeCompanyError(errorMessage(e)) ?? describeError(e);
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
/** A date as people read it (no time): 1 Apr 2026. */
const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
const phone = (p: string | null) => (p ? `+${p}` : "—");

const DETAILS: { key: CompanyField; label: string; wide?: boolean; hint?: string }[] = [
  { key: "legal_name", label: "Legal name" },
  { key: "registered_address", label: "Registered address", wide: true },
  { key: "state_code", label: "State (GST code)", hint: "Two digits: 36 is Telangana" },
  { key: "email", label: "Company email" },
  { key: "phone", label: "Company phone" },
  { key: "website", label: "Company website" },
  { key: "support_email", label: "Support email" },
  { key: "support_phone", label: "Support phone" },
  { key: "support_whatsapp", label: "Support WhatsApp" },
  { key: "grievance_officer_name", label: "Grievance officer" },
  { key: "grievance_officer_email", label: "Grievance officer's email" },
  { key: "grievance_officer_phone", label: "Grievance officer's phone" },
];

const valueOf = (c: CompanyInfo, k: CompanyField): string | null =>
  (k in c.entity ? (c.entity as unknown as Record<string, string | null>)[k] : (c.brand as unknown as Record<string, string | null>)[k]) ?? null;

function Details({ c, readOnly }: { c: CompanyInfo; readOnly: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Partial<Record<CompanyField, string>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (fields: Partial<Record<CompanyField, string>>) => company.save(fields),
    onSuccess: (next) => {
      qc.setQueryData(COMPANY_KEY, next);
      setEdit(null);
      setError(null);
    },
    onError: (e) => setError(describe(e)),
  });
  const shown = (k: CompanyField) => {
    const v = valueOf(c, k);
    return k.endsWith("phone") || k === "support_whatsapp" ? phone(v) : v ?? "—";
  };
  return (
    <Card
      title="Company and contacts"
      actions={readOnly ? null : edit ? null : <Button size="sm" variant="secondary" onClick={() => setEdit(Object.fromEntries(DETAILS.map((d) => [d.key, valueOf(c, d.key) ?? ""])))}>Edit</Button>}
    >
      {edit ? (
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            // Only what changed is sent.
            save.mutate(Object.fromEntries(Object.entries(edit).filter(([k, v]) => (valueOf(c, k as CompanyField) ?? "") !== v)));
          }}
        >
          {DETAILS.map((d) => (
            <div key={d.key} className={d.wide ? "md:col-span-2" : ""}>
              <Field label={d.label} value={edit[d.key] ?? ""} onChange={(e) => setEdit({ ...edit, [d.key]: e.target.value })} placeholder={d.hint} />
            </div>
          ))}
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" loading={save.isPending}>Save</Button>
            <Button type="button" variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
          </div>
        </form>
      ) : (
        <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
          {DETAILS.map((d) => (
            <div key={d.key} className={d.wide ? "md:col-span-2" : ""}>
              <dt className="text-xs text-muted">{d.label}</dt>
              <dd className="font-medium">{shown(d.key)}</dd>
            </div>
          ))}
        </dl>
      )}
      {error ? <p className="mt-2 text-sm text-danger-ink" role="alert">{error}</p> : null}
      <p className="mt-3 text-xs text-muted">The website and apps show these on their legal, about and contact pages.</p>
    </Card>
  );
}

const TRADEMARK_LABEL: Record<TrademarkStatus, string> = {
  none: "Not applied for (no sign)",
  applied: "Applied for: shows RationMart™",
  registered: "Registered: shows RationMart®",
};

/**
 * The brand's mark and the FSSAI state (brandlegal build, 0113): ™ while the trademark application
 * is pending, ® only once it is granted; "FSSAI: applied for" on the pages until the licence number
 * is added under Registrations (the number then shows instead).
 */
function BrandState({ c, readOnly }: { c: CompanyInfo; readOnly: boolean }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (fields: { trademark?: TrademarkStatus; fssai_applied?: boolean }) => company.save(fields),
    onSuccess: (next) => {
      qc.setQueryData(COMPANY_KEY, next);
      setError(null);
    },
    onError: (e) => setError(describe(e)),
  });
  const trademark = c.brand.trademark ?? "none";
  const fssaiNumber = c.registrations.some((r) => r.kind === "fssai" && r.current);
  return (
    <Card title="Brand and licences">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <Select label={`Trademark (${c.brand.name})`} value={trademark} disabled={readOnly || save.isPending} onChange={(e) => save.mutate({ trademark: e.target.value as TrademarkStatus })}>
            {(Object.keys(TRADEMARK_LABEL) as TrademarkStatus[]).map((t) => <option key={t} value={t}>{TRADEMARK_LABEL[t]}</option>)}
          </Select>
          <p className="text-xs text-muted">The website, both apps and bills show {brandMark({ brand: c.brand.name, trademark })}. Choose Registered only once the registration certificate is issued.</p>
        </div>
        <div className="space-y-1 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={!!c.entity.fssai_applied} disabled={readOnly || save.isPending} onChange={(e) => save.mutate({ fssai_applied: e.target.checked })} />
            The company&apos;s FSSAI licence is applied for
          </label>
          <p className="text-xs text-muted">
            {fssaiNumber
              ? "The licence number is under Registrations: the pages show the number."
              : c.entity.fssai_applied
                ? "The pages say \u201cFSSAI licence: Applied for (number to follow)\u201d. Add the number under Registrations when it is issued."
                : "Without a number or this tick, the pages leave the FSSAI line out."}
          </p>
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-danger-ink" role="alert">{error}</p> : null}
    </Card>
  );
}

const KINDS: RegistrationKind[] = ["gstin", "cin", "fssai", "pan", "tan", "tcs_gstin", "udyam", "trade_licence"];

function Registrations({ c, readOnly }: { c: CompanyInfo; readOnly: boolean }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ id?: string; kind: RegistrationKind; number: string; validFrom: string; validTo: string; notes: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (f: NonNullable<typeof form>) =>
      f.id ? company.updateRegistration({ id: f.id, number: f.number, validFrom: f.validFrom, validTo: f.validTo, notes: f.notes }) : company.addRegistration(f),
    onSuccess: () => {
      setForm(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: COMPANY_KEY });
    },
    onError: (e) => setError(describe(e)),
  });
  return (
    <Card title="Registrations" actions={readOnly || form ? null : <Button size="sm" variant="secondary" onClick={() => setForm({ kind: "gstin", number: "", validFrom: today(), validTo: "", notes: "" })}>Add</Button>}>
      <p className="mb-3 text-sm text-muted">
        Each with the date it starts (a GSTIN from its registration date) and, where it has one, the date it ends (an FSSAI licence&apos;s expiry). A new one of the same kind ends the one before it the day before.
      </p>
      {form ? (
        <form className="mb-4 grid gap-3 rounded-lg border border-line p-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
          {form.id ? <p className="text-sm font-semibold md:col-span-2">Correct the {REGISTRATION_LABEL[form.kind]}</p> : (
            <Select label="Kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as RegistrationKind })}>
              {KINDS.map((k) => <option key={k} value={k}>{REGISTRATION_LABEL[k]}</option>)}
            </Select>
          )}
          <Field label="Number" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value.toUpperCase() })} required />
          <Field label="From" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} required />
          <Field label={form.kind === "fssai" ? "Expires on" : "Until (leave empty if it has no end)"} type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
          <div className="md:col-span-2"><Field label="Note (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" loading={save.isPending}>{form.id ? "Save" : "Add"}</Button>
            <Button type="button" variant="ghost" onClick={() => { setForm(null); setError(null); }}>Cancel</Button>
          </div>
        </form>
      ) : null}
      {error ? <p className="mb-2 text-sm text-danger-ink" role="alert">{error}</p> : null}
      <Table head={["Kind", "Number", "From", "Until", "", ""]}>
        {c.registrations.map((r) => (
          <tr key={r.id} className={r.current ? "" : "text-muted"}>
            <td className="px-3 py-2">{REGISTRATION_LABEL[r.kind] ?? r.kind}{r.state_code ? <span className="text-xs text-muted"> · state {r.state_code}</span> : null}</td>
            <td className="px-3 py-2 font-mono">{r.number}</td>
            <td className="px-3 py-2">{day(r.valid_from)}</td>
            <td className="px-3 py-2">{r.valid_to ? day(r.valid_to) : "—"}</td>
            <td className="px-3 py-2">{r.current ? <span className="text-xs font-semibold text-mint-ink">In force</span> : <span className="text-xs">Not in force</span>}{r.notes ? <span className="block text-xs text-muted">{r.notes}</span> : null}</td>
            <td className="px-3 py-2 text-right">
              {readOnly ? null : <Button size="sm" variant="ghost" onClick={() => setForm({ id: r.id, kind: r.kind, number: r.number, validFrom: r.valid_from.slice(0, 10), validTo: r.valid_to?.slice(0, 10) ?? "", notes: r.notes ?? "" })}>Correct or end</Button>}
            </td>
          </tr>
        ))}
        {c.registrations.length === 0 ? <tr><td colSpan={6} className="px-3 py-4 text-center text-muted">None recorded yet.</td></tr> : null}
      </Table>
    </Card>
  );
}

function StoreFssai({ c, readOnly }: { c: CompanyInfo; readOnly: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<{ id: string; number: string; validTo: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (e: NonNullable<typeof edit>) => company.setStoreFssai(e.id, e.number, e.validTo || null),
    onSuccess: () => {
      setEdit(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: COMPANY_KEY });
    },
    onError: (e) => setError(describe(e)),
  });
  return (
    <Card title="FSSAI licence of each location">
      {error ? <p className="mb-2 text-sm text-danger-ink" role="alert">{error}</p> : null}
      <Table head={["Location", "FSSAI licence", "Expires", ""]}>
        {c.stores.map((s) =>
          edit?.id === s.id ? (
            <tr key={s.id}>
              <td className="px-3 py-2">{s.name} <span className="text-xs text-muted">{s.code}</span></td>
              <td className="px-3 py-2"><Field aria-label="FSSAI licence number" inputMode="numeric" maxLength={14} value={edit.number} onChange={(e) => setEdit({ ...edit, number: e.target.value.replace(/\D/g, "") })} /></td>
              <td className="px-3 py-2"><Field aria-label="Expires on" type="date" value={edit.validTo} onChange={(e) => setEdit({ ...edit, validTo: e.target.value })} /></td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <Button size="sm" loading={save.isPending} onClick={() => save.mutate(edit)}>Save</Button>
                <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
              </td>
            </tr>
          ) : (
            <tr key={s.id}>
              <td className="px-3 py-2">{s.name} <span className="text-xs text-muted">{s.code}</span></td>
              <td className="px-3 py-2 font-mono">{s.fssai_number ?? <span className="font-sans text-muted">Not recorded</span>}</td>
              <td className="px-3 py-2">{s.fssai_valid_to ? day(s.fssai_valid_to) : "—"}</td>
              <td className="px-3 py-2 text-right">{readOnly ? null : <Button size="sm" variant="ghost" onClick={() => setEdit({ id: s.id, number: s.fssai_number ?? "", validTo: s.fssai_valid_to?.slice(0, 10) ?? "" })}>Edit</Button>}</td>
            </tr>
          ),
        )}
        {c.stores.length === 0 ? <tr><td colSpan={4} className="px-3 py-4 text-center text-muted">No dark stores or godowns yet.</td></tr> : null}
      </Table>
    </Card>
  );
}

function PaymentAccounts({ c, readOnly }: { c: CompanyInfo; readOnly: boolean }) {
  const ask = useDialog();
  const qc = useQueryClient();
  const [form, setForm] = useState<{ provider: "cashfree" | "razorpay"; merchantId: string; mode: "test" | "live"; validFrom: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    setForm(null);
    setError(null);
    void qc.invalidateQueries({ queryKey: COMPANY_KEY });
  };
  const add = useMutation({ mutationFn: (f: NonNullable<typeof form>) => company.addPaymentAccount(f), onSuccess: done, onError: (e) => setError(describe(e)) });
  const end = useMutation({ mutationFn: (id: string) => company.endPaymentAccount(id, today()), onSuccess: done, onError: (e) => setError(describe(e)) });
  // partner build (p30): the Console's dialog (it was the browser's confirm()); used on Console 2's Books too.
  const ask = useDialog();
  return (
    <Card title="Payment accounts" actions={readOnly || form ? null : <Button size="sm" variant="secondary" onClick={() => setForm({ provider: "cashfree", merchantId: "", mode: "test", validFrom: today() })}>Add</Button>}>
      <p className="mb-3 text-sm text-muted">
        The gateway&apos;s merchant ID, test or live, and from when: identifiers only. The keys never go here (they stay in the system&apos;s settings). A new account of the same gateway and mode ends the one before; a test and a live account stand side by side.
      </p>
      {form ? (
        <form className="mb-4 grid gap-3 rounded-lg border border-line p-3 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); add.mutate(form); }}>
          <Select label="Gateway" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value as "cashfree" | "razorpay" })}>
            <option value="cashfree">Cashfree</option>
            <option value="razorpay">Razorpay</option>
          </Select>
          <Field label="Merchant ID" value={form.merchantId} onChange={(e) => setForm({ ...form, merchantId: e.target.value.trim() })} autoComplete="off" required />
          <Select label="Mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as "test" | "live" })}>
            <option value="test">Test</option>
            <option value="live">Live</option>
          </Select>
          <Field label="From" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} required />
          <div className="flex gap-2 md:col-span-4">
            <Button type="submit" loading={add.isPending}>Add</Button>
            <Button type="button" variant="ghost" onClick={() => { setForm(null); setError(null); }}>Cancel</Button>
          </div>
        </form>
      ) : null}
      {error ? <p className="mb-2 text-sm text-danger-ink" role="alert">{error}</p> : null}
      <Table head={["Gateway", "Merchant ID", "Mode", "From", "Until", ""]}>
        {c.payment_accounts.map((a) => (
          <tr key={a.id} className={a.current ? "" : "text-muted"}>
            <td className="px-3 py-2">{a.provider === "cashfree" ? "Cashfree" : "Razorpay"}<span className="block text-xs text-muted">{a.label}</span></td>
            <td className="px-3 py-2 font-mono">{a.merchant_id ?? "—"}</td>
            <td className="px-3 py-2">{a.mode === "live" ? <span className="font-semibold">Live</span> : "Test"}</td>
            <td className="px-3 py-2">{day(a.valid_from)}</td>
            <td className="px-3 py-2">{a.valid_to ? day(a.valid_to) : "—"}</td>
            <td className="px-3 py-2 text-right">
              {readOnly || !a.current ? null : <Button size="sm" variant="ghost" loading={end.isPending} onClick={() => void ask.confirm({ title: `End the ${a.mode} account ${a.merchant_id ?? ""} today?`, confirmLabel: "End today", danger: true }).then((yes) => yes && end.mutate(a.id))}>End today</Button>}
            </td>
          </tr>
        ))}
        {c.payment_accounts.length === 0 ? <tr><td colSpan={6} className="px-3 py-4 text-center text-muted">None recorded yet.</td></tr> : null}
      </Table>
    </Card>
  );
}

/**
 * The Company page's cards. load: where the data comes from (default: admin_company, for admins);
 * readOnly: no changes (the accountant in Console 2's Books).
 */
export function CompanyPanel({ load, readOnly = false, queryKey }: { load?: () => Promise<CompanyInfo>; readOnly?: boolean; queryKey?: readonly unknown[] }) {
  const data = useQuery({ queryKey: queryKey ?? COMPANY_KEY, queryFn: load ?? company.get });
  if (data.isLoading) return <Spinner />;
  if (data.error || !data.data) return <p className="text-sm text-danger-ink">{data.error ? describe(data.error) : "Could not load the company's details."}</p>;
  const c = data.data;
  return (
    <div className="space-y-4">
      <Details c={c} readOnly={readOnly} />
      <BrandState c={c} readOnly={readOnly} />
      <Registrations c={c} readOnly={readOnly} />
      <StoreFssai c={c} readOnly={readOnly} />
      <PaymentAccounts c={c} readOnly={readOnly} />
      {c.log?.length ? (
        <Card title="Changes">
          <ul className="space-y-1 text-sm">
            {c.log.slice(0, 15).map((l, i) => <li key={i}><span className="text-muted">{new Date(l.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span> · {l.what.replace(/_/g, " ")}{l.by_name ? ` · ${l.by_name}` : ""}</li>)}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
