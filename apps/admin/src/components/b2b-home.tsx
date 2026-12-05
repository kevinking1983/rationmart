"use client";

import {
  b2bHomeProblems,
  createB2bHomeApi,
  profileForEdit,
  profileItemWords,
  type B2bHomeAdmin,
  type B2bHomeSettings,
  type B2bProfile,
  type B2bProfileEdit,
  type B2bProfileItem,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, NotForRole, PageHead, StatGrid, Tag, Toolbar } from "@/components/page-head";
// signals build (0181, point 215): the real buying beside each profile item.
import { ProfileItemReal } from "@/components/real-figures";
import { ExtensionStatsFilter } from "@/extension";
import { SettingChanges } from "@/components/setting-changes";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { Button, Card, Field, Select, Spinner, Stat, Table } from "./ui";

// b2bhome build (0154): Console > Settings > Business Home, built once here (Console 1), so Console 2 has it too.
// The starting profiles per type of business (what an average tiffin centre, bakery... buys, how often, which packs;
// every one an ESTIMATE the team edits) and the Business Home's own words and numbers. A business's Home follows its
// type's profile until its first delivered Business order, then its own buying. Fixed rules the team controls, not AI.
// The page was not drawn in the 3 Dec boards: it follows the look of the settings cards.

const api = createB2bHomeApi(supabase);
const key = (store: string) => ["b2b-home-admin", store] as const;

/** Settings › Customers › Business Home: the words and numbers, and the way to the starting profiles. */
export function B2bHomeSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: key(""), queryFn: () => api.admin.get(null), enabled: admin });
  return (
    <Card title="Business Home">
      <p className="mb-4 text-xs text-muted">
        What the Business section&rsquo;s Home shows. A business sees its type&rsquo;s starting profile (an estimate) until its first delivered Business
        order, then its own buying: fixed rules, not AI.{" "}
        <Link href="/settings/business-home" className="font-bold text-primary-ink">Open the starting profiles ›</Link>
      </p>
      {q.data ? <SettingsForm key={q.data.settings.updated_at} s={q.data.settings} /> : q.error ? <p className="text-sm text-danger-ink">{b2bHomeProblems(q.error)[0]}</p> : <Spinner />}
    </Card>
  );
}

function SettingsForm({ s }: { s: B2bHomeSettings }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    bulk_min_g: String(s.bulk_min_g),
    bulk_line: s.bulk_line,
    popular_min_orders: String(s.popular_min_orders),
    festival_title: s.festival_title,
    festival_line: s.festival_line,
    festival_banner: s.festival_banner,
  });
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api.admin.saveSettings({
        bulk_min_g: Number(form.bulk_min_g),
        bulk_line: form.bulk_line,
        popular_min_orders: Number(form.popular_min_orders),
        festival_title: form.festival_title,
        festival_line: form.festival_line,
        festival_banner: form.festival_banner,
      }),
    onSuccess: (r) => {
      setSaved(true);
      qc.setQueryData(key(""), r);
      void qc.invalidateQueries({ queryKey: ["b2b-home-admin"] });
    },
  });
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setSaved(false); setForm({ ...form, [k]: e.target.value }); } });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Bulk packs: at least (grams; millilitres count as grams)" type="number" min={500} max={100000} step={500} {...field("bulk_min_g")} />
        <Field label="Bulk packs: the line under the title" maxLength={80} {...field("bulk_line")} />
        <Field label="Popular this week: at least (Business orders at the shop)" type="number" min={1} max={100} {...field("popular_min_orders")} />
        <Field label="Festival weeks: the hero's title ({festival})" maxLength={80} {...field("festival_title")} />
        <Field label="Festival weeks: the hero's line ({items})" maxLength={120} {...field("festival_line")} />
        <Field label="Festival weeks: the banner ({items})" maxLength={120} {...field("festival_banner")} />
      </div>
      <p className="text-xs text-muted">The words follow the design guide, section 8 (no habits, pressure or guilt, no exclamation marks); the database checks them again.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} onClick={() => { setSaved(false); save.mutate(); }}>Save</Button>
        {saved ? <span className="text-sm text-mint-ink">Saved.</span> : null}
        {save.error ? <span className="text-sm text-danger-ink" role="alert">{b2bHomeProblems(save.error).join(" ")}</span> : null}
      </div>
      <SettingChanges setting="b2b_home" />
    </div>
  );
}

/** Settings › Business Home (/settings/business-home): the nine starting profiles. */
export function B2bHomePage() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const [store, setStore] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const q = useQuery({ queryKey: key(store), queryFn: () => api.admin.get(store || null), enabled: admin });
  const crumbs = ["Admin", { href: "/settings", label: "Settings" }];
  if (!admin) return <NotForRole crumbs={crumbs} title="Business Home" />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <PageHead
        crumbs={crumbs}
        title="Business Home: starting profiles"
        sub={<>What an average business of each type buys, how often and in which packs. Every profile is an <b>estimate</b>: a business&rsquo;s Home follows it
          until its first delivered Business order, then its own buying (fixed rules, not AI). Admins edit; every change is logged.</>}
        tags={<Tag tone="cream">Estimate</Tag>}
        actions={<ExtensionStatsFilter report="realFigures" />}
      />
      {!d ? (q.error ? <p className="text-sm text-danger-ink">{b2bHomeProblems(q.error)[0]}</p> : <Spinner />) : (
        <>
          <Toolbar card>
            <div className="w-72">
              <Select label="What each item finds at the shop" value={store || d.store?.id || ""} onChange={(e) => setStore(e.target.value)}>
                {d.stores.length ? d.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>) : <option value="">No wholesale shop yet</option>}
              </Select>
            </div>
          </Toolbar>
          <StatGrid cols={4}>
            <Stat label="Businesses on their own buying" value={d.patterns.own} sub={`${d.patterns.items_own} items learnt`} tone="mint" />
            <Stat label="Businesses on an estimate" value={d.patterns.estimate} sub={`${d.patterns.items_estimate} items from a profile`} tone="cream" />
            <Stat label="Order on the same days each week" value={d.patterns.weekly} />
            <Stat label="Buy most at the start of the month" value={d.patterns.month_start} />
          </StatGrid>
          {d.profiles.length ? d.profiles.map((p) => (
            <Card key={p.business_type} title={<span className="flex flex-wrap items-center gap-2">{p.label}<Tag tone="cream">Estimate</Tag></span>}
              sub={`${p.businesses} ${p.businesses === 1 ? "business" : "businesses"} of this type · changed ${new Date(p.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}${p.updated_by_name ? ` by ${p.updated_by_name}` : ""}`}
              actions={<Button size="sm" variant="secondary" onClick={() => setEditing(editing === p.business_type ? null : p.business_type)}>{editing === p.business_type ? "Close" : "Edit"}</Button>}>
              {editing === p.business_type ? (
                <ProfileEditor p={p} store={store || d.store?.id || ""} onDone={() => setEditing(null)} />
              ) : (
                <ProfileView p={p} storeName={d.stores.find((s) => s.id === (store || d.store?.id))?.name ?? null} />
              )}
            </Card>
          )) : <EmptyState title="No profiles" />}
          <Card title="Changes">
            <SettingChanges setting="b2b_profiles" className="" />
          </Card>
        </>
      )}
    </div>
  );
}

function ProfileView({ p, storeName }: { p: B2bProfile; storeName: string | null }) {
  const found = new Map((p.found ?? []).map((f) => [f.n, f]));
  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-box bg-primary-dark p-3 text-on-primary">
        <p className="font-black">{p.hero_title}</p>
        {p.hero_line ? <p className="text-xs text-on-primary-muted">{p.hero_line}</p> : null}
        {p.hero_tiles.length ? <p className="mt-1 text-xs">Tiles: {p.hero_tiles.map((t) => t.label).join(" · ")}</p> : null}
      </div>
      <p><b>Chips:</b> {p.chips.map((c) => c.label).join(" · ") || "none"}</p>
      <p><b>Search hints:</b> {p.hints.map((h) => `“${h}”`).join(", ") || "none"}</p>
      <p><b>Bulk row:</b> {p.bulk_title} · <b>Popular row:</b> Popular with {"{area}"} {p.noun} this week.</p>
      <Table head={["Item", "Words it looks for", "Usual amount", storeName ? `At ${storeName} now` : "At the shop now"]}>
        {p.items.map((i, n) => {
          const f = found.get(n + 1);
          return (
            <tr key={`${i.label}-${n}`} className="border-b border-line-soft align-top last:border-0">
              <td className="px-2 py-2 font-semibold">{i.label}</td>
              <td className="px-2 py-2 text-xs">{i.words.join(", ")}</td>
              <td className="px-2 py-2 text-xs">{profileItemWords(i)}<ProfileItemReal businessType={p.business_type} n={n + 1} /></td>
              <td className="px-2 py-2 text-xs">{f ? `${f.name} ${f.unit_label} × ${f.quantity}` : <span className="text-muted">Not found at this shop</span>}</td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
const parts = (l: string) => l.split("|").map((x) => x.trim());

function ProfileEditor({ p, store, onDone }: { p: B2bProfile; store: string; onDone: () => void }) {
  const qc = useQueryClient();
  const start = profileForEdit(p);
  const [f, setF] = useState({
    label: start.label,
    noun: start.noun,
    hero_title: start.hero_title,
    hero_line: start.hero_line ?? "",
    hero_link: start.hero_link,
    bulk_title: start.bulk_title,
    hints: start.hints.join(", "),
    chips: start.chips.map((c) => `${c.label} | ${c.link}`).join("\n"),
    tiles: start.hero_tiles.map((t) => [t.label, t.link, t.image ?? ""].join(" | ")).join("\n"),
  });
  const [items, setItems] = useState<B2bProfileItem[]>(start.items);
  const [problems, setProblems] = useState<string[]>([]);
  const edit: () => B2bProfileEdit = () => ({
    label: f.label.trim(),
    noun: f.noun.trim(),
    hero_title: f.hero_title.trim(),
    hero_line: f.hero_line.trim() || null,
    hero_link: f.hero_link.trim(),
    bulk_title: f.bulk_title.trim(),
    hints: f.hints.split(",").map((h) => h.trim()).filter(Boolean),
    chips: lines(f.chips).map((l) => ({ label: parts(l)[0] ?? "", link: parts(l)[1] ?? "" })),
    hero_tiles: lines(f.tiles).map((l) => ({ label: parts(l)[0] ?? "", link: parts(l)[1] ?? "", image: parts(l)[2] || null })),
    items,
  });
  const save = useMutation({
    mutationFn: () => api.admin.saveProfile(p.business_type, edit()),
    onSuccess: (r: B2bHomeAdmin) => {
      qc.setQueryData(key(store), r);
      void qc.invalidateQueries({ queryKey: ["b2b-home-admin"] });
      onDone();
    },
    onError: (e) => setProblems(b2bHomeProblems(e)),
  });
  const set = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value }) });
  const setItem = (n: number, patch: Partial<B2bProfileItem>) => setItems(items.map((it, i) => (i === n ? { ...it, ...patch } : it)));
  const area = "w-full rounded-box border border-line bg-card px-3 py-2 text-sm";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type's name" maxLength={60} {...set("label")} />
        <Field label="What the rows call them (kitchens, bakeries, shops)" maxLength={30} {...set("noun")} />
        <Field label="Hero: title" maxLength={80} {...set("hero_title")} />
        <Field label="Hero: line" maxLength={120} {...set("hero_line")} />
        <Field label="Hero: Take a look opens (a Home link: /row/bulk, /search?q=…)" maxLength={200} {...set("hero_link")} />
        <Field label="Bulk row's title" maxLength={80} {...set("bulk_title")} />
        <Field label="Search hints (commas between, up to 8)" {...set("hints")} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold">Chips (one a line: words | link; up to 8)
          <textarea rows={5} className={area} {...set("chips")} />
        </label>
        <label className="block text-sm font-semibold">Hero tiles (one a line: words | link | category for the picture; up to 4)
          <textarea rows={5} className={area} {...set("tiles")} />
        </label>
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold">What it buys (up to 40 items; the first word found at the shop wins, then the biggest pack)</p>
        <Table head={["Item", "Words it looks for (commas between)", "Amount", "Unit", "Every (days)", ""]}>
          {items.map((it, n) => (
            <tr key={n} className="border-b border-line-soft align-top last:border-0">
              <td className="px-2 py-1"><Field aria-label={`Item ${n + 1}`} value={it.label} maxLength={60} onChange={(e) => setItem(n, { label: e.target.value })} /></td>
              <td className="px-2 py-1"><Field aria-label={`Item ${n + 1}: words`} value={it.words.join(", ")} onChange={(e) => setItem(n, { words: e.target.value.split(",").map((w) => w.trim()).filter(Boolean) })} /></td>
              <td className="px-2 py-1"><Field aria-label={`Item ${n + 1}: amount`} type="number" min={0.1} step={0.1} value={String(it.amount)} onChange={(e) => setItem(n, { amount: Number(e.target.value) })} /></td>
              <td className="px-2 py-1">
                <Select aria-label={`Item ${n + 1}: unit`} value={it.unit} onChange={(e) => setItem(n, { unit: e.target.value as B2bProfileItem["unit"] })}>
                  <option value="kg">kg</option>
                  <option value="L">L</option>
                  <option value="pcs">pieces</option>
                </Select>
              </td>
              <td className="px-2 py-1"><Field aria-label={`Item ${n + 1}: every how many days`} type="number" min={1} max={90} value={String(it.every_days)} onChange={(e) => setItem(n, { every_days: Number(e.target.value) })} /></td>
              <td className="px-2 py-1"><Button size="sm" variant="ghost" onClick={() => setItems(items.filter((_, i) => i !== n))}>Remove</Button></td>
            </tr>
          ))}
        </Table>
        <div className="mt-2">
          <Button size="sm" variant="secondary" disabled={items.length >= 40} onClick={() => setItems([...items, { label: "", words: [], amount: 1, unit: "kg", every_days: 7 }])}>Add an item</Button>
        </div>
      </div>
      {problems.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-danger-ink" role="alert">{problems.map((x) => <li key={x}>{x}</li>)}</ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button loading={save.isPending} onClick={() => { setProblems([]); save.mutate(); }}>Save</Button>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <span className="text-xs text-muted">Saving changes the Home of every business of this type that is still on the estimate, from its next visit.</span>
      </div>
    </div>
  );
}
