"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useMemo, useState } from "react";

import { EmptyState, PageHead, Tag } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Select, Spinner, Table } from "@/components/ui";
import { admin, describeError, qk } from "@/lib/api";
import { listCategories, saveCategory, type ConsoleCategory } from "@/lib/console-a";

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const LEVEL_NAME = ["Department", "Category", "Sub category"] as const;
const KEY = [...qk.categories, "full"] as const;

const categoryError = (e: unknown): string => {
  const m = describeError(e);
  if (m === "TOO_DEEP") return "Categories go three levels deep: department › category › sub category. Choose a higher level to put it under.";
  if (m === "CATEGORY_LOOP") return "A category cannot go under itself or one of its own sub categories.";
  if (/categories_slug_key/.test(m)) return "Another category already uses this slug. Change the slug.";
  if (/categories_icon_length|categories_description_length/.test(m)) return "Keep the icon to one emoji and the description under 500 characters.";
  return m;
};

type Node = ConsoleCategory & { level: number; height: number; path: string };

/** Each category's level (1 to 3), how many levels it has under it (itself included) and its path. */
const withLevels = (rows: ConsoleCategory[]): Node[] => {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const kids = new Map<string | null, ConsoleCategory[]>();
  for (const r of rows) kids.set(r.parent_id, [...(kids.get(r.parent_id) ?? []), r]);
  const levelOf = (r: ConsoleCategory): number => {
    let n = 1;
    for (let p = r.parent_id ? byId.get(r.parent_id) : undefined; p && n < 5; p = p.parent_id ? byId.get(p.parent_id) : undefined) n++;
    return n;
  };
  const heightOf = (id: string): number => 1 + Math.max(0, ...(kids.get(id) ?? []).map((c) => heightOf(c.id)));
  const pathOf = (r: ConsoleCategory): string => (r.parent_id && byId.get(r.parent_id) ? `${pathOf(byId.get(r.parent_id)!)} › ${r.name}` : r.name);
  return rows.map((r) => ({ ...r, level: levelOf(r), height: heightOf(r.id), path: pathOf(r) }));
};

/** Tree order: each department, then its categories, each followed by its sub categories. */
const treeOrder = (nodes: Node[]): Node[] => {
  const kids = new Map<string | null, Node[]>();
  for (const n of nodes) kids.set(n.parent_id, [...(kids.get(n.parent_id) ?? []), n]);
  for (const list of kids.values()) list.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const out: Node[] = [];
  const walk = (parent: string | null) => {
    for (const n of kids.get(parent) ?? []) {
      out.push(n);
      walk(n.id);
    }
  };
  walk(null);
  return out;
};

/** What customers see: the picture, else the icon (else the nearest parent's), the name and description. */
function Preview({ f, fallbackIcon }: { f: Partial<ConsoleCategory>; fallbackIcon: string }) {
  return (
    <div className="flex w-40 flex-col items-center gap-1 rounded-card border border-line bg-sunken p-3 text-center">
      {f.image_url ? <Image src={f.image_url} alt="" width={64} height={64} className="h-16 w-16 rounded-lg object-cover" unoptimized /> : <span className="text-4xl" aria-hidden>{f.icon?.trim() || fallbackIcon}</span>}
      <span className="text-sm font-semibold">{f.name || "Name"}</span>
      {f.description ? <span className="line-clamp-3 text-xs text-muted">{f.description}</span> : null}
    </div>
  );
}

function CategoryForm({ initial, nodes, onDone }: { initial: Partial<ConsoleCategory>; nodes: Node[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const self = nodes.find((n) => n.id === initial.id);
  const height = self?.height ?? 1;
  // A parent leaves room for this category and the levels under it; never itself or one of its own.
  const below = useMemo(() => {
    const ids = new Set<string>(initial.id ? [initial.id] : []);
    for (let grew = true; grew; ) {
      grew = false;
      for (const n of nodes) if (n.parent_id && ids.has(n.parent_id) && !ids.has(n.id)) { ids.add(n.id); grew = true; }
    }
    return ids;
  }, [nodes, initial.id]);
  const parents = treeOrder(nodes).filter((n) => !below.has(n.id) && n.level + height <= 3);
  const parent = nodes.find((n) => n.id === f.parent_id);
  const level = parent ? parent.level + 1 : 1;
  const fallbackIcon = (() => {
    for (let p = parent; p; p = nodes.find((n) => n.id === p!.parent_id)) if (p.icon) return p.icon;
    return "🛍️";
  })();

  const save = useMutation({
    mutationFn: () =>
      saveCategory({
        ...f,
        name: (f.name ?? "").trim(),
        slug: f.slug || slugify(f.name ?? ""),
        parent_id: f.parent_id || null,
        sort_order: f.sort_order ?? 0,
        is_active: f.is_active ?? true,
        icon: f.icon?.trim() || null,
        description: f.description?.trim() || null,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.categories });
      onDone();
    },
    onError: (e) => setError(categoryError(e)),
  });
  const upload = async (file: File) => {
    setUploading(true);
    try {
      setF({ ...f, image_url: await admin.uploadImage("product-images", file, `category-${f.slug || "new"}-${Date.now()}.${file.name.split(".").pop()}`) });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setUploading(false);
    }
  };
  return (
    <form className="grid gap-3 md:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value, slug: initial.id ? f.slug : slugify(e.target.value) })} required maxLength={80} />
      <Field label="Slug (in the web address)" value={f.slug ?? ""} onChange={(e) => setF({ ...f, slug: e.target.value })} />
      <div className="row-span-4 hidden md:block"><p className="mb-1 text-sm font-medium">Preview</p><Preview f={f} fallbackIcon={fallbackIcon} /></div>
      <Select label={`Under (this is a ${LEVEL_NAME[level - 1]?.toLowerCase() ?? "category"})`} value={f.parent_id ?? ""} onChange={(e) => setF({ ...f, parent_id: e.target.value || null })}>
        <option value="">Nothing: a department (top level)</option>
        {parents.map((p) => <option key={p.id} value={p.id}>{p.path}</option>)}
      </Select>
      <Field label="Sort order" value={String(f.sort_order ?? 0)} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) || 0 })} inputMode="numeric" />
      <Field label="Icon (optional: one emoji, shown when there is no picture)" value={f.icon ?? ""} onChange={(e) => setF({ ...f, icon: e.target.value })} maxLength={16} placeholder={fallbackIcon} />
      <div className="space-y-1 text-sm">
        <span className="font-medium">Picture (optional)</span>
        <div className="flex h-10 items-center gap-3">
          <label className="cursor-pointer font-semibold text-primary-ink">{uploading ? "Uploading…" : f.image_url ? "Change picture" : "Upload picture"}<input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} /></label>
          {f.image_url ? <button type="button" className="text-danger-ink underline" onClick={() => setF({ ...f, image_url: null })}>Remove</button> : null}
        </div>
      </div>
      <label className="block space-y-1 text-sm md:col-span-2">
        <span className="font-medium">Description (optional)</span>
        <textarea value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} rows={2} maxLength={500} className="w-full rounded-lg border border-line bg-card p-2 text-sm outline-none focus:border-primary-ink" placeholder="A line about what is in it" />
      </label>
      <div className="md:hidden"><p className="mb-1 text-sm font-medium">Preview</p><Preview f={f} fallbackIcon={fallbackIcon} /></div>
      <div className="md:col-span-2"><Checkbox label="Active (customers see it)" checked={f.is_active ?? true} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /></div>
      {error ? <p className="text-sm text-danger-ink md:col-span-3">{error}</p> : null}
      <div className="flex gap-2 md:col-span-3"><Button type="submit" loading={save.isPending}>Save</Button><Button type="button" variant="ghost" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

/** RATION's categories, three levels deep: department › category › sub category. */
export default function CategoriesPage() {
  const categories = useQuery({ queryKey: KEY, queryFn: listCategories });
  const nodes = useMemo(() => withLevels(categories.data ?? []), [categories.data]);
  const rows = useMemo(() => treeOrder(nodes), [nodes]);
  const [editing, setEditing] = useState<Partial<ConsoleCategory> | null>(null);
  const [filter, setFilter] = useState("");
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const hidden = (n: Node): boolean => {
    for (let p = nodes.find((x) => x.id === n.parent_id); p; p = nodes.find((x) => x.id === p!.parent_id)) if (shut.has(p.id)) return true;
    return false;
  };
  const shown = filter.trim() ? rows.filter((n) => n.path.toLowerCase().includes(filter.trim().toLowerCase())) : rows.filter((n) => !hidden(n));
  const addUnder = (parent: Node | null) => {
    const siblings = nodes.filter((n) => n.parent_id === (parent?.id ?? null));
    setEditing({ name: "", slug: "", parent_id: parent?.id ?? null, sort_order: siblings.length + 1, is_active: true, icon: null, description: null, image_url: null });
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main"]} title="Categories" sub="Three levels: department › category › sub category. Products sit on sub categories. Icon, picture and description are optional."
        actions={<>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search categories" aria-label="Search categories" className="h-10 rounded-btn border border-line bg-card px-3 text-sm" />
          <Button onClick={() => addUnder(null)}>+ New department</Button>
        </>} />
      {editing ? <Card title={editing.id ? `Edit ${editing.name}` : "New category"}><CategoryForm key={editing.id ?? `new-${editing.parent_id ?? "top"}`} initial={editing} nodes={nodes} onDone={() => setEditing(null)} /></Card> : null}
      {categories.isLoading ? <Spinner /> : categories.error ? <p className="text-sm text-danger-ink">{describeError(categories.error)}</p> : !shown.length ? (
        filter.trim() ? <EmptyState title="No category matches" hint="Try another word, or clear the search." /> : <EmptyState title="No departments yet" hint="Start with + New department; categories and sub categories go under it." />
      ) : (
        <Card><Table head={["Category", "Level", "Order", "Active", ""]}>
          {shown.map((c) => {
            const kids = nodes.some((n) => n.parent_id === c.id);
            return (
              <tr key={c.id}>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2" style={{ paddingLeft: filter.trim() ? 0 : (c.level - 1) * 24 }}>
                    {kids && !filter.trim() ? (
                      <button type="button" className="w-4 text-muted" aria-label={shut.has(c.id) ? `Open ${c.name}` : `Close ${c.name}`} onClick={() => setShut((s) => { const x = new Set(s); if (x.has(c.id)) x.delete(c.id); else x.add(c.id); return x; })}>{shut.has(c.id) ? "▸" : "▾"}</button>
                    ) : <span className="w-4" />}
                    {c.image_url ? <Image src={c.image_url} alt="" width={24} height={24} className="h-6 w-6 rounded object-cover" unoptimized /> : <span aria-hidden>{c.icon ?? ""}</span>}
                    <span className={c.level === 1 ? "font-black" : c.level === 3 ? "text-muted" : "font-bold"}>{filter.trim() ? c.path : c.name}</span>
                  </span>
                  {c.description ? <span className="block truncate text-xs text-muted" style={{ paddingLeft: filter.trim() ? 0 : (c.level - 1) * 24 + 24 }}>{c.description}</span> : null}
                </td>
                <td className="px-3 py-2 text-muted">{LEVEL_NAME[c.level - 1] ?? "—"}</td>
                <td className="px-3 py-2">{c.sort_order}</td>
                <td className="px-3 py-2">{c.is_active ? <Tag tone="mint">Yes</Tag> : <Tag tone="grey">No</Tag>}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {c.level < 3 ? <Button size="sm" variant="ghost" className="font-bold text-primary-ink" onClick={() => addUnder(c)}>+ {LEVEL_NAME[c.level]}</Button> : null}
                  <Button size="sm" variant="secondary" onClick={() => setEditing(c)}>Edit</Button>
                </td>
              </tr>
            );
          })}
        </Table></Card>
      )}
    </div>
  );
}
