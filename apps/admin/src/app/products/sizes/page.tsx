"use client";

import { SIZE_STATUS_LABEL, formatBase, type LooseKind, type ProductRow, type SizeGroup } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { SettingChanges } from "@/components/setting-changes";
import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead, Tabs } from "@/components/page-head";
import { Badge, Button, Card, Field, Select, Spinner, Table, rupees, toPaise } from "@/components/ui";
import { describeSizeError, qk, sizes } from "@/lib/api";

const KEY = ["admin-size-groups"] as const;
const STARTING = ["admin-size-starting"] as const;
type Filter = "proposed" | "loose" | "branded" | "split" | "all";
const FILTERS: [Filter, string][] = [["proposed", "Waiting for OK"], ["loose", "Loose"], ["branded", "Branded"], ["split", "Split"], ["all", "All"]];

const statusTone = (s: SizeGroup["status"]) => (s === "proposed" ? "pending" : s === "ok" ? "approved" : "closed");

/** One group: its sizes, and what the owner can do with them. */
function GroupCard({ g, kinds, branded, onError }: { g: SizeGroup; kinds: LooseKind[]; branded: SizeGroup[]; onError: (m: string | null) => void }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const done = () => { onError(null); void qc.invalidateQueries({ queryKey: KEY }); void qc.invalidateQueries({ queryKey: qk.products }); };
  const fail = (e: unknown) => onError(describeSizeError(e));
  const [source, setSource] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [price, setPrice] = useState("");
  const [mrp, setMrp] = useState("");
  const update = useMutation({ mutationFn: (patch: Parameters<typeof sizes.update>[1]) => sizes.update(g.id, patch), onSuccess: () => { setSource(null); setName(null); done(); }, onError: fail });
  const decide = useMutation({ mutationFn: (d: "ok" | "split") => sizes.decide(g.id, d), onSuccess: done, onError: fail });
  const add = useMutation({
    mutationFn: () => sizes.add(g.id, label.trim(), price ? toPaise(price) : null, mrp ? toPaise(mrp) : price ? toPaise(price) : null),
    onSuccess: () => { setLabel(""); setPrice(""); setMrp(""); done(); },
    onError: fail,
  });
  const remove = useMutation({ mutationFn: (id: string) => sizes.remove(id), onSuccess: done, onError: fail });
  const move = useMutation({ mutationFn: ({ id, to }: { id: string; to: string | null }) => sizes.move(id, to), onSuccess: done, onError: fail });
  const fill = useMutation({ mutationFn: () => sizes.fillStarting(g.id), onSuccess: done, onError: fail });
  const loose = g.kind === "loose";
  const active = g.sizes.filter((s) => s.is_active);
  const kind = kinds.find((k) => k.kind === g.loose_kind);

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        {name === null ? <h2 className="text-lg font-black">{g.name}</h2> : (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); update.mutate({ name }); }}>
            <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" size="sm" loading={update.isPending}>Save</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setName(null)}>Cancel</Button>
          </form>
        )}
        <Badge value={statusTone(g.status)} label={SIZE_STATUS_LABEL[g.status]} />
        <Badge value={loose ? "open" : "closed"} label={loose ? "Loose: one basin" : "Branded: own stock per size"} />
        {g.brand ? <span className="text-sm text-muted">{g.brand}</span> : null}
        {g.status !== "split" && name === null ? <button type="button" className="text-xs text-primary-ink underline" onClick={() => setName(g.name)}>Rename</button> : null}
        {g.status === "proposed" ? (
          <span className="ml-auto flex gap-2">
            <Button size="sm" loading={decide.isPending && decide.variables === "ok"} onClick={() => decide.mutate("ok")}>OK</Button>
            <Button size="sm" variant="secondary" loading={decide.isPending && decide.variables === "split"} onClick={async () => { if (await ask.confirm({ title: `Split ${g.name}?`, body: "Its sizes become separate products again and it is not proposed again.", confirmLabel: "Split" })) decide.mutate("split"); }}>Split</Button>
          </span>
        ) : null}
      </div>

      {g.status === "split" ? (
        <p className="mt-2 text-sm text-muted">Split {g.decided_at ? new Date(g.decided_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : ""}{g.decided_by ? ` by ${g.decided_by}` : ""}: {g.split_members} products are separate again.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
            {source === null ? (
              <span>
                <span className="text-muted">Source: </span>
                {g.source_url ? <a href={g.source_url} target="_blank" rel="noreferrer" className="text-primary-ink underline">{g.source_url.replace(/^https?:\/\//, "").slice(0, 60)}</a> : <span className="text-muted">none yet</span>}
                <button type="button" className="ml-2 text-xs text-primary-ink underline" onClick={() => setSource(g.source_url ?? "")}>Edit</button>
              </span>
            ) : (
              <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); update.mutate({ source_url: source.trim() || null }); }}>
                <Field label="Source link (the brand's or product's page)" value={source} onChange={(e) => setSource(e.target.value)} placeholder="https://" className="w-80" />
                <Button type="submit" size="sm" loading={update.isPending}>Save</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSource(null)}>Cancel</Button>
              </form>
            )}
            <Select label="Card shows" value={g.default_product_id ?? ""} onChange={(e) => update.mutate({ default_product_id: e.target.value })}>
              {active.map((s) => <option key={s.id} value={s.id}>{s.unit_label}</option>)}
            </Select>
            {loose ? (
              <Select label="Kind" value={g.loose_kind ?? ""} onChange={(e) => update.mutate({ loose_kind: e.target.value })}>
                {kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
              </Select>
            ) : null}
          </div>

          <Table className="mt-3" head={["Size", "Item ID", "Price", "MRP", ""]}>
              {g.sizes.map((s) => (
                <tr key={s.id} className={s.is_active ? "" : "text-muted"}>
                  <td className="px-2 py-1.5">{s.unit_label}{s.id === g.default_product_id ? <span className="ml-1 text-xs text-muted">(on the card)</span> : null}{s.is_active ? "" : " · off sale (add the size again to bring it back)"}</td>
                  <td className="px-2 font-mono text-xs text-muted">{s.item_code}</td>
                  <td className="px-2">₹{rupees(s.price)}</td>
                  <td className="px-2">₹{rupees(s.mrp)}</td>
                  <td className="px-2 text-right">
                    {loose && s.is_active ? <button type="button" className="text-xs text-danger-ink underline" onClick={async () => { if (await ask.confirm({ title: `Take ${s.unit_label} off sale?`, body: "Its item stays for old orders. Add the size again to bring it back.", confirmLabel: "Remove", danger: true })) remove.mutate(s.id); }}>Remove</button> : null}
                    {!loose ? (
                      <select aria-label={`Move ${s.unit_label}`} className="h-8 rounded border border-line bg-card px-1 text-xs" value="" onChange={(e) => move.mutate({ id: s.id, to: e.target.value === "own" ? null : e.target.value })}>
                        <option value="">Move…</option>
                        <option value="own">Its own product</option>
                        {branded.filter((o) => o.id !== g.id).map((o) => <option key={o.id} value={o.id}>{o.name}{o.brand ? ` (${o.brand})` : ""}</option>)}
                      </select>
                    ) : null}
                  </td>
                </tr>
              ))}
          </Table>

          {loose ? (
            <>
              <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (label.trim()) add.mutate(); }}>
                <Field label={`New size (e.g. ${g.base_unit === "piece" ? "6 pcs, 1 dozen" : g.base_unit === "bunch" ? "2 bunches" : g.base_unit === "ml" ? "500 ml, 1 L" : "250 g, 2 kg"})`} value={label} onChange={(e) => setLabel(e.target.value)} className="w-48" />
                <Field label="Price ₹ (empty: per gram from the card's size)" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" className="w-56" />
                <Field label="MRP ₹ (optional)" value={mrp} onChange={(e) => setMrp(e.target.value)} inputMode="decimal" className="w-32" />
                <Button type="submit" size="sm" loading={add.isPending}>Add size</Button>
                {kind?.sizes.length ? <Button type="button" size="sm" variant="secondary" loading={fill.isPending} onClick={() => fill.mutate()}>Fill starting sizes ({kind.sizes.join(", ")})</Button> : null}
              </form>
              <p className="mt-3 text-xs text-muted">
                Basin ({g.base_unit === "g" ? "kg" : g.base_unit === "ml" ? "litres" : g.base_unit === "bunch" ? "bunches" : "pieces"}), leeway {formatBase(g.leeway ?? 0, g.base_unit)}{g.leeway === null ? " (not set yet)" : ""}
                {" · "}<Link href="/products/leeway" className="text-primary-ink underline">Loose stock leeway</Link>
              </p>
              {g.basin?.length ? (
                <ul className="mt-1 grid gap-x-6 text-xs text-muted sm:grid-cols-2">
                  {g.basin.map((b) => (
                    <li key={b.store_id}>{b.store}: {formatBase(b.quantity, g.base_unit)} in the basin{b.reserved ? `, ${formatBase(b.reserved, g.base_unit)} held for orders` : ""}{b.own_leeway !== null ? `, own leeway ${formatBase(b.own_leeway, g.base_unit)}` : ""}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Card>
  );
}

/** A loose group by hand: products of one item that are weighed from one basin (the owner's loose list). */
function MakeLoose({ kinds, onError }: { kinds: LooseKind[]; onError: (m: string | null) => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<ProductRow[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("");
  const make = useMutation({
    mutationFn: () => sizes.makeLoose(name.trim() || picked[0].name.replace(/\s*\(loose\)\s*/i, " ").trim(), picked.map((p) => p.id), kind || null),
    onSuccess: () => { setPicked([]); setName(""); setKind(""); onError(null); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => onError(describeSizeError(e)),
  });
  return (
    <Card title="Make a loose group">
      <p className="mb-2 text-sm text-muted">Choose the products of one loose item (for example its 500 g and 1 kg packs). Their stock moves into one basin at every store, in grams (or millilitres, pieces, bunches), and each becomes a size of it.</p>
      <div className="grid gap-3 md:grid-cols-3">
        <ProductPicker label="Add a product" onPick={(p) => setPicked((x) => (x.some((y) => y.id === p.id) ? x : [...x, p]))} exclude={picked.map((p) => p.id)} />
        <Field label="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} placeholder={picked[0]?.name ?? "e.g. Toor Dal"} />
        <Select label="Kind (optional)" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Work it out from the name</option>
          {kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </Select>
      </div>
      {picked.length ? (
        <ul className="mt-2 flex flex-wrap gap-2 text-sm">
          {picked.map((p) => <li key={p.id} className="rounded-full bg-sunken px-3 py-1">{p.name} · {p.unit_label} <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPicked((x) => x.filter((y) => y.id !== p.id))}>✕</button></li>)}
        </ul>
      ) : null}
      <Button className="mt-3" disabled={!picked.length} loading={make.isPending} onClick={() => make.mutate()}>Make loose group</Button>
    </Card>
  );
}

export default function SizesPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const groups = useQuery({ queryKey: KEY, queryFn: sizes.groups });
  const starting = useQuery({ queryKey: STARTING, queryFn: sizes.starting });
  const [filter, setFilter] = useState<Filter>("proposed");
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [few, setFew] = useState<string | null>(null);
  const [finding, setFinding] = useState<string | null>(null);
  const stepsDone = useRef(0);
  const refresh = () => { void qc.invalidateQueries({ queryKey: KEY }); void qc.invalidateQueries({ queryKey: qk.products }); };
  // With thousands of products Find groups runs in steps of a few seconds (0107); the page shows how far it is.
  const propose = useMutation({
    mutationFn: () => {
      setNote(null);
      setError(null);
      setFinding("Finding groups…");
      stepsDone.current = 0;
      return sizes.propose((p) => { stepsDone.current++; setFinding(p.loose_left
        ? `Finding groups… ${p.loose_groups} loose groups made so far, ${p.loose_left} loose items to go. Please keep this page open.`
        : `Finding groups… ${p.loose_groups} loose groups made. Now the branded ones. Please keep this page open.`); });
    },
    onSuccess: (r) => { setNote(`${r.loose_groups} loose groups made (${r.loose_products} products moved into basins), ${r.branded_proposed} branded groups waiting for your OK.`); setError(null); },
    onError: (e) => setError(stepsDone.current ? `${describeSizeError(e)} The groups made before it stopped are saved: press Find groups again to carry on.` : describeSizeError(e)),
    onSettled: () => { setFinding(null); refresh(); },
  });
  const fill = useMutation({
    mutationFn: () => sizes.fillStarting(null),
    onSuccess: (r) => { setNote(`${r.sizes_added} sizes added, ${r.leeways_set} leeways set.`); setError(null); refresh(); },
    onError: (e) => setError(describeSizeError(e)),
  });
  const saveFew = useMutation({
    mutationFn: () => sizes.setFewLeftAt(Number(few)),
    onSuccess: () => { setFew(null); void qc.invalidateQueries({ queryKey: STARTING }); },
    onError: (e) => setError(describeSizeError(e)),
  });
  const all = useMemo(() => groups.data ?? [], [groups.data]);
  const shown = all.filter((g) =>
    (filter === "all" || (filter === "proposed" ? g.status === "proposed" : filter === "split" ? g.status === "split" : g.kind === filter && g.status !== "split"))
    && `${g.name} ${g.brand ?? ""} ${g.sizes.map((s) => s.item_code ?? "").join(" ")}`.toLowerCase().includes(q.trim().toLowerCase()));
  const branded = all.filter((g) => g.kind === "branded" && g.status !== "split");
  const count = (f: Filter) => all.filter((g) => (f === "all" ? true : f === "proposed" ? g.status === "proposed" : f === "split" ? g.status === "split" : g.kind === f && g.status !== "split")).length;
  const kinds = starting.data?.kinds ?? [];

  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Products", href: "/products" }]} title="Sizes" actions={<>
        <Button variant="secondary" loading={propose.isPending} onClick={async () => { if (await ask.confirm({ title: "Find groups among products without one?", body: "Loose items become live at once (their stock moves into a basin at every store, with stock lines); branded ones wait for your OK.", confirmLabel: "Find groups" })) propose.mutate(); }}>Find groups</Button>
        <Button variant="secondary" loading={fill.isPending} onClick={async () => { if (await ask.confirm({ title: "Fill starting sizes and leeway?", body: "Adds the starting sizes by kind to every loose group, and fills each leeway not set yet. Sizes and leeways already there stay.", confirmLabel: "Fill them" })) fill.mutate(); }}>Fill starting sizes and leeway</Button>
      </>} sub={<p>
        One product with its sizes. Customers see one card with the default size and &ldquo;from ₹&rdquo; the lowest price, and choose the size when they add it.
        Loose items sell every size from one basin count per store (in grams, millilitres, pieces or bunches), keeping the <Link href="/products/leeway" className="font-semibold text-primary-ink underline">leeway</Link> back.
        Branded pack sizes keep their own stock; a branded group reaches customers only after you press OK. Check each against the brand&apos;s page and keep the link as its source.
      </p>} />
      {finding ? <p aria-live="polite" className="flex items-center gap-2 rounded-box border border-line bg-sunken px-4 py-3 text-sm"><Spinner />{finding}</p> : null}
      {note ? <p className="rounded-box border border-mint-ink bg-mint px-4 py-3 text-sm">{note}</p> : null}
      {error ? <p className="rounded-box border border-danger bg-danger-tint px-4 py-3 text-sm text-danger-ink">{error}</p> : null}

      <div className="flex flex-wrap items-end gap-2">
        <Tabs label="Groups" value={filter} onChange={setFilter} tabs={FILTERS.map(([f, label]) => ({ value: f, label, count: count(f) }))} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, brand or item ID" aria-label="Search groups" className="ml-auto h-10 rounded-btn border border-line bg-card px-3 text-sm" />
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); saveFew.mutate(); }}>
          <Field label="“Few left” at" title="Size cards say Few left, and product cards say how many are left, at this number or fewer." value={few ?? String(starting.data?.few_left_at ?? "")} onChange={(e) => setFew(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="w-24" />
          {few !== null ? <Button type="submit" size="sm" loading={saveFew.isPending}>Save</Button> : null}
        </form>
      </div>
      <SettingChanges setting="sizes" className="" />

      {groups.isLoading ? <Spinner /> : shown.length ? (
        <div className="space-y-3">{shown.map((g) => <GroupCard key={g.id} g={g} kinds={kinds} branded={branded} onError={setError} />)}</div>
      ) : all.length ? <EmptyState title="No groups here" hint={<>Choose another filter above.</>} /> : <EmptyState title="No groups yet" hint={<>Press Find groups to start from the catalogue.</>} />}

      <MakeLoose kinds={kinds} onError={setError} />
    </div>
  );
}
