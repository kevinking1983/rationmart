"use client";

import { DISH_CUISINES, MEAL_LABEL, MEALS, dishSlug, splitWords, type AdminDish, type DishInput, type DishSettings, type DishUnit, type Meal } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { MatchPreview, ShelfSelect, UnitSelect, useShelfOptions } from "@/components/dish-match";
import { SettingChanges } from "@/components/setting-changes";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { AiBadge, Button, Card, Checkbox, Field, Spinner, Table, fmtDate } from "@/components/ui";
import { describeDishError, dishesAdmin } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

// Console > Catalogue > Dishes (dishes build, 0119): the recipe book behind "You're close to these
// dishes", Cook tonight and a week of meals. A fixed rule on each customer's own purchases, not AI;
// the team writes and reviews every dish here.

const KEY = ["admin-dishes"] as const;

interface IngredientDraft {
  label: string;
  words: string;
  category_slug: string;
  not_words: string;
  per_person: string;
  unit: DishUnit;
  optional: boolean;
  basic: boolean;
  keeps_days: string;
}

interface DishDraft {
  id?: string;
  slug: string;
  name: string;
  short_line: string;
  cuisine: string;
  meals: Meal[];
  is_veg: boolean;
  serves: string;
  minutes: string;
  photo_url: string;
  sort_order: string;
  active: boolean;
  ingredients: IngredientDraft[];
}

const emptyIngredient = (): IngredientDraft => ({ label: "", words: "", category_slug: "", not_words: "", per_person: "", unit: "g", optional: false, basic: false, keeps_days: "" });

const toDraft = (d: AdminDish | null): DishDraft => d ? {
  id: d.id, slug: d.slug, name: d.name, short_line: d.short_line ?? "", cuisine: d.cuisine, meals: d.meals, is_veg: d.is_veg,
  serves: String(d.serves), minutes: d.minutes ? String(d.minutes) : "", photo_url: d.photo_url ?? "", sort_order: String(d.sort_order), active: d.active,
  ingredients: d.ingredients.map((i) => ({
    label: i.label, words: i.words.join(", "), category_slug: i.category_slug ?? "", not_words: i.not_words.join(", "), per_person: String(i.per_person),
    unit: i.unit, optional: i.optional, basic: i.basic, keeps_days: i.keeps_days ? String(i.keeps_days) : "",
  })),
} : {
  slug: "", name: "", short_line: "", cuisine: DISH_CUISINES[0], meals: ["lunch"], is_veg: true, serves: "4", minutes: "", photo_url: "", sort_order: "100",
  active: true, ingredients: [emptyIngredient()],
};

const fromDraft = (d: DishDraft): DishInput => {
  if (!d.name.trim()) throw new Error("Give the dish a name.");
  if (!d.meals.length) throw new Error("Choose at least one meal.");
  const ingredients = d.ingredients.filter((i) => i.label.trim() || i.words.trim());
  if (!ingredients.length) throw new Error("Add at least one ingredient.");
  for (const i of ingredients) {
    if (!i.label.trim()) throw new Error("Every ingredient needs a name customers read.");
    if (!splitWords(i.words).length && !i.category_slug) throw new Error(`${i.label}: give its product words or a shelf.`);
    if (!(Number(i.per_person) > 0)) throw new Error(`${i.label}: give the quantity per person.`);
  }
  return {
    id: d.id, slug: d.slug.trim() || dishSlug(d.name), name: d.name.trim(), short_line: d.short_line.trim() || null, cuisine: d.cuisine.trim(),
    meals: d.meals, is_veg: d.is_veg, serves: Number(d.serves) || 4, minutes: Number(d.minutes) || null, photo_url: d.photo_url.trim() || null,
    sort_order: Number(d.sort_order) || 100, active: d.active,
    ingredients: ingredients.map((i) => ({
      label: i.label.trim(), words: splitWords(i.words), category_slug: i.category_slug || null, not_words: splitWords(i.not_words),
      per_person: Number(i.per_person), unit: i.unit, optional: i.optional, basic: i.basic, keeps_days: Number(i.keeps_days) || null,
    })),
  };
};

function SettingsCard({ settings }: { settings: DishSettings }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ recent_days: String(settings.recent_days), max_to_add: String(settings.max_to_add), min_have: String(settings.min_have), festival_days: String(settings.festival_days) });
  const [msg, setMsg] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => dishesAdmin.saveSettings({ recent_days: Number(form.recent_days), max_to_add: Number(form.max_to_add), min_have: Number(form.min_have), festival_days: Number(form.festival_days) }),
    onSuccess: () => { setMsg("Saved."); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => setMsg(describeDishError(e)),
  });
  const num = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value.replace(/\D/g, "") });
  return (
    <Card title="Rules">
      <p className="mb-3 text-sm text-muted">
        Something a customer bought counts as still at home for this many days; fresh items only as long as they keep (the product&apos;s shelf life or the ingredient&apos;s own days, whichever is shorter).
        &quot;You&apos;re close to these dishes&quot; shows a dish when the customer has at least the fewest ingredients below, more than they need, and needs no more than the most items to add, all in stock.
      </p>
      <form className="grid gap-2 sm:grid-cols-5 sm:items-end" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }}>
        <Field label="At home for (days, 14 to 90)" inputMode="numeric" value={form.recent_days} onChange={num("recent_days")} />
        <Field label="Most items to add (1 to 5)" inputMode="numeric" value={form.max_to_add} onChange={num("max_to_add")} />
        <Field label="Fewest at home (1 to 6)" inputMode="numeric" value={form.min_have} onChange={num("min_have")} />
        <Field label="Festival shows (days before)" inputMode="numeric" value={form.festival_days} onChange={num("festival_days")} />
        <Button type="submit" loading={save.isPending}>Save</Button>
      </form>
      {msg ? <p className="mt-2 text-sm">{msg}</p> : null}
      <p className="mt-2 text-xs text-muted">Last changed {fmtDate(settings.updated_at)}{settings.updated_by_name ? ` by ${settings.updated_by_name}` : ""}.</p>
      <SettingChanges setting="dishes" />
    </Card>
  );
}

function Editor({ dish, onDone }: { dish: AdminDish | null; onDone: () => void }) {
  const qc = useQueryClient();
  const shelves = useShelfOptions();
  const [d, setD] = useState<DishDraft>(() => toDraft(dish));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => dishesAdmin.saveDish(fromDraft(d)),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: KEY }); onDone(); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : describeDishError(e)),
  });
  const setIng = (n: number, patch: Partial<IngredientDraft>) => setD({ ...d, ingredients: d.ingredients.map((i, k) => (k === n ? { ...i, ...patch } : i)) });
  const move = (n: number, by: number) => {
    const list = [...d.ingredients];
    const [x] = list.splice(n, 1);
    list.splice(Math.max(0, Math.min(list.length, n + by)), 0, x);
    setD({ ...d, ingredients: list });
  };
  return (
    <Card title={dish ? `Edit ${dish.name}` : "New dish"} actions={<Button variant="ghost" size="sm" onClick={onDone}>Close</Button>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate(); }}>
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value, slug: dish ? d.slug : dishSlug(e.target.value) })} placeholder="Tomato pappu" />
          <Field label="Short name for links (slug)" value={d.slug} onChange={(e) => setD({ ...d, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Cuisine</span>
            <input list="dish-cuisines" value={d.cuisine} onChange={(e) => setD({ ...d, cuisine: e.target.value })} className="h-10 w-full rounded-lg border border-line bg-card px-3 text-sm" />
            <datalist id="dish-cuisines">{DISH_CUISINES.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <div className="sm:col-span-3"><Field label="Short line customers read" value={d.short_line} onChange={(e) => setD({ ...d, short_line: e.target.value })} placeholder="Toor dal cooked with ripe tomatoes, a Telugu lunch staple" maxLength={140} /></div>
          <Field label="Starts at (people)" inputMode="numeric" value={d.serves} onChange={(e) => setD({ ...d, serves: e.target.value.replace(/\D/g, "") })} />
          <Field label="About (minutes)" inputMode="numeric" value={d.minutes} onChange={(e) => setD({ ...d, minutes: e.target.value.replace(/\D/g, "") })} />
          <Field label="Order (lower first)" inputMode="numeric" value={d.sort_order} onChange={(e) => setD({ ...d, sort_order: e.target.value.replace(/\D/g, "") })} />
          <div className="sm:col-span-3"><Field label="Photo link (optional; RationMart's own or openly licensed)" value={d.photo_url} onChange={(e) => setD({ ...d, photo_url: e.target.value })} /></div>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="font-medium">Meals</span>
          {MEALS.map((m) => <Checkbox key={m} label={MEAL_LABEL[m]} checked={d.meals.includes(m)} onChange={(e) => setD({ ...d, meals: e.target.checked ? [...d.meals, m] : d.meals.filter((x) => x !== m) })} />)}
          <Checkbox label="Vegetarian" checked={d.is_veg} onChange={(e) => setD({ ...d, is_veg: e.target.checked })} />
          <Checkbox label="Switched on" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} />
        </div>

        <div>
          <h3 className="font-semibold">Ingredients</h3>
          <p className="mb-2 text-xs text-muted">
            Per person, as a home cook measures it. Product words: a product matches when every word of one of them starts a word of its name or tags (comma between names: &quot;toor dal, arhar dal&quot;); a shelf narrows it; &quot;not&quot; words leave products out (&quot;cherry&quot; for tomatoes).
            Garnish and kitchen basics (salt, oil, turmeric) are listed but never counted as missing. Fresh items: the days they keep at home.
          </p>
          <div className="space-y-3">
            {d.ingredients.map((i, n) => (
              <div key={n} className="rounded-lg border border-line-soft p-2">
                <div className="grid gap-2 sm:grid-cols-[1.2fr_1.6fr_1.4fr_1.2fr_5rem_7rem_5rem]">
                  <Field aria-label="Name customers read" placeholder="Curry leaves" value={i.label} onChange={(e) => setIng(n, { label: e.target.value })} />
                  <Field aria-label="Product words" placeholder="curry leaves" value={i.words} onChange={(e) => setIng(n, { words: e.target.value })} />
                  <ShelfSelect value={i.category_slug} onChange={(v) => setIng(n, { category_slug: v })} options={shelves} />
                  <Field aria-label="Not words" placeholder="not: paste" value={i.not_words} onChange={(e) => setIng(n, { not_words: e.target.value })} />
                  <Field aria-label="Per person" placeholder="per person" inputMode="decimal" value={i.per_person} onChange={(e) => setIng(n, { per_person: e.target.value.replace(/[^\d.]/g, "") })} />
                  <UnitSelect value={i.unit} onChange={(v) => setIng(n, { unit: v })} />
                  <Field aria-label="Keeps (days)" placeholder="keeps days" inputMode="numeric" value={i.keeps_days} onChange={(e) => setIng(n, { keeps_days: e.target.value.replace(/\D/g, "") })} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <Checkbox label="Garnish (optional)" checked={i.optional} onChange={(e) => setIng(n, { optional: e.target.checked })} />
                  <Checkbox label="Kitchen basic" checked={i.basic} onChange={(e) => setIng(n, { basic: e.target.checked })} />
                  <button type="button" className="text-xs text-primary-ink" onClick={() => move(n, -1)} disabled={n === 0}>Up</button>
                  <button type="button" className="text-xs text-primary-ink" onClick={() => move(n, 1)} disabled={n === d.ingredients.length - 1}>Down</button>
                  <button type="button" className="text-xs text-danger-ink" onClick={() => setD({ ...d, ingredients: d.ingredients.filter((_, k) => k !== n) })}>Remove</button>
                  <MatchPreview draft={i} />
                </div>
              </div>
            ))}
          </div>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => setD({ ...d, ingredients: [...d.ingredients, emptyIngredient()] })}>Add ingredient</Button>
        </div>
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" loading={save.isPending}>Save dish</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

export default function DishesPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: dishesAdmin.dishes, enabled: adminUser });
  const [editing, setEditing] = useState<AdminDish | "new" | null>(null);
  const [filter, setFilter] = useState("");
  const [toReview, setToReview] = useState(false);
  // console2 build (p30): Switch and Reviewed used to fail without a word; now they say why.
  const [rowError, setRowError] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (d: AdminDish) => dishesAdmin.setDishActive(d.id, !d.active),
    onSuccess: () => { setRowError(null); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e, d) => setRowError(`${d.name} could not be switched ${d.active ? "off" : "on"}: ${describeDishError(e)}`),
  });
  const reviewed = useMutation({
    mutationFn: (d: AdminDish) => dishesAdmin.markDishReviewed(d.id),
    onSuccess: () => { setRowError(null); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e, d) => setRowError(`${d.name} could not be marked reviewed: ${describeDishError(e)}`),
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Dishes" />;
  const waiting = (q.data?.dishes ?? []).filter((d) => !d.reviewed_at).length;
  const shown = (q.data?.dishes ?? []).filter((d) => !toReview || !d.reviewed_at).filter((d) => !filter || `${d.name} ${d.cuisine} ${d.ingredients.map((i) => i.label).join(" ")}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="max-w-6xl space-y-4">
      <PageHead crumbs={["Main"]} title="Dishes" sub={<p>
          The recipe book behind &quot;You&apos;re close to these dishes&quot;, Cook tonight and a week of meals in the app and website. A fixed rule on each customer&apos;s own purchases (not AI):
          customers see their own suggestions only, and add items themselves. Changes apply straight away.
        </p>} />
      {q.isLoading ? <Spinner /> : q.error ? <p className="text-danger-ink">{describeDishError(q.error)}</p> : (
        <>
          {q.data ? <SettingsCard key={q.data.settings.updated_at} settings={q.data.settings} /> : null}
          {editing ? <Editor key={editing === "new" ? "new" : editing.id} dish={editing === "new" ? null : editing} onDone={() => setEditing(null)} /> : null}
          <Card title={`Recipe book (${q.data?.dishes.filter((d) => d.active).length ?? 0} on)`} actions={<Button size="sm" onClick={() => setEditing("new")}>New dish</Button>}>
            <div className="mb-2 flex flex-wrap items-center gap-4">
              <div className="w-64"><Field aria-label="Find a dish" placeholder="Find a dish or ingredient" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
              <Checkbox label={`To review only (${waiting})`} checked={toReview} onChange={(e) => setToReview(e.target.checked)} />
            </div>
            {waiting ? <p className="mb-2 text-xs text-muted">The starting recipe book was researched for the team: check each dish (names, quantities per person, what it matches) and press Reviewed, or edit and save it. Dishes still to review carry the AI mark.</p> : null}
            {rowError ? <p role="alert" className="mb-2 rounded-box border border-danger bg-danger-tint px-3 py-2 text-sm text-danger-ink">{rowError}</p> : null}
            {!shown.length ? (q.data?.dishes.length ? <EmptyState compact title="No dish matches" hint="Clear the search or untick To review only." /> : <EmptyState title="No dishes yet" hint="Add the first with New dish." />) : <Table head={["Dish", "Cuisine", "Meals", "Ingredients", "Checked", "", ""]}>
              {shown.map((d) => (
                <tr key={d.id} className={d.active ? "" : "text-muted"}>
                  <td className="px-3 py-1.5"><span className="font-bold">{d.name}</span>{d.is_veg ? null : <span className="ml-1 text-xs text-danger-ink">non-veg</span>}<span className="block text-xs text-muted">{d.short_line}</span></td>
                  <td className="px-3 py-1.5 text-xs">{d.cuisine}</td>
                  <td className="px-3 py-1.5 text-xs">{d.meals.map((m) => MEAL_LABEL[m]).join(", ")}</td>
                  <td className="px-3 py-1.5 text-xs">{d.ingredients.filter((i) => !i.optional && !i.basic).map((i) => i.label).join(", ")}</td>
                  <td className="px-3 py-1.5 text-xs">
                    {d.reviewed_at ? <>{fmtDate(d.reviewed_at)}{d.reviewed_by_name ? ` · ${d.reviewed_by_name}` : ""}</> : (
                      // The seeded (researched) dish waits for a person's check: marked AI (company rule).
                      <span className="inline-flex flex-wrap items-center gap-1"><AiBadge /><span className="font-semibold text-gold-ink">To review</span> <button className="font-bold text-primary-ink underline disabled:opacity-50" disabled={reviewed.isPending && reviewed.variables?.id === d.id} onClick={() => reviewed.mutate(d)}>Reviewed</button></span>
                    )}
                  </td>
                  <td className="px-3 py-1.5"><button className="text-xs font-bold text-primary-ink underline" onClick={() => { setEditing(d); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button></td>
                  <td className="px-3 py-1.5 text-right"><button className="text-xs font-bold text-primary-ink underline disabled:opacity-50" disabled={toggle.isPending && toggle.variables?.id === d.id} onClick={() => toggle.mutate(d)}>{d.active ? "Switch off" : "Switch on"}</button></td>
                </tr>
              ))}
            </Table>}
          </Card>
        </>
      )}
    </div>
  );
}
