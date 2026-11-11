"use client";

import { DEFAULT_LIST_SECTION_LABEL, DEFAULT_LIST_SLOT_LABEL, type DefaultListAction, type DefaultListSection, type DefaultListSlot, type DefaultListSource, type DefaultListSummary, type ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Button, Card, Field, Select, Spinner, fmtDate, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, defaultLists, describeError, qk } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { isAdmin, useAuth } from "@/stores/auth";

const SECTIONS: DefaultListSection[] = ["dark_store", "godown", "retailer"];
const SLOTS: DefaultListSlot[] = ["active", "backup"];
const listKey = (section: DefaultListSection, slot: DefaultListSlot) => `${section}:${slot}`;
const listName = (section: DefaultListSection, slot: DefaultListSlot) => `${DEFAULT_LIST_SECTION_LABEL[section]} · ${DEFAULT_LIST_SLOT_LABEL[slot]}`;

type SourceKind = DefaultListSource["source"];
type Show = "all" | "offered" | "not_offered" | "own_price" | "ration_price" | "inactive";
const SHOW_LABEL: Record<Show, string> = { all: "All", offered: "Offered", not_offered: "Not offered", own_price: "List price", ration_price: "RATION price", inactive: "Inactive in catalogue" };

/** Replaces the chosen list with a copy: the section's locations, one location, another list, the catalogue, or nothing. */
function FillList({ section, slot, following, onDone }: { section: DefaultListSection; slot: DefaultListSlot; following: number; onDone: (message: string) => void }) {
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const [source, setSource] = useState<SourceKind>("locations");
  const [storeId, setStoreId] = useState("");
  const [other, setOther] = useState(listKey(section, slot === "active" ? "backup" : "active"));
  const [error, setError] = useState<string | null>(null);
  const sectionStores = (stores.data ?? []).filter((s) => s.kind === section);
  const run = useMutation({
    mutationFn: (from: DefaultListSource) => defaultLists.replace(section, slot, from),
    onSuccess: (n) => { setError(null); onDone(`${listName(section, slot)} now has ${n} product${n === 1 ? "" : "s"}.`); },
    onError: (e) => setError(describeError(e)),
  });
  const go = (from: DefaultListSource, what: string) => {
    if (confirm(`Replace every product on ${listName(section, slot)} with ${what}? What is on the list now is lost${slot === "active" ? " (save it as the backup first if you may want it back)" : ""}. ${following ? `The ${following} store${following === 1 ? "" : "s"} following it take the differences at once; products taken off stop being offered there.` : "Locations' own listings do not change."}`)) run.mutate(from);
  };
  const submit = () => {
    if (source === "locations") return go({ source }, `the current listings of every ${KIND_LABEL[section]} location`);
    if (source === "location") {
      const s = (stores.data ?? []).find((x) => x.id === storeId);
      if (!s) return setError("Choose a location");
      return go({ source, storeId: s.id }, `${s.name}'s listing`);
    }
    if (source === "list") {
      const [sec, sl] = other.split(":") as [DefaultListSection, DefaultListSlot];
      if (sec === section && sl === slot) return setError("Choose a different list");
      return go({ source, section: sec, slot: sl }, `a copy of ${listName(sec, sl)}`);
    }
    if (source === "catalogue") return go({ source }, "every active RATION catalogue product");
    return go({ source: "empty" }, "nothing (an empty list)");
  };
  const other1 = slot === "active" ? "backup" : "active";
  return (
    <Card title="Fill this list">
      <div className="mb-3 flex flex-wrap gap-2">
        {slot === "active" ? (
          <Button size="sm" variant="secondary" loading={run.isPending} onClick={() => go({ source: "list", section, slot: "backup" }, `a copy of the backup list`)}>Restore from the backup list</Button>
        ) : (
          <Button size="sm" variant="secondary" loading={run.isPending} onClick={() => go({ source: "list", section, slot: "active" }, `a copy of the active list`)}>Save the active list here</Button>
        )}
        <Button size="sm" variant="secondary" loading={run.isPending} onClick={() => go({ source: "locations" }, `the current listings of every ${KIND_LABEL[section]} location`)}>Copy the current listings</Button>
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <Select label="Or copy from" value={source} onChange={(e) => { setSource(e.target.value as SourceKind); setError(null); }}>
          <option value="locations">Current listings of this section&apos;s locations</option>
          <option value="location">One location&apos;s listing</option>
          <option value="list">Another default list</option>
          <option value="catalogue">The whole RATION catalogue</option>
          <option value="empty">Nothing (empty the list)</option>
        </Select>
        {source === "location" ? (
          <Select label="Location" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">Choose…</option>
            {SECTIONS.map((kind) => (
              <optgroup key={kind} label={KIND_LABEL[kind]}>
                {(stores.data ?? []).filter((s) => s.kind === kind).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
              </optgroup>
            ))}
          </Select>
        ) : source === "list" ? (
          <Select label="List" value={other} onChange={(e) => setOther(e.target.value)}>
            {SECTIONS.map((sec) => (
              <optgroup key={sec} label={DEFAULT_LIST_SECTION_LABEL[sec]}>
                {SLOTS.map((sl) => <option key={sl} value={listKey(sec, sl)} disabled={sec === section && sl === slot}>{listName(sec, sl)}</option>)}
              </optgroup>
            ))}
          </Select>
        ) : <span />}
        <Button loading={run.isPending} onClick={submit}>Replace this list</Button>
      </div>
      <p className="mt-2 text-xs text-muted">
        Current listings: every RATION product any {KIND_LABEL[section]} location has ({sectionStores.length} location{sectionStores.length === 1 ? "" : "s"}), offered when one offers it,
        at the price they all agree on, else RATION&apos;s price. Shops&apos; own items are never copied. The {DEFAULT_LIST_SLOT_LABEL[other1].toLowerCase()} list is your safety copy.
      </p>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </Card>
  );
}

/** Search the RATION catalogue and add products to the list. */
function AddToList({ onAdd, have, pending }: { onAdd: (ids: string[]) => void; have: Set<string>; pending: boolean }) {
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list });
  const [search, setSearch] = useState("");
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? (products.data ?? []).filter((p) => p.is_active && !p.owner_store_id && !have.has(p.id) && p.name.toLowerCase().includes(q)).slice(0, 20) : [];
  }, [products.data, search, have]);
  return (
    <div className="relative max-w-md">
      <Field label="Add a product" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={products.isLoading ? "Loading the catalogue…" : "Search the RATION catalogue by name"} />
      {matches.length ? (
        <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
          {matches.map((p) => (
            <li key={p.id}>
              <button type="button" disabled={pending} onClick={() => { onAdd([p.id]); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-primary-tint">
                {p.name} <span className="text-muted">· {p.unit_label} · MRP ₹{rupees(p.mrp)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : search.trim() && !products.isLoading ? <p className="mt-1 text-xs text-muted">No catalogue products match, or they are on the list already.</p> : null}
    </div>
  );
}

/**
 * Admins: the six default lists, an active and a backup list for each section. Every dark store and
 * godown follows its section's active list (changes here reach it at once) until it is customised;
 * a new location starts from the active list (a new shop gets the whole catalogue while its list is
 * empty). Shops never follow. The backup list is a safety copy to restore from.
 */
export default function DefaultListsPage() {
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const lists = useQuery({ queryKey: ["default-lists"], queryFn: defaultLists.lists, enabled: adminUser });
  const [picked, setPicked] = useState(listKey("dark_store", "active"));
  const [section, slot] = picked.split(":") as [DefaultListSection, DefaultListSlot];
  const items = useQuery({ queryKey: ["default-list-items", picked], queryFn: () => defaultLists.items(section, slot), enabled: adminUser });
  const products = useQuery({ queryKey: qk.products, queryFn: admin.products.list, enabled: adminUser });
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [price, setPrice] = useState("");
  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["default-lists"] });
    void qc.invalidateQueries({ queryKey: ["default-list-items"] });
  };

  const byId = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  // Department › category › sub category of each product (RATION's tree).
  const tree = useQuery({ queryKey: ["ration-categories"], queryFn: admin.categories.list, staleTime: 5 * 60_000 });
  const [dept, setDept] = useState("");
  const [cat, setCat] = useState("");
  const [sub, setSub] = useState("");
  const pathOf = useMemo(() => {
    const byCat = new Map((tree.data ?? []).map((c) => [c.id, c]));
    return (id: string | null | undefined) => {
      const path: { id: string; name: string }[] = [];
      for (let c = id ? byCat.get(id) : undefined; c && path.length < 4; c = c.parent_id ? byCat.get(c.parent_id) : undefined) path.unshift(c);
      return path;
    };
  }, [tree.data]);
  const levelOptions = (parent: string, level: number) =>
    (tree.data ?? []).filter((c) => (level === 0 ? !c.parent_id : parent ? c.parent_id === parent : false)).sort((a, b) => a.name.localeCompare(b.name));
  const rows = useMemo(
    () => (items.data ?? []).map((i) => ({ ...i, product: byId.get(i.product_id) })).filter((r): r is typeof r & { product: ProductRow } => !!r.product).sort((a, b) => a.product.name.localeCompare(b.product.name)),
    [items.data, byId],
  );
  const have = useMemo(() => new Set(rows.map((r) => r.product_id)), [rows]);
  const matchesShow = (r: (typeof rows)[number], s: Show) => {
    switch (s) {
      case "offered": return r.listed;
      case "not_offered": return !r.listed;
      case "own_price": return r.price_override !== null;
      case "ration_price": return r.price_override === null;
      case "inactive": return !r.product.is_active;
      default: return true;
    }
  };
  const filtered = rows.filter((r) => {
    if (search.trim() && !r.product.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    const path = pathOf(r.product.category_id);
    if (dept && path[0]?.id !== dept) return false;
    if (cat && path[1]?.id !== cat) return false;
    if (sub && path[2]?.id !== sub) return false;
    return matchesShow(r, show);
  });
  const PAGE = 50;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const pageRows = filtered.slice(current * PAGE, (current + 1) * PAGE);
  const selectedIds = [...selected].filter((id) => have.has(id));
  const pageAllSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.product_id));

  const change = useMutation({
    mutationFn: ({ ids, action, value }: { ids: string[]; action: DefaultListAction; value?: number | null }) => defaultLists.update(section, slot, ids, action, value),
    onSuccess: (r, v) => {
      const verb = { add: "added", remove: "removed", offer: "now offered", stop: "no longer offered", price: "repriced" }[v.action];
      setMessage({ text: `${r.changed} product${r.changed === 1 ? "" : "s"} ${verb}${r.skipped ? `; ${r.skipped} unchanged${v.action === "price" ? " (already that price, or the price is above their MRP)" : ""}` : ""}.`, tone: "success" });
      if (v.action === "remove") setSelected(new Set());
      refresh();
    },
    onError: (e) => setMessage({ text: describeError(e), tone: "danger" }),
  });
  const applyPrice = () => {
    if (price.trim() === "") return change.mutate({ ids: selectedIds, action: "price", value: null });
    const paise = toPaise(price);
    if (!(paise > 0)) return setMessage({ text: "Enter a price in rupees, or leave it empty for RATION's price.", tone: "danger" });
    change.mutate({ ids: selectedIds, action: "price", value: paise });
  };
  const download = () => {
    downloadCsv(`default-list-${section}-${slot}.csv`, [
      ["product_id", "name", "unit", "department", "category", "sub_category", "mrp", "ration_price", "list_price", "offered", "active_in_catalogue"],
      ...rows.map((r) => {
        const path = pathOf(r.product.category_id);
        return [r.product_id, r.product.name, r.product.unit_label, path[0]?.name ?? "", path[1]?.name ?? "", path[2]?.name ?? "", rupees(r.product.mrp), rupees(r.product.price), r.price_override === null ? "" : rupees(r.price_override), r.listed ? "yes" : "no", r.product.is_active ? "yes" : "no"];
      }),
    ]);
  };

  if (!adminUser) return <p className="text-muted">Only admins can change the default lists.</p>;
  if (lists.isLoading) return <Spinner />;
  const summary = (sec: DefaultListSection, sl: DefaultListSlot): DefaultListSummary | undefined => (lists.data ?? []).find((l) => l.section === sec && l.slot === sl);
  const now = summary(section, slot);
  const reaches = now?.following ?? 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Default lists</h1>
          <p className="text-sm text-muted">
            Every dark store and godown <strong>follows</strong> its section&apos;s <strong>active</strong> list: what you change on it here reaches those stores at once
            (products they get with no stock wait, not offered, until their first stock comes in). A store becomes <strong>Customised</strong> when an admin offers, stops or prices an item
            there differently; it then reviews list changes on its Inventory page, or follows the list again. B2B shops never follow: a new shop starts from its list (the whole
            RATION catalogue while that list is empty) and its owner keeps its own listing. The <strong>backup</strong> list is a safety copy you can restore from.
          </p>
        </div>
        <Select label="List" value={picked} onChange={(e) => { setPicked(e.target.value); setSelected(new Set()); setPage(0); setMessage(null); }}>
          {SECTIONS.map((sec) => (
            <optgroup key={sec} label={DEFAULT_LIST_SECTION_LABEL[sec]}>
              {SLOTS.map((sl) => <option key={sl} value={listKey(sec, sl)}>{listName(sec, sl)} ({summary(sec, sl)?.products ?? 0})</option>)}
            </optgroup>
          ))}
        </Select>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {SECTIONS.map((sec) => (
          <div key={sec} className="rounded-card border border-border bg-surface p-3">
            <p className="text-sm font-semibold">{DEFAULT_LIST_SECTION_LABEL[sec]}</p>
            {SLOTS.map((sl) => {
              const s = summary(sec, sl);
              const on = picked === listKey(sec, sl);
              return (
                <button key={sl} type="button" onClick={() => { setPicked(listKey(sec, sl)); setSelected(new Set()); setPage(0); setMessage(null); }}
                  className={`mt-1 block w-full rounded-lg px-2 py-1 text-left text-sm ${on ? "bg-primary-tint font-semibold" : "hover:bg-primary-tint"}`}>
                  {DEFAULT_LIST_SLOT_LABEL[sl]}: {s?.products ?? 0} products{s && s.products !== s.offered ? ` (${s.offered} offered)` : ""}
                  {sl === "active" && s?.following !== null && s?.following !== undefined ? <span className="block text-xs text-muted">{s.following} store{s.following === 1 ? "" : "s"} following{s.customised ? `, ${s.customised} customised` : ""}</span> : null}
                  {sl === "active" && !s?.products ? <span className="block text-xs text-muted">{sec === "retailer" ? "Empty: new shops get the whole catalogue" : "Empty: following stores get nothing from it"}</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <h2 className="text-lg font-semibold">{listName(section, slot)}</h2>
      {now ? <p className="-mt-3 text-xs text-muted">{now.note ?? "Not filled yet"} · {fmtDate(now.updated_at)}{now.updated_by ? ` by ${now.updated_by}` : ""}</p> : null}
      {reaches ? <p className="text-sm">Changes to this list reach the {reaches} store{reaches === 1 ? "" : "s"} following it at once.</p> : null}

      <FillList key={picked} section={section} slot={slot} following={reaches} onDone={(text) => { setMessage({ text, tone: "success" }); setSelected(new Set()); refresh(); }} />

      {message ? (
        <div className={`flex items-start gap-2 rounded-card border p-3 text-sm ${message.tone === "success" ? "border-success bg-success-tint" : "border-danger bg-danger-tint"}`}>
          <p className="flex-1">{message.text}</p>
          <button type="button" className="text-xs underline" onClick={() => setMessage(null)}>Dismiss</button>
        </div>
      ) : null}

      <Card title={`Products on this list (${rows.length})`} actions={<Button size="sm" variant="secondary" onClick={download} disabled={!rows.length}>Download (CSV)</Button>}>
        <div className="flex flex-wrap items-end gap-3">
          <AddToList have={have} pending={change.isPending} onAdd={(ids) => change.mutate({ ids, action: "add" })} />
          <div className="max-w-xs flex-1"><Field label="Find on the list" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} placeholder="Product name" /></div>
          <Select label="Show" value={show} onChange={(e) => { setShow(e.target.value as Show); setPage(0); }}>
            {(Object.keys(SHOW_LABEL) as Show[]).map((s) => <option key={s} value={s}>{SHOW_LABEL[s]} ({rows.filter((r) => matchesShow(r, s)).length})</option>)}
          </Select>
          <Select label="Department" value={dept} onChange={(e) => { setDept(e.target.value); setCat(""); setSub(""); setPage(0); }}>
            <option value="">All departments</option>
            {levelOptions("", 0).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select label="Category" value={cat} disabled={!dept} onChange={(e) => { setCat(e.target.value); setSub(""); setPage(0); }}>
            <option value="">All categories</option>
            {levelOptions(dept, 1).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select label="Sub category" value={sub} disabled={!cat} onChange={(e) => { setSub(e.target.value); setPage(0); }}>
            <option value="">All sub categories</option>
            {levelOptions(cat, 2).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>

        {selectedIds.length ? (
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-primary-tint p-2">
            <span className="text-sm font-semibold">{selectedIds.length} selected</span>
            <Button size="sm" variant="secondary" loading={change.isPending && change.variables?.action === "offer"} onClick={() => change.mutate({ ids: selectedIds, action: "offer" })}>Offer</Button>
            <Button size="sm" variant="secondary" loading={change.isPending && change.variables?.action === "stop"} onClick={() => change.mutate({ ids: selectedIds, action: "stop" })}>Stop offering</Button>
            <Button size="sm" variant="danger" loading={change.isPending && change.variables?.action === "remove"} onClick={() => confirm(`Take ${selectedIds.length} product${selectedIds.length === 1 ? "" : "s"} off this list?${reaches ? ` The ${reaches} store${reaches === 1 ? "" : "s"} following it stop offering them (their stock stays).` : " Locations keep them."}`) && change.mutate({ ids: selectedIds, action: "remove" })}>Remove from list</Button>
            <div className="w-36"><Field label="List price (₹)" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="RATION price" /></div>
            <Button size="sm" loading={change.isPending && change.variables?.action === "price"} onClick={applyPrice}>Set price</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
          </div>
        ) : null}

        {items.isLoading || products.isLoading ? <Spinner /> : !rows.length ? (
          <p className="mt-3 text-sm text-muted">This list is empty.{slot === "active" ? (section === "retailer" ? " New shops get the whole RATION catalogue until you fill it." : " New stores in this section start with nothing until you fill it.") : ""}</p>
        ) : (
          <>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-2"><input type="checkbox" className="h-4 w-4 accent-primary" aria-label="Select every product on this page" checked={pageAllSelected} onChange={(e) => { const next = new Set(selected); for (const r of pageRows) { if (e.target.checked) next.add(r.product_id); else next.delete(r.product_id); } setSelected(next); }} /></th>
                    <th>Product</th><th>Category</th><th>Sub category</th><th>MRP</th><th>RATION price</th><th>List price</th><th>Offered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {pageRows.map((r) => (
                    <tr key={r.product_id} className={r.product.is_active ? "" : "opacity-60"}>
                      <td className="py-1 pr-2"><input type="checkbox" className="h-4 w-4 accent-primary" aria-label={`Select ${r.product.name}`} checked={selected.has(r.product_id)} onChange={(e) => { const next = new Set(selected); if (e.target.checked) next.add(r.product_id); else next.delete(r.product_id); setSelected(next); }} /></td>
                      <td>{r.product.name} <span className="text-muted">· {r.product.unit_label}</span>{r.product.is_active ? null : <span className="ml-1 text-xs text-danger">inactive in catalogue (skipped)</span>}</td>
                      <td className="text-xs text-muted">{pathOf(r.product.category_id)[1]?.name ?? pathOf(r.product.category_id)[0]?.name ?? "—"}</td>
                      <td className="text-xs text-muted">{pathOf(r.product.category_id)[2]?.name ?? "—"}</td>
                      <td>₹{rupees(r.product.mrp)}</td>
                      <td>₹{rupees(r.product.price)}</td>
                      <td>{r.price_override === null ? <span className="text-muted">RATION price</span> : `₹${rupees(r.price_override)}`}</td>
                      <td>{r.listed ? "Yes" : <span className="text-muted">No</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Button size="sm" variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
              <span>Page {current + 1} of {pages} · {filtered.length} shown</span>
              <Button size="sm" variant="secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
