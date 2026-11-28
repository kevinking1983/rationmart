"use client";

import { formatBase, type BaseUnit, type LooseKind, type SizeGroup } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, PageHead } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Table } from "@/components/ui";
import { admin, describeSizeError, qk, sizes } from "@/lib/api";

const KEY = ["admin-size-groups"] as const;
const STARTING = ["admin-size-starting"] as const;
const UNIT: Record<BaseUnit, string> = { g: "g", ml: "ml", piece: "pcs", bunch: "bunches" };

/** One loose item: its leeway (the column you edit) and any store's own. */
function LeewayRow({ g, kind, stores, onError }: { g: SizeGroup; kind: LooseKind | undefined; stores: { id: string; name: string }[]; onError: (m: string | null) => void }) {
  const qc = useQueryClient();
  const [value, setValue] = useState<string | null>(null);
  const [store, setStore] = useState("");
  const [own, setOwn] = useState("");
  const save = useMutation({
    mutationFn: ({ storeId, leeway }: { storeId: string | null; leeway: number | null }) => sizes.setLeeway(g.id, storeId, leeway),
    onSuccess: () => { setValue(null); setStore(""); setOwn(""); onError(null); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => onError(describeSizeError(e)),
  });
  const unit = UNIT[g.base_unit ?? "g"];
  const owns = (g.basin ?? []).filter((b) => b.own_leeway !== null);
  return (
    <tr>
      <td className="px-3 py-2 font-medium">{g.name}<span className="block text-xs text-muted">{g.sizes.filter((s) => s.is_active).map((s) => s.unit_label).join(", ")}</span></td>
      <td className="px-3 py-2 text-muted">{kind?.label ?? "—"}{kind ? <span className="block text-xs">starts at {formatBase(kind.leeway, g.base_unit)}</span> : null}</td>
      <td className="px-3 py-2">
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (value !== null) save.mutate({ storeId: null, leeway: value === "" ? null : Number(value) }); }}>
          <input aria-label={`Leeway for ${g.name} in ${unit}`} value={value ?? (g.leeway === null ? "" : String(g.leeway))} placeholder="not set" inputMode="numeric"
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} className="h-8 w-24 rounded border border-line bg-card px-2 text-right text-sm" />
          <span className="text-xs text-muted">{unit}</span>
          {value !== null ? <Button type="submit" size="sm" loading={save.isPending && save.variables?.storeId === null}>Save</Button> : null}
        </form>
      </td>
      <td className="px-3 py-2 text-xs">
        {owns.map((b) => (
          <span key={b.store_id} className="mr-2 inline-flex items-center gap-1 rounded-full bg-sunken px-2 py-0.5">
            {b.store}: {formatBase(b.own_leeway ?? 0, g.base_unit)}
            <button type="button" aria-label={`Remove ${b.store}'s own leeway`} onClick={() => save.mutate({ storeId: b.store_id, leeway: null })}>✕</button>
          </span>
        ))}
        <form className="mt-1 flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (store && own !== "") save.mutate({ storeId: store, leeway: Number(own) }); }}>
          <select aria-label="Store" value={store} onChange={(e) => setStore(e.target.value)} className="h-8 rounded border border-line bg-card px-1 text-xs">
            <option value="">A store&apos;s own…</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {store ? <>
            <input aria-label={`Leeway at the store in ${unit}`} value={own} onChange={(e) => setOwn(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="h-8 w-20 rounded border border-line bg-card px-2 text-right text-xs" />
            <span className="text-muted">{unit}</span>
            <Button type="submit" size="sm">Save</Button>
          </> : null}
        </form>
      </td>
    </tr>
  );
}

/** The starting numbers by kind: what "Fill starting sizes and leeway" uses. */
function KindRow({ k, onError }: { k: LooseKind; onError: (m: string | null) => void }) {
  const qc = useQueryClient();
  const [list, setList] = useState<string | null>(null);
  const [leeway, setLeeway] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => sizes.setLooseKind(k.kind, (list ?? k.sizes.join(", ")).split(",").map((x) => x.trim()).filter(Boolean), Number(leeway ?? k.leeway)),
    onSuccess: () => { setList(null); setLeeway(null); onError(null); void qc.invalidateQueries({ queryKey: STARTING }); },
    onError: (e) => onError(describeSizeError(e)),
  });
  return (
    <tr>
      <td className="px-3 py-2">{k.label}</td>
      <td className="px-3 py-2"><input aria-label={`Starting sizes for ${k.label}`} value={list ?? k.sizes.join(", ")} onChange={(e) => setList(e.target.value)} placeholder="none" className="h-8 w-64 rounded border border-line bg-card px-2 text-sm" /></td>
      <td className="px-3 py-2"><input aria-label={`Starting leeway for ${k.label}`} value={leeway ?? String(k.leeway)} onChange={(e) => setLeeway(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="h-8 w-20 rounded border border-line bg-card px-2 text-right text-sm" /> <span className="text-xs text-muted">{UNIT[k.base_unit]}</span></td>
      <td className="px-3 py-2 text-right">{list !== null || leeway !== null ? <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button> : null}</td>
    </tr>
  );
}

export default function LeewayPage() {
  const groups = useQuery({ queryKey: KEY, queryFn: sizes.groups });
  const starting = useQuery({ queryKey: STARTING, queryFn: sizes.starting });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState("");
  const [q, setQ] = useState("");
  const kinds = starting.data?.kinds ?? [];
  const loose = (groups.data ?? []).filter((g) => g.kind === "loose" && (!kindFilter || g.loose_kind === kindFilter) && g.name.toLowerCase().includes(q.trim().toLowerCase()));
  const locations = (stores.data ?? []).filter((s) => s.kind !== "retailer").map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Products", href: "/products" }]} title="Loose stock leeway" sub={<p>
        Each loose item sells all its sizes from one basin count per store. Orders stop when the basin holds no more than the leeway, the bit lost to spillage while pouring.
        It is a fixed setting you control (not AI), in grams, millilitres, pieces or bunches. A store can have its own. The sizes themselves are on <Link href="/products/sizes" className="font-semibold text-primary-ink underline">Sizes</Link>.
      </p>} />
      {error ? <p className="rounded-box border border-danger bg-danger-tint px-4 py-3 text-sm text-danger-ink">{error}</p> : null}
      <div className="flex flex-wrap items-end gap-3">
        <Select label="Kind" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
          <option value="">All kinds</option>
          {kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </Select>
        <Field label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Item name" />
      </div>
      {groups.isLoading ? <Spinner /> : loose.length ? (
        <Card title={`Loose items (${loose.length})`}><Table head={["Loose item", "Kind", "Leeway", "Stores with their own"]}>
          {loose.map((g) => <LeewayRow key={g.id} g={g} kind={kinds.find((k) => k.kind === g.loose_kind)} stores={locations} onError={setError} />)}
        </Table></Card>
      ) : (groups.data ?? []).some((g) => g.kind === "loose") ? <EmptyState title="No loose item matches" hint="Choose another kind or clear the search." /> : <EmptyState title="No loose items yet" hint={<>Make them on Sizes (Find groups, or Make a loose group).</>} />}
      <Card title="Starting numbers by kind">
        <p className="mb-2 text-sm text-muted">Used by &ldquo;Fill starting sizes and leeway&rdquo; on Sizes: sizes a loose item lacks are added, and a leeway not set yet is filled. What you set by hand stays.</p>
        <Table head={["Kind", "Starting sizes (comma separated)", "Leeway", ""]}>
          {kinds.map((k) => <KindRow key={k.kind} k={k} onError={setError} />)}
        </Table>
      </Card>
    </div>
  );
}
