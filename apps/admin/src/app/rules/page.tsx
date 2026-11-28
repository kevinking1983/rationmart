"use client";

import type { RationStaple, SearchWord } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Select, Spinner, Table } from "@/components/ui";
import { SettingChanges } from "@/components/setting-changes";
import { admin, describeError, qk, usp } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const LANG: Record<SearchWord["lang"], string> = { te: "Telugu", hi: "Hindi", en: "English" };

/** Category picker by slug, with the department in front. */
function useCategoryOptions() {
  const cats = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list });
  return useMemo(() => {
    const byId = new Map((cats.data ?? []).map((c) => [c.id, c]));
    return (cats.data ?? [])
      .filter((c) => c.parent_id)
      .map((c) => ({ slug: c.slug, label: `${byId.get(c.parent_id!)?.name ?? ""} › ${c.name}` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [cats.data]);
}

function Words() {
  const qc = useQueryClient();
  const words = useQuery({ queryKey: ["search-words"], queryFn: usp.admin.words });
  const [form, setForm] = useState({ term: "", lang: "te" as SearchWord["lang"], means: "", show_as_name: false });
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["search-words"] });
  const save = useMutation({
    mutationFn: () => {
      if (!form.term.trim() || !form.means.trim()) throw new Error("Write the customer's word and the catalogue word it means.");
      return usp.admin.saveWord({ ...form, term: form.term.trim(), means: form.means.trim().toLowerCase() });
    },
    onSuccess: () => { setForm({ ...form, term: "", means: "" }); setError(null); refresh(); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : describeError(e)),
  });
  // console2 build (p30): Remove used to fail without a word; now it says why.
  const ask = useDialog();
  const remove = useMutation({ mutationFn: usp.admin.removeWord, onSuccess: () => { setError(null); refresh(); }, onError: (e) => setError(`The word could not be removed: ${describeError(e)}`) });
  const shown = (words.data ?? []).filter((w) => !filter || w.term.toLowerCase().includes(filter.toLowerCase()) || w.means.includes(filter.toLowerCase()));
  return (
    <Card title="Customer words">
      <p className="mb-3 text-sm text-muted">
        Words customers use for an item, in Telugu, Hindi or local English, and the catalogue word they mean (&quot;kandi pappu&quot; means toor dal). Search and pasted shopping lists understand them.
        Tick &quot;Show as name&quot; on one word per item and language to show it under every item with that word in its name (Toned Milk shows పాలు).
      </p>
      <form className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr_auto_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Customer's word" value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} placeholder="కందిపప్పు" />
        <Select label="Language" value={form.lang} onChange={(e) => setForm({ ...form, lang: e.target.value as SearchWord["lang"] })}>
          {Object.entries(LANG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Field label="Means (catalogue word)" value={form.means} onChange={(e) => setForm({ ...form, means: e.target.value })} placeholder="toor dal" />
        <Checkbox label="Show as name" checked={form.show_as_name} onChange={(e) => setForm({ ...form, show_as_name: e.target.checked })} />
        <Button type="submit" loading={save.isPending}>Add</Button>
      </form>
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
      <div className="mt-4 max-w-xs"><Field aria-label="Find a word" placeholder="Find a word" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
      {words.isLoading ? <Spinner /> : !shown.length ? (
        <div className="mt-2"><EmptyState compact title={words.data?.length ? "No word matches" : "No customer words yet"} hint={words.data?.length ? "Try another word." : "Add the first one above."} /></div>
      ) : (
        <div className="mt-2 max-h-96 overflow-y-auto">
          <Table head={["Customer's word", "Language", "Means", "Shown as name", ""]}>
            {shown.map((w) => (
              <tr key={w.id}>
                <td className="px-3 py-1.5">{w.term}</td>
                <td className="px-3 py-1.5 text-xs">{LANG[w.lang]}</td>
                <td className="px-3 py-1.5">{w.means}</td>
                <td className="px-3 py-1.5 text-xs">{w.show_as_name ? "Yes" : ""}</td>
                <td className="px-3 py-1.5 text-right"><button className="text-xs font-bold text-danger-ink underline" onClick={async () => { if (await ask.confirm({ title: `Remove "${w.term}"?`, body: `Search and shopping lists stop reading it as ${w.means}.`, confirmLabel: "Remove", danger: true })) remove.mutate(w.id); }}>Remove</button></td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </Card>
  );
}

function Staples() {
  const qc = useQueryClient();
  const options = useCategoryOptions();
  const staples = useQuery({ queryKey: ["ration-staples"], queryFn: usp.admin.staples });
  const empty = { label: "", category_slug: "", name_like: "", per_person_month: "", base: "g" as RationStaple["base"], priority: "100" };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["ration-staples"] });
  const save = useMutation({
    mutationFn: () => {
      if (!form.label.trim() || !form.category_slug || !(Number(form.per_person_month) > 0)) throw new Error("Give a name, a category and the amount per person per month.");
      return usp.admin.saveStaple({ label: form.label.trim(), category_slug: form.category_slug, name_like: form.name_like.trim() || null, per_person_month: Number(form.per_person_month), base: form.base, priority: Number(form.priority) || 100, active: true });
    },
    onSuccess: () => { setForm(empty); setError(null); refresh(); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : describeError(e)),
  });
  // console2 build (p30): Pause / Use / Remove used to fail without a word; now they say why.
  const ask = useDialog();
  const [rowError, setRowError] = useState<string | null>(null);
  const toggle = useMutation({ mutationFn: (s: RationStaple) => usp.admin.saveStaple({ ...s, active: !s.active }), onSuccess: () => { setRowError(null); refresh(); }, onError: (e, s) => setRowError(`${s.label} could not be ${s.active ? "paused" : "used again"}: ${describeError(e)}`) });
  const remove = useMutation({ mutationFn: usp.admin.removeStaple, onSuccess: () => { setRowError(null); refresh(); }, onError: (e) => setRowError(`The staple could not be removed: ${describeError(e)}`) });
  return (
    <Card title="Monthly ration plan: staples">
      <p className="mb-3 text-sm text-muted">
        What a month&apos;s plan starts from, per person, in this order until the customer&apos;s budget is used. Each staple is filled with the item the customer usually buys from that category, or the best value per kg or litre in stock.
      </p>
      {rowError ? <p role="alert" className="mb-2 rounded-box border border-danger bg-danger-tint px-3 py-2 text-sm text-danger-ink">{rowError}</p> : null}
      {staples.isLoading ? <Spinner /> : !staples.data?.length ? <EmptyState compact title="No staples yet" hint="Add the first one below." /> : (
        <Table head={["Order", "Staple", "Category", "Only items named", "Per person a month", "", ""]}>
          {(staples.data ?? []).map((s) => (
            <tr key={s.id} className={s.active ? "" : "text-muted"}>
              <td className="px-3 py-1.5">{s.priority}</td>
              <td className="px-3 py-1.5 font-bold">{s.label}</td>
              <td className="px-3 py-1.5 text-xs">{options.find((o) => o.slug === s.category_slug)?.label ?? s.category_slug}</td>
              <td className="px-3 py-1.5 text-xs">{s.name_like ?? ""}</td>
              <td className="px-3 py-1.5">{s.per_person_month} {s.base}</td>
              <td className="px-3 py-1.5"><button className="text-xs font-bold text-primary-ink underline disabled:opacity-50" disabled={toggle.isPending && toggle.variables?.id === s.id} onClick={() => toggle.mutate(s)}>{s.active ? "Pause" : "Use"}</button></td>
              <td className="px-3 py-1.5 text-right"><button className="text-xs font-bold text-danger-ink underline" onClick={async () => { if (await ask.confirm({ title: `Remove ${s.label}?`, body: "New monthly plans no longer start with it.", confirmLabel: "Remove", danger: true })) remove.mutate(s.id); }}>Remove</button></td>
            </tr>
          ))}
        </Table>
      )}
      <form className="mt-4 grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Staple" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ghee" />
        <Select label="Category" value={form.category_slug} onChange={(e) => setForm({ ...form, category_slug: e.target.value })}>
          <option value="">Choose…</option>
          {options.map((o) => <option key={o.slug} value={o.slug}>{o.label}</option>)}
        </Select>
        <Field label="Only items named (optional)" value={form.name_like} onChange={(e) => setForm({ ...form, name_like: e.target.value })} placeholder="sugar" />
        <Field label="Per person a month" inputMode="decimal" value={form.per_person_month} onChange={(e) => setForm({ ...form, per_person_month: e.target.value.replace(/[^\d.]/g, "") })} />
        <Select label="Measured in" value={form.base} onChange={(e) => setForm({ ...form, base: e.target.value as RationStaple["base"] })}>
          <option value="g">grams</option><option value="ml">millilitres</option><option value="pc">pieces</option>
        </Select>
        <Field label="Order (lower first)" inputMode="numeric" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value.replace(/\D/g, "") })} />
        <div className="sm:col-span-3"><Button type="submit" loading={save.isPending}>Add staple</Button></div>
      </form>
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
    </Card>
  );
}

function Freshness() {
  const qc = useQueryClient();
  const options = useCategoryOptions();
  const rules = useQuery({ queryKey: ["freshness-rules"], queryFn: usp.admin.freshnessRules });
  const [slug, setSlug] = useState("");
  const [days, setDays] = useState("2");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["freshness-rules"] });
  // console2 build (p30): Set / Remove used to fail without a word; now they say why.
  const [error, setError] = useState<string | null>(null);
  const set = useMutation({
    mutationFn: ({ s, d }: { s: string; d: number | null }) => usp.admin.setFreshness(s, d),
    onSuccess: () => { setSlug(""); setError(null); refresh(); },
    onError: (e, v) => setError(`${v.d === null ? "The promise could not be removed" : "The promise could not be set"}: ${describeError(e)}`),
  });
  return (
    <Card title="Freshness promise">
      <p className="mb-3 text-sm text-muted">
        Days before expiry an item has at least when it reaches the customer, per category (and everything under it). Batches with less are not picked for orders while others are left.
        Turn the whole promise on or off in Settings.
      </p>
      {rules.isLoading ? <Spinner /> : !rules.data?.length ? <EmptyState compact title="No freshness promise yet" hint="Choose a category and the days below." /> : (
        <Table head={["Category", "At least", ""]}>
          {(rules.data ?? []).map((r) => (
            <tr key={r.category_slug}>
              <td className="px-3 py-1.5">{options.find((o) => o.slug === r.category_slug)?.label ?? r.category_slug}</td>
              <td className="px-3 py-1.5">{r.days} day{r.days === 1 ? "" : "s"}</td>
              <td className="px-3 py-1.5 text-right"><button className="text-xs font-bold text-danger-ink underline disabled:opacity-50" disabled={set.isPending && set.variables?.s === r.category_slug} onClick={() => set.mutate({ s: r.category_slug, d: null })}>Remove</button></td>
            </tr>
          ))}
        </Table>
      )}
      <form className="mt-4 grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (slug && Number(days) > 0) set.mutate({ s: slug, d: Math.min(60, Number(days)) }); }}>
        <Select label="Category" value={slug} onChange={(e) => setSlug(e.target.value)}>
          <option value="">Choose…</option>
          {options.map((o) => <option key={o.slug} value={o.slug}>{o.label}</option>)}
        </Select>
        <Field label="Days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />
        <Button type="submit" loading={set.isPending}>Set</Button>
      </form>
      {error ? <p role="alert" className="mt-2 text-sm text-danger-ink">{error}</p> : null}
      <SettingChanges setting="freshness_days" />
    </Card>
  );
}

/** The fixed rules behind Telugu and Hindi search and names, the monthly ration plan and the freshness promise. */
export default function RulesPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  if (!adminUser) return <NotForRole crumbs={["Admin"]} title="Words, plan and freshness" />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Admin"]} title="Words, plan and freshness" sub="Fixed rules the team controls (not AI). Changes apply straight away in the app and website." />
      <Words />
      <Staples />
      <Freshness />
    </div>
  );
}
