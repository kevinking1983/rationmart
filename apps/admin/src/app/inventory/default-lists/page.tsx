"use client";

import { DEFAULT_LIST_SECTION_LABEL, DEFAULT_LIST_SLOT_LABEL, describeDefaultListError, errorMessage, hasPhoto, isDetailsMissingBatch, type DefaultListAction, type DefaultListBatch, type DefaultListSection, type DefaultListSlot, type DefaultListSource, type DefaultListSummary, type ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { BackupLinesTab } from "@/components/backup-lines";
import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, Tabs } from "@/components/page-head";
import { Button, Card, Field, Select, Spinner, Table, fmtDate, rupees, toPaise } from "@/components/ui";
import { KIND_LABEL, admin, defaultLists, describeError, qk } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { isAdmin, useAuth } from "@/stores/auth";

const SECTIONS: DefaultListSection[] = ["dark_store", "godown", "retailer"];
const SLOTS: DefaultListSlot[] = ["active", "backup"];
const listKey = (section: DefaultListSection, slot: DefaultListSlot) => `${section}:${slot}`;
const listName = (section: DefaultListSection, slot: DefaultListSlot) => `${DEFAULT_LIST_SECTION_LABEL[section]} · ${DEFAULT_LIST_SLOT_LABEL[slot]}`;

type SourceKind = DefaultListSource["source"];
type Show = "all" | "offered" | "not_offered" | "own_price" | "ration_price" | "inactive" | "no_photo";
const SHOW_LABEL: Record<Show, string> = { all: "All", offered: "Offered", not_offered: "Not offered", own_price: "List price", ration_price: "RATION price", inactive: "Inactive in catalogue", no_photo: "Without a photo" };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const NO_PHOTO_WHY = "No photo: a product needs a photo to be on an active list. Add one on the Products page first.";
/** The batch actions' own errors, else the Console's usual messages. */
const describeListError = (e: unknown) => describeDefaultListError(errorMessage(e)) ?? describeError(e);

/**
 * Active list: replaces it with a copy (the section's locations, one location, another list, the
 * catalogue, or nothing), or restores one batch of the backup list. Products without a photo never
 * go onto it: they wait on the backup list. Backup list: the copy is saved as a new batch.
 */
function FillList({ section, slot, following, batches, onDone }: { section: DefaultListSection; slot: DefaultListSlot; following: number; batches: DefaultListBatch[]; onDone: (message: string) => void }) {
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const ask = useDialog();
  const [source, setSource] = useState<SourceKind>("locations");
  const [storeId, setStoreId] = useState("");
  const [other, setOther] = useState(listKey(section, slot === "active" ? "backup" : "active"));
  const [error, setError] = useState<string | null>(null);
  const withProducts = batches.filter((b) => b.products > 0);
  const [batch, setBatch] = useState("");
  const sectionStores = (stores.data ?? []).filter((s) => s.kind === section);
  const reach = following ? `The ${plural(following, "store")} following it take the differences at once; products taken off stop being offered there.` : "Locations' own listings do not change.";
  const done = async (n: number) => {
    setError(null);
    if (slot === "backup") return onDone(`Saved on ${listName(section, slot)} as a new batch of ${plural(n, "product")}.`);
    // The note says how many without a photo stayed on the backup list.
    const note = (await defaultLists.lists()).find((l) => l.section === section && l.slot === slot)?.note ?? "";
    const left = /· (\d+) without a photo left on the backup list/.exec(note);
    onDone(`${listName(section, slot)} now has ${plural(n, "product")}.${left ? ` ${plural(Number(left[1]), "product")} without a photo went to (or stayed on) the backup list instead: they can move back once they have a photo.` : ""}`);
  };
  const run = useMutation({
    mutationFn: (from: DefaultListSource) => defaultLists.replace(section, slot, from),
    onSuccess: (n) => done(n),
    onError: (e) => setError(describeListError(e)),
  });
  const restore = useMutation({
    mutationFn: (b: DefaultListBatch) => defaultLists.restoreBatch(section, b.number),
    onSuccess: (n) => done(n),
    onError: (e) => setError(describeListError(e)),
  });
  // console2 build (p30): the Console's dialogs in place of the browser's confirm.
  const go = async (from: DefaultListSource, what: string) => {
    if (slot === "backup") {
      if (await ask.confirm({ title: `Save ${what} on ${listName(section, slot)} as a new batch?`, body: "Products already in another batch move into the new one; the other batches stay as they are.", confirmLabel: "Save as a new batch" })) run.mutate(from);
      return;
    }
    if (await ask.confirm({ title: `Replace every product on ${listName(section, slot)} with ${what}?`, body: `Products without a photo do not go on it: they go to the backup list instead. What is on the list now is lost (save it to the backup list first if you may want it back). ${reach}`, confirmLabel: "Replace this list", danger: true })) run.mutate(from);
  };
  const restoreBatch = async () => {
    const b = withProducts.find((x) => String(x.number) === batch);
    if (!b) return setError("Choose a batch to restore");
    const withPhoto = b.products - b.no_photo;
    if (!withPhoto) return setError(`No product in ${b.label} has a photo yet, so there is nothing to restore.`);
    if (await ask.confirm({ title: `Replace every product on ${listName(section, slot)} with a copy of ${b.label}?`, body: `${plural(withPhoto, "product")}${b.no_photo ? `; the ${b.no_photo} without a photo stay on the backup list` : ""}. The batch stays on the backup list. What is on the active list now and not in the batch is lost (save it to the backup list first if you may want it back). ${reach}`, confirmLabel: "Restore this batch", danger: true })) restore.mutate(b);
  };
  const submit = async () => {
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
  return (
    <Card title={slot === "active" ? "Fill this list" : "Save to the backup list"}>
      {slot === "active" ? (
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <div className="min-w-64 max-w-md flex-1">
            <Select label="Restore from the backup list" value={batch} onChange={(e) => { setBatch(e.target.value); setError(null); }}>
              <option value="">{withProducts.length ? "Choose a batch…" : "The backup list has no batches"}</option>
              {withProducts.map((b) => <option key={b.number} value={b.number}>{b.label} ({plural(b.products - b.no_photo, "product")} with a photo)</option>)}
            </Select>
          </div>
          <Button size="sm" variant="secondary" loading={restore.isPending} disabled={!batch} onClick={() => void restoreBatch()}>Restore this batch</Button>
          <Button size="sm" variant="secondary" loading={run.isPending} onClick={() => void go({ source: "locations" }, `the current listings of every ${KIND_LABEL[section]} location`)}>Copy the current listings</Button>
        </div>
      ) : (
        <div className="mb-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" loading={run.isPending} onClick={() => void go({ source: "list", section, slot: "active" }, `a copy of the active list`)}>Save the active list here</Button>
          <Button size="sm" variant="secondary" loading={run.isPending} onClick={() => void go({ source: "locations" }, `the current listings of every ${KIND_LABEL[section]} location`)}>Save the current listings here</Button>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <Select label="Or copy from" value={source} onChange={(e) => { setSource(e.target.value as SourceKind); setError(null); }}>
          <option value="locations">Current listings of this section&apos;s locations</option>
          <option value="location">One location&apos;s listing</option>
          <option value="list">Another default list</option>
          <option value="catalogue">The whole RATION catalogue</option>
          {slot === "active" ? <option value="empty">Nothing (empty the list)</option> : null}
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
        <Button loading={run.isPending} onClick={() => void submit()}>{slot === "active" ? "Replace this list" : "Save as a new batch"}</Button>
      </div>
      <p className="mt-2 text-xs text-muted">
        Current listings: every RATION product any {KIND_LABEL[section]} location has ({plural(sectionStores.length, "location")}), offered when one offers it,
        at the price they all agree on, else RATION&apos;s price. Shops&apos; own items are never copied.{" "}
        {slot === "active"
          ? "No photo, no active list: products without a photo go to the backup list instead. Restoring a batch makes this list a copy of that batch; the batch stays on the backup list."
          : "A copy saved here is a new batch: your safety copy, to restore from on the active list."}
      </p>
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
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
        <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-card shadow-lg">
          {matches.map((p) => (
            <li key={p.id}>
              <button type="button" disabled={pending} onClick={() => { onAdd([p.id]); setSearch(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-mint">
                {p.name} <span className="text-muted">· {p.unit_label} · MRP ₹{rupees(p.mrp)}</span>
                {hasPhoto(p.images) ? null : <span className="block text-xs text-danger-ink">No photo: it goes to the backup list until it has one</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : search.trim() && !products.isLoading ? <p className="mt-1 text-xs text-muted">No catalogue products match, or they are on the list already.</p> : null}
    </div>
  );
}

/** The backup list's batches: number, label, date, how many; move a whole batch back to active. */
function Batches({ batches, filter, onFilter, moving, onMoveBack }: { batches: DefaultListBatch[]; filter: string; onFilter: (batch: string) => void; moving: number | null; onMoveBack: (b: DefaultListBatch) => void }) {
  const shown = batches.filter((b) => b.products > 0);
  const emptied = batches.length - shown.length;
  return (
    <Card title={`Batches (${shown.length})`} actions={<span className="rounded-tag bg-sunken px-1.5 py-0.5 text-[11px] font-extrabold text-muted">backup list only</span>}>
      {!shown.length ? <EmptyState compact title="The backup list is empty" hint="Products parked off the active list, and copies you save here, show as numbered batches." /> : (
        <Table head={["Batch", "Made", "Products", "Without a photo", "Details missing", ""]}>
              {shown.map((b) => {
                // From a "details missing" batch (0109) only complete products move back.
                const withPhoto = b.products - b.no_photo - (isDetailsMissingBatch(b.label) ? b.details_missing ?? 0 : 0);
                return (
                  <tr key={b.number} className={filter === String(b.number) ? "bg-mint" : ""}>
                    <td className="px-2 py-2"><button type="button" className="text-left font-bold text-primary-ink underline-offset-2 hover:underline" onClick={() => onFilter(filter === String(b.number) ? "" : String(b.number))}>{b.label}</button></td>
                    <td className="text-xs text-muted">{fmtDate(b.created_at)}{b.created_by ? ` by ${b.created_by}` : ""}</td>
                    <td>{b.products}</td>
                    <td>{b.no_photo ? <span className="text-danger-ink">{b.no_photo}</span> : <span className="text-muted">0</span>}</td>
                    <td>{b.details_missing ? <span className="text-danger-ink">{b.details_missing}</span> : <span className="text-muted">0</span>}</td>
                    <td className="py-1 text-right">
                      <Button size="sm" variant="secondary" loading={moving === b.number} disabled={withPhoto <= 0} title={withPhoto > 0 ? undefined : "No product in this batch can move back yet: it needs a photo (and, in a details missing batch, its missing details)."} onClick={() => onMoveBack(b)}>
                        Move back to active{withPhoto > 0 && withPhoto < b.products ? ` (${withPhoto})` : ""}
                      </Button>
                    </td>
                  </tr>
                );
              })}
        </Table>
      )}
      <p className="mt-2 text-xs text-muted">
        Click a batch to show only its products. &ldquo;Move back to active&rdquo; puts a batch&apos;s products back on the active list with their list price and offered setting;
        products without a photo stay in the batch until they have one, and so do the products of a &ldquo;details missing&rdquo; batch until their details are complete (Products &gt; To review).{emptied ? ` ${plural(emptied, "batch", "batches")} moved back in full ${emptied === 1 ? "is" : "are"} not shown.` : ""}
      </p>
    </Card>
  );
}

/**
 * Admins: the six default lists, an active and a backup list for each section. Every dark store and
 * godown follows its section's active list (changes here reach it at once) until it is customised;
 * a new location starts from the active list (a new shop gets the whole catalogue while its list is
 * empty). Shops never follow. The backup list holds numbered batches: products parked off the active
 * list (by hand, or because they have no photo: no photo, no active list) and saved copies. They move
 * back by product or batch, and "Restore from the backup list" restores one batch.
 */
export default function DefaultListsPage() {
  const qc = useQueryClient();
  const ask = useDialog();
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
  const [parkLabel, setParkLabel] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [message, setMessage] = useState<{ text: string; tone: "success" | "danger" } | null>(null);
  // backuplines build (0129): the Lists (as before) or the Backup lines tab.
  const [tab, setTab] = useState<"lists" | "backup">("lists");
  const batches = useQuery({ queryKey: ["default-list-batches", section], queryFn: () => defaultLists.batches(section), enabled: adminUser });
  // Stores following the section's active list (for the messages after a change).
  const followers = () => (lists.data ?? []).find((l) => l.section === section && l.slot === "active")?.following ?? 0;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["default-lists"] });
    void qc.invalidateQueries({ queryKey: ["default-list-items"] });
    void qc.invalidateQueries({ queryKey: ["default-list-batches"] });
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
      case "no_photo": return !hasPhoto(r.product.images);
      default: return true;
    }
  };
  const filtered = rows.filter((r) => {
    if (search.trim() && !r.product.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    const path = pathOf(r.product.category_id);
    if (dept && path[0]?.id !== dept) return false;
    if (cat && path[1]?.id !== cat) return false;
    if (sub && path[2]?.id !== sub) return false;
    if (slot === "backup" && batchFilter && String(r.batch) !== batchFilter) return false;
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
      const batch = (batches.data ?? []).find((b) => b.number === r.no_photo_batch);
      const noPhoto = r.no_photo
        ? ` ${r.no_photo === 1 && v.ids.length === 1 ? (byId.get(v.ids[0])?.name ?? "It") + " has" : `${plural(r.no_photo, "product")} have`} no photo, so ${r.no_photo === 1 ? "it is" : "they are"} on the backup list instead (${batch?.label ?? `Batch ${r.no_photo_batch}`}): add a photo, then move ${r.no_photo === 1 ? "it" : "them"} back to active.`
        : "";
      setMessage({ text: `${plural(r.changed, "product")} ${verb}${r.skipped ? `; ${r.skipped} unchanged${v.action === "price" ? " (already that price, or the price is above their MRP)" : ""}` : ""}.${noPhoto}`, tone: r.no_photo && !r.changed ? "danger" : "success" });
      if (v.action === "remove") setSelected(new Set());
      refresh();
    },
    onError: (e) => setMessage({ text: describeListError(e), tone: "danger" }),
  });
  // Park the selected products off the active list into a new batch on the backup list.
  const park = useMutation({
    mutationFn: ({ ids, label }: { ids: string[]; label: string }) => defaultLists.park(section, ids, label),
    onSuccess: (batch, v) => {
      setMessage(batch === null
        ? { text: "Nothing to move: those products are not on the active list.", tone: "danger" }
        : { text: `${plural(v.ids.length, "product")} moved to the backup list as Batch ${batch}.${followers() ? ` The ${plural(followers(), "store")} following the list stop offering them (their stock stays).` : ""}`, tone: "success" });
      setSelected(new Set());
      setParkLabel("");
      refresh();
    },
    onError: (e) => setMessage({ text: describeListError(e), tone: "danger" }),
  });
  // "Park products without a photo": every section's active list.
  const parkAll = useMutation({
    mutationFn: () => defaultLists.parkWithoutPhotos(),
    onSuccess: (n) => {
      setMessage({ text: n ? `${plural(n, "product")} without a photo moved to the backup lists, one new batch per section. They can move back once they have a photo.` : "Every product on the active lists has a photo: nothing to move.", tone: "success" });
      setSelected(new Set());
      refresh();
    },
    onError: (e) => setMessage({ text: describeListError(e), tone: "danger" }),
  });
  // "Park products with details missing" (0109): every section's active list.
  const parkDetails = useMutation({
    mutationFn: () => defaultLists.parkDetailsMissing(),
    onSuccess: (n) => {
      setMessage({ text: n ? `${plural(n, "product")} with details missing moved to the backup lists, one new "details missing" batch per section. They can move back once their details are complete.` : "Every product on the active lists has its details: nothing to move.", tone: "success" });
      setSelected(new Set());
      refresh();
    },
    onError: (e) => setMessage({ text: describeListError(e), tone: "danger" }),
  });
  // "Move back to active": a whole batch, or products (from whichever batch each is in).
  const moveBack = useMutation({
    mutationFn: ({ batch, ids }: { batch?: DefaultListBatch; ids?: string[] }) => (batch ? defaultLists.moveBack(section, batch.number) : defaultLists.moveBackProducts(section, ids ?? [])),
    onSuccess: (n, v) => {
      const asked = v.batch ? v.batch.products : (v.ids ?? []).length;
      const left = asked - n;
      setMessage({ text: `${plural(n, "product")} moved back to the active list.${left > 0 ? ` ${plural(left, "product")} stayed on the backup list: ${v.batch && isDetailsMissingBatch(v.batch.label) ? "a photo or a required detail is still missing (Products > To review, or the product's page)" : "add a photo first"}.` : ""}${n && followers() ? ` The ${plural(followers(), "store")} following it get them (waiting for their first stock where they have none).` : ""}`, tone: n ? "success" : "danger" });
      setSelected(new Set());
      refresh();
    },
    onError: (e) => setMessage({ text: describeListError(e), tone: "danger" }),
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

  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Default lists" />;
  if (lists.isLoading) return <Spinner />;
  const summary = (sec: DefaultListSection, sl: DefaultListSlot): DefaultListSummary | undefined => (lists.data ?? []).find((l) => l.section === sec && l.slot === sl);
  const now = summary(section, slot);
  const reaches = now?.following ?? 0;
  const activeReach = summary(section, "active")?.following ?? 0;
  const noPhotoActive = SECTIONS.map((sec) => ({ sec, n: summary(sec, "active")?.no_photo ?? 0 })).filter((x) => x.n > 0);
  const noPhotoTotal = noPhotoActive.reduce((t, x) => t + x.n, 0);
  const askParkAll = async () => {
    if (await ask.confirm({ title: `Move the ${plural(noPhotoTotal, "product")} without a photo off the active lists?`, body: `${noPhotoActive.map((x) => `${DEFAULT_LIST_SECTION_LABEL[x.sec]}: ${x.n}`).join("; ")}. They go onto the backup lists, as a new "no photo" batch for each. Stores following those lists stop offering them (their stock stays). They can move back once they have a photo.`, confirmLabel: "Park them" })) parkAll.mutate();
  };
  const missingActive = SECTIONS.map((sec) => ({ sec, n: summary(sec, "active")?.details_missing ?? 0 })).filter((x) => x.n > 0);
  const missingTotal = missingActive.reduce((t, x) => t + x.n, 0);
  const askParkDetails = async () => {
    if (await ask.confirm({ title: `Move the ${plural(missingTotal, "product")} with a photo but a required detail missing off the active lists?`, body: `${missingActive.map((x) => `${DEFAULT_LIST_SECTION_LABEL[x.sec]}: ${x.n}`).join("; ")}. They go onto the backup lists, as a new "details missing" batch for each. Customers stop seeing them where stores follow those lists (their stock stays). They move back once their details are complete.`, confirmLabel: "Park them" })) parkDetails.mutate();
  };
  const askPark = async () => {
    if (await ask.confirm({ title: `Move ${plural(selectedIds.length, "product")} off ${listName(section, slot)} onto the backup list?`, body: `They go in a new batch${parkLabel.trim() ? ` "${parkLabel.trim()}"` : ""}.${reaches ? ` The ${plural(reaches, "store")} following it stop offering them (their stock stays).` : ""} They can move back at any time.`, confirmLabel: "Park on the backup list" })) park.mutate({ ids: selectedIds, label: parkLabel.trim() || "moved by hand" });
  };
  const askMoveBack = async (ids: string[]) => {
    const withPhoto = ids.filter((id) => hasPhoto(byId.get(id)?.images));
    if (!withPhoto.length) return setMessage({ text: ids.length === 1 ? NO_PHOTO_WHY : `None of them has a photo. ${NO_PHOTO_WHY}`, tone: "danger" });
    const why = `${withPhoto.length < ids.length ? `${plural(ids.length - withPhoto.length, "product")} without a photo stay here. ` : ""}${activeReach ? `The ${plural(activeReach, "store")} following it get them.` : ""}`.trim();
    if (await ask.confirm({ title: `Move ${plural(withPhoto.length, "product")} back onto the ${DEFAULT_LIST_SECTION_LABEL[section]} active list?`, body: why || undefined, confirmLabel: "Move back to active" })) moveBack.mutate({ ids: withPhoto });
  };
  const askMoveBackBatch = async (b: DefaultListBatch) => {
    const withPhoto = b.products - b.no_photo;
    const why = `${b.no_photo ? `The ${b.no_photo} without a photo stay in the batch. ` : ""}${activeReach ? `The ${plural(activeReach, "store")} following it get them.` : ""}`.trim();
    if (await ask.confirm({ title: `Move the ${plural(withPhoto, "product")} of ${b.label} with a photo back onto the ${DEFAULT_LIST_SECTION_LABEL[section]} active list?`, body: why || undefined, confirmLabel: "Move back to active" })) moveBack.mutate({ batch: b });
  };
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Inventory", href: "/inventory" }]} title="Default lists" sub={<p>
        Every dark store and godown <strong>follows</strong> its section&apos;s <strong>active</strong> list: what you change on it here reaches those stores at once
        (products they get with no stock wait, not offered, until their first stock comes in). A store becomes <strong>Customised</strong> when an admin offers, stops or prices an item
        there differently; it then reviews list changes on its Inventory page, or follows the list again. B2B shops never follow: a new shop starts from its list (the whole
        RATION catalogue while that list is empty) and its owner keeps its own listing. The <strong>backup</strong> list holds numbered <strong>batches</strong>: products parked off
        the active list and copies you saved; they move back by product or by batch. <strong>No photo, no active list</strong>: a product without a photo waits on the backup list until it has one. <strong>Details missing</strong>: a product with a photo but without a detail the law requires waits in a &ldquo;details missing&rdquo; batch until they are complete.
      </p>} />
      <Tabs label="Default lists" value={tab} onChange={setTab} tabs={[{ value: "lists", label: "Lists" }, { value: "backup", label: "Backup lines" }]} />
      {tab === "backup" ? <BackupLinesTab /> : (<>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={parkAll.isPending} disabled={!noPhotoTotal} title={noPhotoTotal ? undefined : "Every product on the active lists has a photo."} onClick={() => void askParkAll()}>
            Park products without a photo{noPhotoTotal ? ` (${noPhotoTotal})` : ""}
          </Button>
          <Button variant="secondary" loading={parkDetails.isPending} disabled={!missingTotal} title={missingTotal ? undefined : "Every product on the active lists with a photo has the details the law requires."} onClick={() => void askParkDetails()}>
            Park products with details missing{missingTotal ? ` (${missingTotal})` : ""}
          </Button>
        </div>
        <div className="w-72"><Select label="List" value={picked} onChange={(e) => { setPicked(e.target.value); setSelected(new Set()); setPage(0); setMessage(null); setBatchFilter(""); }}>
          {SECTIONS.map((sec) => (
            <optgroup key={sec} label={DEFAULT_LIST_SECTION_LABEL[sec]}>
              {SLOTS.map((sl) => <option key={sl} value={listKey(sec, sl)}>{listName(sec, sl)} ({summary(sec, sl)?.products ?? 0})</option>)}
            </optgroup>
          ))}
        </Select></div>
      </div>

      <div className="grid items-start gap-3 sm:grid-cols-3">
        {SECTIONS.map((sec) => (
          <div key={sec} className="rounded-box border border-line bg-card p-3">
            <p className="text-sm font-extrabold">{DEFAULT_LIST_SECTION_LABEL[sec]}</p>
            {SLOTS.map((sl) => {
              const s = summary(sec, sl);
              const on = picked === listKey(sec, sl);
              return (
                <button key={sl} type="button" onClick={() => { setPicked(listKey(sec, sl)); setSelected(new Set()); setPage(0); setMessage(null); setBatchFilter(""); }}
                  className={`mt-1.5 block w-full rounded-lg px-2.5 py-1.5 text-left text-sm ${on ? "bg-mint font-bold" : "bg-sunken/60 hover:bg-mint"}`}>
                  {DEFAULT_LIST_SLOT_LABEL[sl]}: {s?.products ?? 0} products{s && s.products !== s.offered ? ` (${s.offered} offered)` : ""}
                  {sl === "active" && s?.following !== null && s?.following !== undefined ? <span className="block text-xs text-muted">{s.following} store{s.following === 1 ? "" : "s"} following{s.customised ? `, ${s.customised} customised` : ""}</span> : null}
                  {sl === "active" && !s?.products ? <span className="block text-xs text-muted">{sec === "retailer" ? "Empty: new shops get the whole catalogue" : "Empty: following stores get nothing from it"}</span> : null}
                  {sl === "active" && s?.no_photo ? <span className="block text-xs text-danger-ink">{s.no_photo} without a photo (park them)</span> : null}
                  {sl === "active" && s?.details_missing ? <span className="block text-xs text-danger-ink">{s.details_missing} with details missing (park them)</span> : null}
                  {sl === "backup" && s?.batches ? <span className="block text-xs text-muted">{plural(s.batches, "batch", "batches")}</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <h2 className="text-lg font-black">{listName(section, slot)}</h2>
      {now ? <p className="-mt-3 text-xs text-muted">{now.note ?? "Not filled yet"} · {fmtDate(now.updated_at)}{now.updated_by ? ` by ${now.updated_by}` : ""}</p> : null}
      {reaches ? <p className="text-sm">Changes to this list reach the {reaches} store{reaches === 1 ? "" : "s"} following it at once.</p> : null}

      <FillList key={picked} section={section} slot={slot} following={reaches} batches={batches.data ?? []} onDone={(text) => { setMessage({ text, tone: "success" }); setSelected(new Set()); refresh(); }} />

      {message ? (
        <div className={`flex items-start gap-2 rounded-card border p-3 text-sm ${message.tone === "success" ? "border-mint-ink bg-mint" : "border-danger bg-danger-tint"}`}>
          <p className="flex-1">{message.text}</p>
          <button type="button" className="text-xs underline" onClick={() => setMessage(null)}>Dismiss</button>
        </div>
      ) : null}

      {slot === "backup" ? (
        <Batches batches={batches.data ?? []} filter={batchFilter} onFilter={(b) => { setBatchFilter(b); setPage(0); setSelected(new Set()); }}
          moving={moveBack.isPending && moveBack.variables?.batch ? moveBack.variables.batch.number : null} onMoveBack={(b) => void askMoveBackBatch(b)} />
      ) : null}

      <Card title={`Products on this list (${rows.length})`} actions={<Button size="sm" variant="secondary" onClick={download} disabled={!rows.length}>Download (CSV)</Button>}>
        <div className="flex flex-wrap items-end gap-3">
          {slot === "active" ? <AddToList have={have} pending={change.isPending} onAdd={(ids) => change.mutate({ ids, action: "add" })} /> : null}
          {slot === "backup" && batchFilter ? (
            <p className="text-sm">Showing {(batches.data ?? []).find((b) => String(b.number) === batchFilter)?.label ?? `Batch ${batchFilter}`} · <button type="button" className="font-bold text-primary-ink underline" onClick={() => { setBatchFilter(""); setPage(0); }}>show every batch</button></p>
          ) : null}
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
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-box border border-primary-ink bg-mint p-3">
            <span className="text-sm font-semibold">{selectedIds.length} selected</span>
            <Button size="sm" variant="secondary" loading={change.isPending && change.variables?.action === "offer"} onClick={() => change.mutate({ ids: selectedIds, action: "offer" })}>Offer</Button>
            <Button size="sm" variant="secondary" loading={change.isPending && change.variables?.action === "stop"} onClick={() => change.mutate({ ids: selectedIds, action: "stop" })}>Stop offering</Button>
            {slot === "active" ? (
              <>
                <div className="w-48"><Field label="Batch label" value={parkLabel} onChange={(e) => setParkLabel(e.target.value)} placeholder="e.g. out of season" /></div>
                <Button size="sm" variant="secondary" loading={park.isPending} onClick={() => void askPark()}>Park on the backup list</Button>
              </>
            ) : (
              <Button size="sm" variant="secondary" loading={moveBack.isPending && !moveBack.variables?.batch} onClick={() => void askMoveBack(selectedIds)}>Move back to active</Button>
            )}
            <Button size="sm" variant="danger" loading={change.isPending && change.variables?.action === "remove"} onClick={async () => { if (await ask.confirm({ title: `Take ${selectedIds.length} product${selectedIds.length === 1 ? "" : "s"} off this list?`, body: reaches ? `The ${reaches} store${reaches === 1 ? "" : "s"} following it stop offering them (their stock stays).` : "Locations keep them.", confirmLabel: "Remove from list", danger: true })) change.mutate({ ids: selectedIds, action: "remove" }); }}>Remove from list</Button>
            <div className="w-36"><Field label="List price (₹)" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="RATION price" /></div>
            <Button size="sm" loading={change.isPending && change.variables?.action === "price"} onClick={applyPrice}>Set price</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
          </div>
        ) : null}

        {items.isLoading || products.isLoading ? <Spinner /> : !rows.length ? (
          <div className="mt-3"><EmptyState title="This list is empty" hint={slot === "active" ? (section === "retailer" ? "New shops get the whole RATION catalogue until you fill it." : "New stores in this section start with nothing until you fill it.") : "Park products here from the active list, or save a copy with Save to the backup list."} /></div>
        ) : (
          <>
            <Table className="mt-3" head={[
              <input key="all" type="checkbox" className="h-4 w-4 accent-primary" aria-label="Select every product on this page" checked={pageAllSelected} onChange={(e) => { const next = new Set(selected); for (const r of pageRows) { if (e.target.checked) next.add(r.product_id); else next.delete(r.product_id); } setSelected(next); }} />,
              "Product", ...(slot === "backup" ? ["Batch"] : []), "Category", "Sub category", "MRP", "RATION price", "List price", "Offered", ...(slot === "backup" ? [""] : []),
            ]}>
                  {pageRows.map((r) => (
                    <tr key={r.product_id} className={r.product.is_active ? "" : "opacity-60"}>
                      <td className="px-2 py-2"><input type="checkbox" className="h-4 w-4 accent-primary" aria-label={`Select ${r.product.name}`} checked={selected.has(r.product_id)} onChange={(e) => { const next = new Set(selected); if (e.target.checked) next.add(r.product_id); else next.delete(r.product_id); setSelected(next); }} /></td>
                      <td className="py-2">
                        <span className="font-bold">{r.product.name}</span> <span className="text-muted">· {r.product.unit_label}</span>{r.product.is_active ? null : <span className="ml-1 text-xs text-danger-ink">inactive in catalogue (skipped)</span>}
                        {hasPhoto(r.product.images) ? null : <span className="ml-1 text-xs text-danger-ink" title={NO_PHOTO_WHY}>no photo</span>}
                      </td>
                      {slot === "backup" ? <td className="text-xs text-muted">{r.batch ?? "—"}</td> : null}
                      <td className="text-xs text-muted">{pathOf(r.product.category_id)[1]?.name ?? pathOf(r.product.category_id)[0]?.name ?? "—"}</td>
                      <td className="text-xs text-muted">{pathOf(r.product.category_id)[2]?.name ?? "—"}</td>
                      <td>₹{rupees(r.product.mrp)}</td>
                      <td>₹{rupees(r.product.price)}</td>
                      <td>{r.price_override === null ? <span className="text-muted">RATION price</span> : `₹${rupees(r.price_override)}`}</td>
                      <td>{r.listed ? "Yes" : <span className="text-muted">No</span>}</td>
                      {slot === "backup" ? (
                        <td className="py-1 text-right">
                          {hasPhoto(r.product.images)
                            ? <Button size="sm" variant="ghost" disabled={moveBack.isPending} onClick={() => void askMoveBack([r.product_id])}>Move back to active</Button>
                            : <span className="text-xs text-muted" title={NO_PHOTO_WHY}>Needs a photo to move back</span>}
                        </td>
                      ) : null}
                    </tr>
                  ))}
            </Table>
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Button size="sm" variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
              <span>Page {current + 1} of {pages} · {filtered.length} shown</span>
              <Button size="sm" variant="secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button>
            </div>
          </>
        )}
      </Card>
      </>)}
    </div>
  );
}
