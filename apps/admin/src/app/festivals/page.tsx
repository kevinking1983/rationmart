"use client";

import { dishSlug, splitWords, type AdminFestival, type DishUnit, type FestivalInput } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { MatchPreview, ShelfSelect, UnitSelect, useShelfOptions } from "@/components/dish-match";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Spinner, Table, fmtDate } from "@/components/ui";
import { describeDishError, dishesAdmin } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

// Console > Catalogue > Festivals (dishes build, 0119): Hyderabad's festivals behind the festival
// planner and the home "season" row. One main day a year, entered only when the team is sure of it
// (the government's holiday list, a published calendar); a moon-sighted day says so in its note.

const KEY = ["admin-festivals"] as const;

interface ItemDraft {
  label: string;
  words: string;
  category_slug: string;
  not_words: string;
  quantity: string;
  unit: DishUnit;
  optional: boolean;
}

interface FestivalDraft {
  id?: string;
  slug: string;
  name: string;
  short_line: string;
  region: string;
  sort_order: string;
  active: boolean;
  dates: { day: string; note: string }[];
  items: ItemDraft[];
  dish_ids: string[];
}

const emptyItem = (): ItemDraft => ({ label: "", words: "", category_slug: "", not_words: "", quantity: "", unit: "g", optional: false });

const toDraft = (f: AdminFestival | null): FestivalDraft => f ? {
  id: f.id, slug: f.slug, name: f.name, short_line: f.short_line ?? "", region: f.region, sort_order: String(f.sort_order), active: f.active,
  dates: f.dates.map((d) => ({ day: d.day, note: d.note ?? "" })),
  items: f.items.map((i) => ({ label: i.label, words: i.words.join(", "), category_slug: i.category_slug ?? "", not_words: i.not_words.join(", "), quantity: String(i.quantity), unit: i.unit, optional: i.optional })),
  dish_ids: f.dish_ids,
} : { slug: "", name: "", short_line: "", region: "Hyderabad", sort_order: "100", active: true, dates: [{ day: "", note: "" }], items: [emptyItem()], dish_ids: [] };

const fromDraft = (f: FestivalDraft): FestivalInput => {
  if (!f.name.trim()) throw new Error("Give the festival a name.");
  const items = f.items.filter((i) => i.label.trim() || i.words.trim());
  for (const i of items) {
    if (!i.label.trim()) throw new Error("Every item needs a name customers read.");
    if (!splitWords(i.words).length && !i.category_slug) throw new Error(`${i.label}: give its product words or a shelf.`);
    if (!(Number(i.quantity) > 0)) throw new Error(`${i.label}: give the quantity for a family of 4.`);
  }
  return {
    id: f.id, slug: f.slug.trim() || dishSlug(f.name), name: f.name.trim(), short_line: f.short_line.trim() || null, region: f.region.trim() || "Hyderabad",
    sort_order: Number(f.sort_order) || 100, active: f.active,
    dates: f.dates.filter((d) => d.day).map((d) => ({ day: d.day, note: d.note.trim() || null })),
    items: items.map((i) => ({ label: i.label.trim(), words: splitWords(i.words), category_slug: i.category_slug || null, not_words: splitWords(i.not_words), quantity: Number(i.quantity), unit: i.unit, optional: i.optional })),
    dish_ids: f.dish_ids,
  };
};

function Editor({ festival, onDone }: { festival: AdminFestival | null; onDone: () => void }) {
  const qc = useQueryClient();
  const shelves = useShelfOptions();
  const dishes = useQuery({ queryKey: ["admin-dishes"], queryFn: dishesAdmin.dishes });
  const [f, setF] = useState<FestivalDraft>(() => toDraft(festival));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => dishesAdmin.saveFestival(fromDraft(f)),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: KEY }); onDone(); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : describeDishError(e)),
  });
  const setItem = (n: number, patch: Partial<ItemDraft>) => setF({ ...f, items: f.items.map((i, k) => (k === n ? { ...i, ...patch } : i)) });
  const setDate = (n: number, patch: Partial<{ day: string; note: string }>) => setF({ ...f, dates: f.dates.map((d, k) => (k === n ? { ...d, ...patch } : d)) });
  return (
    <Card title={festival ? `Edit ${festival.name}` : "New festival"} actions={<Button variant="ghost" size="sm" onClick={onDone}>Close</Button>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate(); }}>
        <div className="grid gap-2 sm:grid-cols-4">
          <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: festival ? f.slug : dishSlug(e.target.value) })} placeholder="Sankranti" />
          <Field label="Short name for links (slug)" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
          <Field label="Region" value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} />
          <Field label="Order (lower first)" inputMode="numeric" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: e.target.value.replace(/\D/g, "") })} />
          <div className="sm:col-span-4"><Field label="Short line customers read" value={f.short_line} maxLength={160} onChange={(e) => setF({ ...f, short_line: e.target.value })} /></div>
        </div>
        <Checkbox label="Switched on" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />

        <div>
          <h3 className="font-semibold">Main day each year</h3>
          <p className="mb-2 text-xs text-muted">Only a day you are sure of (the government&apos;s holiday list or a published calendar). Leave a year out rather than guess. For a moon-sighted day, say so in the note.</p>
          <div className="space-y-2">
            {f.dates.map((d, n) => (
              <div key={n} className="grid gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-center">
                <Field aria-label="Day" type="date" value={d.day} onChange={(e) => setDate(n, { day: e.target.value })} />
                <Field aria-label="Note" placeholder="Note (optional)" value={d.note} onChange={(e) => setDate(n, { note: e.target.value })} />
                <button type="button" className="text-xs text-danger-ink" onClick={() => setF({ ...f, dates: f.dates.filter((_, k) => k !== n) })}>Remove</button>
              </div>
            ))}
          </div>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => setF({ ...f, dates: [...f.dates, { day: "", note: "" }] })}>Add a year</Button>
        </div>

        <div>
          <h3 className="font-semibold">Festive list (for a family of 4)</h3>
          <p className="mb-2 text-xs text-muted">Scaled to the people the customer chooses. Product words and shelf as for dishes. &quot;Not every home&quot; items are listed but not ticked.</p>
          <div className="space-y-3">
            {f.items.map((i, n) => (
              <div key={n} className="rounded-lg border border-line-soft p-2">
                <div className="grid gap-2 sm:grid-cols-[1.2fr_1.6fr_1.4fr_1.2fr_6rem_7rem]">
                  <Field aria-label="Name customers read" placeholder="Jaggery" value={i.label} onChange={(e) => setItem(n, { label: e.target.value })} />
                  <Field aria-label="Product words" placeholder="jaggery" value={i.words} onChange={(e) => setItem(n, { words: e.target.value })} />
                  <ShelfSelect value={i.category_slug} onChange={(v) => setItem(n, { category_slug: v })} options={shelves} />
                  <Field aria-label="Not words" placeholder="not: powder" value={i.not_words} onChange={(e) => setItem(n, { not_words: e.target.value })} />
                  <Field aria-label="Quantity" placeholder="for 4" inputMode="decimal" value={i.quantity} onChange={(e) => setItem(n, { quantity: e.target.value.replace(/[^\d.]/g, "") })} />
                  <UnitSelect value={i.unit} onChange={(v) => setItem(n, { unit: v })} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <Checkbox label="Not every home" checked={i.optional} onChange={(e) => setItem(n, { optional: e.target.checked })} />
                  <button type="button" className="text-xs text-danger-ink" onClick={() => setF({ ...f, items: f.items.filter((_, k) => k !== n) })}>Remove</button>
                  <MatchPreview draft={i} />
                </div>
              </div>
            ))}
          </div>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => setF({ ...f, items: [...f.items, emptyItem()] })}>Add item</Button>
        </div>

        <div>
          <h3 className="font-semibold">Festival recipes</h3>
          <div className="mt-1 flex flex-wrap gap-3">
            {(dishes.data?.dishes ?? []).filter((d) => d.active || f.dish_ids.includes(d.id)).map((d) => (
              <Checkbox key={d.id} label={d.name} checked={f.dish_ids.includes(d.id)}
                onChange={(e) => setF({ ...f, dish_ids: e.target.checked ? [...f.dish_ids, d.id] : f.dish_ids.filter((x) => x !== d.id) })} />
            ))}
          </div>
        </div>
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" loading={save.isPending}>Save festival</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

const nextDay = (f: AdminFestival): string | null => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return f.dates.map((d) => d.day).filter((d) => d >= today).sort()[0] ?? null;
};
const dayText = (day: string) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default function FestivalsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: dishesAdmin.festivals, enabled: adminUser });
  const [editing, setEditing] = useState<AdminFestival | "new" | null>(null);
  // console2 build (p30): Switch and Reviewed used to fail without a word; now they say why.
  const [rowError, setRowError] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (f: AdminFestival) => dishesAdmin.setFestivalActive(f.id, !f.active),
    onSuccess: () => { setRowError(null); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e, f) => setRowError(`${f.name} could not be switched ${f.active ? "off" : "on"}: ${describeDishError(e)}`),
  });
  const reviewed = useMutation({
    mutationFn: (f: AdminFestival) => dishesAdmin.markFestivalReviewed(f.id),
    onSuccess: () => { setRowError(null); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e, f) => setRowError(`${f.name} could not be marked reviewed: ${describeDishError(e)}`),
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Festivals" />;
  return (
    <div className="max-w-6xl space-y-4">
      <PageHead crumbs={["Main"]} title="Festivals" sub={<p>
          The festival planner in the app and website, and the home &quot;season&quot; row a few weeks before each festival (the days are under Dishes &gt; Rules).
          Customers see the festive list for their family, its recipes and what they bought last time (their own orders only). Not AI.
        </p>} />
      {editing ? <Editor key={editing === "new" ? "new" : editing.id} festival={editing === "new" ? null : editing} onDone={() => setEditing(null)} /> : null}
      {q.isLoading ? <Spinner /> : q.error ? <p className="text-danger-ink">{describeDishError(q.error)}</p> : (
        <Card title="Festivals" actions={<Button size="sm" onClick={() => setEditing("new")}>New festival</Button>}>
          {rowError ? <p role="alert" className="mb-2 rounded-box border border-danger bg-danger-tint px-3 py-2 text-sm text-danger-ink">{rowError}</p> : null}
          {!q.data?.length ? <EmptyState title="No festivals yet" hint="Add the first with New festival." /> : <Table head={["Festival", "Region", "Next day", "Days set", "Items", "Checked", "", ""]}>
            {(q.data ?? []).map((f) => {
              const next = nextDay(f);
              return (
                <tr key={f.id} className={f.active ? "" : "text-muted"}>
                  <td className="px-3 py-1.5"><span className="font-bold">{f.name}</span><span className="block text-xs text-muted">{f.short_line}</span></td>
                  <td className="px-3 py-1.5 text-xs">{f.region}</td>
                  <td className="px-3 py-1.5 text-xs">{next ? dayText(next) : <span className="text-danger-ink">No coming day set</span>}</td>
                  <td className="px-3 py-1.5 text-xs">{f.dates.map((d) => d.day.slice(0, 4)).join(", ")}</td>
                  <td className="px-3 py-1.5 text-xs">{f.items.length}</td>
                  <td className="px-3 py-1.5 text-xs">
                    {f.reviewed_at ? <>{fmtDate(f.reviewed_at)}{f.reviewed_by_name ? ` · ${f.reviewed_by_name}` : ""}</> : (
                      <><span className="font-semibold text-gold-ink">To review</span> <button className="font-bold text-primary-ink underline disabled:opacity-50" disabled={reviewed.isPending && reviewed.variables?.id === f.id} onClick={() => reviewed.mutate(f)}>Reviewed</button></>
                    )}
                  </td>
                  <td className="px-3 py-1.5"><button className="text-xs font-bold text-primary-ink underline" onClick={() => { setEditing(f); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button></td>
                  <td className="px-3 py-1.5 text-right"><button className="text-xs font-bold text-primary-ink underline disabled:opacity-50" disabled={toggle.isPending && toggle.variables?.id === f.id} onClick={() => toggle.mutate(f)}>{f.active ? "Switch off" : "Switch on"}</button></td>
                </tr>
              );
            })}
          </Table>}
        </Card>
      )}
    </div>
  );
}
