"use client";

import type { ShopCategory } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead, Tag } from "@/components/page-head";
import { Badge, Button, Card, Field, Spinner } from "@/components/ui";
import { describeWorkError, partner } from "@/lib/api";
import { useMyShops } from "@/lib/shop";

type Node = ShopCategory & { children: Node[]; depth: number };
const LEVEL = ["Department", "Category", "Sub category"];

const buildTree = (list: ShopCategory[]): Node[] => {
  const nodes = new Map<string, Node>(list.map((c) => [c.id, { ...c, children: [], depth: 0 }]));
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    const parent = n.parent_id ? nodes.get(n.parent_id) : undefined;
    if (parent) parent.children.push(n);
    else if (!n.parent_id) roots.push(n);
  }
  const sort = (xs: Node[], depth: number) => {
    xs.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
    for (const x of xs) { x.depth = depth; sort(x.children, depth + 1); }
  };
  sort(roots, 0);
  return roots;
};

/** The shop's name for a RATION category (null = RATION's own name). */
const ownName = (c: ShopCategory) => (c.own ? c.name : c.ration_name && c.name !== c.ration_name ? c.name : null);

function AddChild({ storeId, parent, onDone }: { storeId: string; parent: Node | null; onDone: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => {
      if (!name.trim()) throw new Error("Enter a name");
      return partner.addCategory(storeId, parent?.id ?? null, name.trim());
    },
    onSuccess: () => { setName(""); setError(null); onDone(); },
    onError: (e) => setError(describeWorkError(e)),
  });
  const level = LEVEL[parent ? parent.depth + 1 : 0];
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
      <Field label={`New ${level.toLowerCase()}${parent ? ` in ${parent.name}` : ""}`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
      <Button type="submit" size="sm" loading={add.isPending}>Add {level.toLowerCase()}</Button>
      {error ? <span className="text-xs text-danger-ink">{error}</span> : null}
    </form>
  );
}

function CategoryRow({ storeId, node, siblings, onChanged }: { storeId: string; node: Node; siblings: Node[]; onChanged: () => void }) {
  const [name, setName] = useState(node.name);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = useDialog();
  const run = useMutation({
    mutationFn: async (action: "save" | "hide" | "show" | "up" | "down" | "delete" | "reset") => {
      if (action === "delete") return partner.deleteCategory(storeId, node.id);
      if (action === "up" || action === "down") {
        // Number the siblings in their new order (each keeps its own name and visibility).
        const order = [...siblings];
        const i = order.findIndex((s) => s.id === node.id);
        const j = action === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= order.length) return;
        [order[i], order[j]] = [order[j], order[i]];
        for (const [k, s] of order.entries()) {
          if (s.sort_order !== k) await partner.setCategory(storeId, s.id, ownName(s), s.hidden, k);
        }
        return;
      }
      const hidden = action === "hide" ? true : action === "show" ? false : node.hidden;
      const newName = action === "reset" ? null : action === "save" ? (name.trim() && name.trim() !== node.ration_name ? name.trim() : node.own ? name.trim() : null) : ownName(node);
      return partner.setCategory(storeId, node.id, newName, hidden, node.sort_order);
    },
    onSuccess: () => { setError(null); onChanged(); },
    onError: (e) => setError(describeWorkError(e)),
  });
  const renamed = !node.own && node.ration_name && node.name !== node.ration_name;
  const index = siblings.findIndex((s) => s.id === node.id);
  return (
    <li className="space-y-1">
      <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${node.hidden ? "border-dashed border-line bg-sunken opacity-70" : "border-line bg-card"}`} style={{ marginLeft: node.depth * 24 }}>
        {node.children.length ? (
          <button type="button" className="w-5 text-muted" onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"}>{open ? "▾" : "▸"}</button>
        ) : <span className="w-5" />}
        <input value={name} onChange={(e) => setName(e.target.value)} className="h-8 min-w-48 flex-1 rounded-lg border border-line bg-card px-2 text-sm font-medium" aria-label={`Name of ${node.name}`} />
        <span className="text-xs text-muted">{LEVEL[node.depth] ?? ""}{node.children.length ? ` · ${node.children.length} inside` : ""}</span>
        {node.own ? <Badge value="approved" label="Your own" /> : renamed ? <span className="text-xs text-muted">RATION: {node.ration_name}</span> : null}
        {node.hidden ? <Badge value="cancelled" label="Hidden" /> : null}
        <span className="ml-auto flex flex-wrap gap-1">
          {name.trim() !== node.name ? <Button size="sm" loading={run.isPending && run.variables === "save"} onClick={() => run.mutate("save")}>Save name</Button> : null}
          {renamed ? <Button size="sm" variant="secondary" loading={run.isPending && run.variables === "reset"} onClick={() => run.mutate("reset")}>RATION&apos;s name</Button> : null}
          <Button size="sm" variant="secondary" disabled={index <= 0} onClick={() => run.mutate("up")} aria-label="Move up">↑</Button>
          <Button size="sm" variant="secondary" disabled={index >= siblings.length - 1} onClick={() => run.mutate("down")} aria-label="Move down">↓</Button>
          <Button size="sm" variant="secondary" loading={run.isPending && (run.variables === "hide" || run.variables === "show")} onClick={() => run.mutate(node.hidden ? "show" : "hide")}>{node.hidden ? "Show" : "Hide"}</Button>
          {node.depth < 2 ? <Button size="sm" variant="secondary" onClick={() => { setAdding(!adding); setOpen(true); }}>+ Inside</Button> : null}
          {node.own ? <Button size="sm" variant="danger" loading={run.isPending && run.variables === "delete"} onClick={async () => { if (await ask.confirm({ title: `Delete ${node.name}?`, body: "Only your shop's own category goes; RATION's stay as they are.", confirmLabel: "Delete", danger: true })) run.mutate("delete"); }}>Delete</Button> : null}
        </span>
        {error ? <p className="w-full text-xs text-danger-ink">{error}</p> : null}
      </div>
      {adding ? <div style={{ marginLeft: (node.depth + 1) * 24 }}><AddChild storeId={storeId} parent={node} onDone={() => { setAdding(false); onChanged(); }} /></div> : null}
      {open && node.children.length ? (
        <ul className="space-y-1">
          {node.children.map((c) => <CategoryRow key={`${c.id}:${c.name}:${c.hidden}:${c.sort_order}`} storeId={storeId} node={c} siblings={node.children} onChanged={onChanged} />)}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * How the shop's customers see the categories: rename, hide and reorder RATION's, and add the
 * shop's own. Only this shop is affected; RATION's tree and other shops stay as they are.
 */
export default function ShopCategoriesPage() {
  const qc = useQueryClient();
  const { shop } = useMyShops();
  const storeId = shop?.id ?? "";
  const key = ["store-categories", storeId];
  const categories = useQuery({ queryKey: key, queryFn: () => partner.categories(storeId), enabled: !!storeId });
  const tree = useMemo(() => buildTree(categories.data ?? []), [categories.data]);
  const refresh = () => void qc.invalidateQueries({ queryKey: key });

  if (!shop || categories.isLoading) return <Spinner />;
  const counts = { hidden: (categories.data ?? []).filter((c) => c.hidden).length, own: (categories.data ?? []).filter((c) => c.own).length, renamed: (categories.data ?? []).filter((c) => !c.own && c.ration_name && c.name !== c.ration_name).length };
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Shop"]} title="Categories" sub={<>How {shop.name}&apos;s customers browse: rename RATION&apos;s departments, categories and sub categories, hide the ones you do not sell, change their order, and
          add your own. This changes only your shop. Hiding a category takes it out of your menus; its products stay in your listing (remove them on Listing and prices if you
          do not sell them). Put your own items on your own categories when you add or edit them.
        </>}
        tags={<><Tag tone="grey">{counts.renamed} renamed</Tag><Tag tone="grey">{counts.hidden} hidden</Tag><Tag tone="mint">{counts.own} your own</Tag></>}
      />
      {categories.error ? <p className="text-sm text-danger-ink">{describeWorkError(categories.error)}</p> : null}
      <Card title="Add your own department">
        <AddChild storeId={storeId} parent={null} onDone={refresh} />
      </Card>
      {!tree.length && !categories.error ? <EmptyState title="No categories yet" hint="Add your own department above; RATION's appear here once your listing has products." /> : null}
      <ul className="space-y-1">
        {tree.map((n) => <CategoryRow key={`${n.id}:${n.name}:${n.hidden}:${n.sort_order}`} storeId={storeId} node={n} siblings={tree} onChanged={refresh} />)}
      </ul>
    </div>
  );
}
