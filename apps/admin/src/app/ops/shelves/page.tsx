"use client";

import { SHELF_LISTS, SHELF_LIST_LABEL, SHELF_STATUS_LABEL, isOff, type ShelfGuideItem, type ShelfGuideView, type ShelfList, type ShelfSettings, type StaffShelfLists } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { AiSuggestion } from "@/components/ai";
import { Button, Card, Field, Select, Spinner, fmtDate } from "@/components/ui";
import { SettingChanges } from "@/components/setting-changes";
import { describeShelfGuideError, shelf } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { isAdmin, useAuth } from "@/stores/auth";

const weekOf = (day: string) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** How many unchanged items a list shows before "Show all". */
const SHORT = 30;

/** "New this week: move to Easy reach" and its kind. */
function changeText(change: "new" | "moved" | null, list: ShelfList): string | null {
  if (change === "moved") return `New this week: move to ${SHELF_LIST_LABEL[list]}`;
  if (change === "new") return `New this week: put in ${SHELF_LIST_LABEL[list]}`;
  return null;
}

function ItemNotes({ heavy, cold }: { heavy: boolean; cold: "chilled" | "frozen" | null }) {
  return (
    <>
      {heavy ? <span className="rounded bg-surface-muted px-1.5 py-0.5 text-xs font-semibold">Heavy: keep low</span> : null}
      {cold === "frozen" ? <span className="rounded bg-primary-tint px-1.5 py-0.5 text-xs font-semibold text-primary">Freezer</span> : null}
      {cold === "chilled" ? <span className="rounded bg-primary-tint px-1.5 py-0.5 text-xs font-semibold text-primary">Fridge</span> : null}
    </>
  );
}

/**
 * Store staff (and admins, to see what staff see): the accepted lists. Names and sizes only; the
 * week's changes on top, each with a Done tick, and a Done tick per list. Where easy, middle and far
 * are is the store's own choice; nothing here is a must.
 */
function StaffLists({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const key = ["shelf-lists", storeId];
  const lists = useQuery({ queryKey: key, queryFn: () => shelf.lists(storeId), enabled: !!storeId });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const tick = useMutation({
    mutationFn: (a: { guideId: string; list: ShelfList; itemKey: string | null; done: boolean }) => shelf.done(a.guideId, a.list, a.itemKey, a.done),
    onSettled: () => void qc.invalidateQueries({ queryKey: key }),
  });
  if (lists.isLoading) return <Spinner />;
  if (lists.error) return <p className="text-sm text-danger">{describeShelfGuideError(lists.error)}</p>;
  const d = lists.data;
  if (!d) return null;
  if (isOff(d)) return <Card><p className="text-sm">The shelf guide is not in use at the moment.</p></Card>;
  const v: StaffShelfLists = d;
  if (!v.guide) return <Card><p className="text-sm text-muted">No shelf guide yet. It shows here once an admin accepts one.</p></Card>;
  const guide = v.guide;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Week of {weekOf(guide.week_start)}. Keep the easy-reach items closest to where you pack, the middle ones next, the far ones further away; fridge and freezer items in their fridges.
        Where each place is in your store is up to you. {guide.first ? "" : "This week's changes are at the top of each list: tick Done when you have moved them."}
      </p>
      {tick.error ? <p className="text-sm text-danger">{describeShelfGuideError(tick.error)}</p> : null}
      {v.lists.map((l) => {
        const changed = l.items.filter((i) => i.change);
        const rest = l.items.filter((i) => !i.change);
        const shown = open[l.list] ? rest : rest.slice(0, SHORT);
        return (
          <Card key={l.list} title={`${SHELF_LIST_LABEL[l.list]} (${l.items.length})`}
                actions={
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 accent-primary" checked={l.done} disabled={tick.isPending}
                           onChange={(e) => tick.mutate({ guideId: guide.id, list: l.list, itemKey: null, done: e.target.checked })} />
                    {l.done ? `Done${l.done_by ? ` (${l.done_by})` : ""}` : "Done"}
                  </label>
                }>
            {l.items.length ? (
              <div className="space-y-3 text-sm">
                {changed.length ? (
                  <ul className="space-y-1" aria-label="This week's changes">
                    {changed.map((i) => (
                      <li key={i.key} className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${i.done ? "border-border bg-surface" : "border-accent bg-accent-tint"}`}>
                        <span className="text-xs font-bold text-gold-text">{changeText(i.change, l.list)}</span>
                        <span className="font-semibold">{i.name}</span>
                        {i.sizes.length > 1 ? <span className="text-muted">{i.sizes.join(" · ")}</span> : <span className="text-muted">{i.sizes[0]}</span>}
                        {i.change === "moved" && i.from ? <span className="text-xs text-muted">(was {SHELF_LIST_LABEL[i.from]})</span> : null}
                        <ItemNotes heavy={i.heavy} cold={i.cold} />
                        <label className="ml-auto flex items-center gap-2">
                          <input type="checkbox" className="h-4 w-4 accent-primary" checked={i.done} disabled={tick.isPending}
                                 onChange={(e) => tick.mutate({ guideId: guide.id, list: l.list, itemKey: i.key, done: e.target.checked })} />
                          {i.done ? `Done${i.done_by ? ` (${i.done_by})` : ""}` : "Done"}
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {rest.length ? (
                  <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    {shown.map((i) => (
                      <li key={i.key} className="flex flex-wrap items-center gap-2">
                        <span>{i.name}</span>
                        <span className="text-xs text-muted">{i.sizes.join(" · ")}</span>
                        <ItemNotes heavy={i.heavy} cold={i.cold} />
                      </li>
                    ))}
                  </ul>
                ) : null}
                {rest.length > SHORT ? (
                  <Button size="sm" variant="ghost" onClick={() => setOpen({ ...open, [l.list]: !open[l.list] })}>
                    {open[l.list] ? "Show fewer" : `Show all ${rest.length}`}
                  </Button>
                ) : null}
              </div>
            ) : <p className="text-sm text-muted">Nothing in this list.</p>}
          </Card>
        );
      })}
    </div>
  );
}

/** Why an item is where it is: picks, rank, bought with, the forecast, heavy and cold (admins only). */
function Reasons({ item }: { item: ShelfGuideItem }) {
  const r = item.reasons;
  const parts: string[] = [];
  parts.push(r.basis === "average"
    ? `${r.picks} picks in ${r.weeks} weeks per Hyderabad store (${r.per_week} a week)`
    : `${r.picks} picks in ${r.weeks} weeks (${r.per_week} a week)`);
  parts.push(`rank ${r.rank} of ${r.of}${item.cold ? " in the fridge list" : ""}`);
  if (r.by_size?.length) parts.push(`by size: ${r.by_size.map((s) => `${s.size} ${s.picks}`).join(", ")}`);
  if (r.bought_with?.length) parts.push(`bought with ${r.bought_with.map((b) => `${b.name} (${b.orders})`).join(", ")}`);
  if (r.forecast_change !== undefined) parts.push(`forecast next week ${r.forecast_change >= 0 ? "+" : ""}${pct(r.forecast_change)}${r.peak ? " (peak)" : ""}`);
  if (r.together) parts.push(`moved nearer from ${SHELF_LIST_LABEL[r.list_by_picks]}: bought with ${r.together.name} in ${r.together.orders} of ${r.together.of} orders`);
  if (r.heavy) parts.push(`heavy (${r.weight_g ? `${r.weight_g / 1000} kg` : "large pack"}): keep low`);
  if (r.cold) parts.push(`${r.cold === "frozen" ? "freezer" : "fridge"} (${(r.cold_set as string | undefined) === "product" ? "the item's Cold chain setting" : r.cold_set === "admin" ? "set by an admin" : "guessed from the category"})`);
  return <span className="text-xs text-muted">{parts.join(" · ")}</span>;
}

function ColdPicker({ item, onError }: { item: ShelfGuideItem; onError: (m: string | null) => void }) {
  const qc = useQueryClient();
  const set = useMutation({
    mutationFn: (v: string) => shelf.setCold(item.key, v === "guess" ? null : (v as "none" | "chilled" | "frozen")),
    onSuccess: () => { onError(null); void qc.invalidateQueries({ queryKey: ["shelf-guide"] }); },
    onError: (e) => onError(describeShelfGuideError(e)),
  });
  return (
    <select aria-label={`Fridge or shelf for ${item.name}, from the next guide`} className="h-8 rounded border border-border bg-surface px-1 text-xs"
            value={item.cold_now ?? "guess"} disabled={set.isPending} onChange={(e) => set.mutate(e.target.value)}>
      <option value="guess">Cold: guess</option>
      <option value="none">Shelf</option>
      <option value="chilled">Fridge</option>
      <option value="frozen">Freezer</option>
    </select>
  );
}

function SettingsCard({ settings }: { settings: ShelfSettings }) {
  const qc = useQueryClient();
  const [s, setS] = useState(settings);
  const save = useMutation({
    mutationFn: () => shelf.updateSettings({
      weeks: s.weeks, easy_share: s.easy_share, middle_share: s.middle_share, min_orders: s.min_orders, average_place: s.average_place,
      heavy_grams: s.heavy_grams, together_share: s.together_share, peak_rise: s.peak_rise,
    }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["shelf-guide"] }),
  });
  const num = (k: keyof ShelfSettings, label: string, step = "1") => (
    <Field label={label} type="number" step={step} value={String(s[k])} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
  );
  return (
    <Card title="Settings">
      <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {num("weeks", "Weeks of picks counted")}
        {num("easy_share", "Easy reach covers this share of picks (0.5 = 50%)", "0.05")}
        {num("middle_share", "Middle covers the next share", "0.05")}
        {num("heavy_grams", "Heavy from (grams)", "500")}
        {num("min_orders", "A store with fewer orders starts from the average")}
        <Field label="Average of the stores in" value={s.average_place} onChange={(e) => setS({ ...s, average_place: e.target.value })} />
        {num("together_share", "Bought together: move nearer from this share of orders", "0.05")}
        {num("peak_rise", "Peak: forecast this much above the last weeks", "0.05")}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save settings</Button>
        {save.isSuccess ? <span className="text-xs text-success">Saved. The next guide uses them.</span> : null}
        {save.error ? <span className="text-xs text-danger">{describeShelfGuideError(save.error)}</span> : null}
      </div>
      <SettingChanges setting="shelf_guide" />
    </Card>
  );
}

/**
 * Admins: the week's guide with the reasons for each item, labelled AI. Accept all, change an
 * item's list and then accept (Edited), or reject. Accepting is the admin's decision, recorded
 * under them; staff see the lists only after it.
 */
function Review({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const [guideId, setGuideId] = useState<string | null>(null);
  const view = useQuery({ queryKey: ["shelf-guide", storeId, guideId], queryFn: () => shelf.guide(storeId, guideId), enabled: !!storeId });
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const refresh = () => void qc.invalidateQueries({ queryKey: ["shelf-guide"] });
  const make = useMutation({
    mutationFn: () => shelf.make(storeId),
    onSuccess: (id) => { setGuideId(id); setMessage({ text: "This week's guide is made. Check it, then accept or reject it." }); refresh(); },
    onError: (e) => setMessage({ text: describeShelfGuideError(e), error: true }),
  });
  const setList = useMutation({
    mutationFn: (a: { guideId: string; key: string; list: ShelfList }) => shelf.setList(a.guideId, a.key, a.list),
    onSuccess: refresh,
    onError: (e) => setMessage({ text: describeShelfGuideError(e), error: true }),
  });
  const decide = useMutation({
    mutationFn: (a: { guideId: string; decision: "accept" | "reject" }) => shelf.decide(a.guideId, a.decision, note || null),
    onSuccess: (s) => {
      setNote("");
      setMessage({ text: s === "rejected" ? "Rejected. Staff keep the lists accepted before." : "Accepted. Store staff now see these lists, with the changes on top." });
      refresh();
      void qc.invalidateQueries({ queryKey: ["shelf-lists"] });
    },
    onError: (e) => setMessage({ text: describeShelfGuideError(e), error: true }),
  });
  const d = view.data;
  const v: ShelfGuideView | null = d && !isOff(d) ? d : null;
  const items = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (v?.items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q) || (i.category ?? "").toLowerCase().includes(q));
  }, [v, filter]);
  if (view.isLoading) return <Spinner />;
  if (view.error) return <p className="text-sm text-danger">{describeShelfGuideError(view.error)}</p>;
  if (d && isOff(d)) {
    return <Card><p className="text-sm">The shelf guide is switched off. Turn it on (Admins only to test) in <Link href="/ai" className="text-primary hover:underline">AI features</Link>.</p></Card>;
  }
  if (!v) return null;
  const g = v.guide;
  const pending = g?.status === "pending";
  const changes = v.items.filter((i) => i.chosen).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {v.guides.length ? (
          <div className="w-72">
            <Select label="Guide" value={g?.id ?? ""} onChange={(e) => setGuideId(e.target.value)}>
              {v.guides.map((x) => <option key={x.id} value={x.id}>Week of {weekOf(x.week_start)} · {SHELF_STATUS_LABEL[x.status]} · {fmtDate(x.made_at)}</option>)}
            </Select>
          </div>
        ) : null}
        <Button variant="secondary" loading={make.isPending} onClick={() => make.mutate()}>Make this week&apos;s guide now</Button>
      </div>
      {message ? <p className={`text-sm ${message.error ? "text-danger" : "text-success"}`}>{message.text}</p> : null}
      {!g ? (
        <Card><p className="text-sm text-muted">No guide for this store yet. One is made every Monday (03:17 India time), or make this week&apos;s now.</p></Card>
      ) : (
        <>
          <AiSuggestion title={`Shelf guide (AI) · week of ${weekOf(g.week_start)}`}
            actions={pending ? (
              <>
                <Button size="sm" loading={decide.isPending} onClick={() => decide.mutate({ guideId: g.id, decision: "accept" })}>
                  {changes ? `Accept with ${changes} change${changes === 1 ? "" : "s"}` : "Accept all"}
                </Button>
                <Button size="sm" variant="danger" loading={decide.isPending} onClick={() => decide.mutate({ guideId: g.id, decision: "reject" })}>Reject</Button>
                <input aria-label="Note (optional)" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)}
                       className="h-8 min-w-48 flex-1 rounded border border-border bg-surface px-2 text-xs" />
              </>
            ) : null}>
            <p>
              {g.basis === "average"
                ? `A new store (${g.orders_counted} orders in ${g.weeks} weeks): started from the average of ${g.average_from.map((s) => s.name).join(", ")}.`
                : `From this store's ${g.orders_counted} orders in the last ${g.weeks} weeks`}
              {g.basis === "own" ? ", items bought together, heavy items and next week's demand forecast." : " Heavy and fridge items as usual."}
              {" "}Made {g.by_schedule ? "by the weekly job" : `by ${g.made_by ?? "an admin"}`} on {fmtDate(g.made_at)}.
            </p>
            <p>
              {pending
                ? "To change an item, pick its list below (Edit), then accept. Store staff see nothing until you accept."
                : `${SHELF_STATUS_LABEL[g.status]}${g.decided_by ? ` by ${g.decided_by}` : ""}${g.decided_at ? ` on ${fmtDate(g.decided_at)}` : ""}${g.decision_note ? `: ${g.decision_note}` : ""}.`}
              {v.current_guide_id === g.id ? " Store staff see this guide now." : ""}
            </p>
          </AiSuggestion>
          <Field placeholder="Find an item or category" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Find an item" />
          {SHELF_LISTS.map((list) => {
            const inList = items.filter((i) => i.list === list);
            const shown = open[list] || filter ? inList : inList.slice(0, 50);
            return (
              <Card key={list} title={`${SHELF_LIST_LABEL[list]} (${inList.length})`}>
                {inList.length ? (
                  <ul className="divide-y divide-divider text-sm">
                    {shown.map((i) => {
                      const moved = v.compared_with && i.previous !== i.list;
                      return (
                        <li key={i.key} className={`flex flex-wrap items-start gap-2 py-2 ${i.chosen ? "bg-accent-tint" : ""}`}>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold">{i.name}</span>
                              <span className="text-xs text-muted">{i.sizes.join(" · ")}{i.category ? ` · ${i.category}` : ""}</span>
                              {moved ? <span className="text-xs font-semibold text-gold-text">{i.previous ? `was ${SHELF_LIST_LABEL[i.previous]}` : "new"}</span> : null}
                              {i.chosen ? <span className="text-xs font-semibold text-gold-text">changed from {SHELF_LIST_LABEL[i.suggested]}</span> : null}
                            </div>
                            <Reasons item={i} />
                          </div>
                          {pending ? (
                            <select aria-label={`List for ${i.name}`} className="h-8 rounded border border-border bg-surface px-1 text-xs" value={i.list} disabled={setList.isPending}
                                    onChange={(e) => setList.mutate({ guideId: g.id, key: i.key, list: e.target.value as ShelfList })}>
                              {SHELF_LISTS.map((x) => <option key={x} value={x}>{SHELF_LIST_LABEL[x]}{x === i.suggested ? " (AI)" : ""}</option>)}
                            </select>
                          ) : null}
                          <ColdPicker item={i} onError={(m) => setMessage(m ? { text: m, error: true } : null)} />
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="text-sm text-muted">Nothing in this list.</p>}
                {!filter && inList.length > 50 ? (
                  <Button size="sm" variant="ghost" onClick={() => setOpen({ ...open, [list]: !open[list] })}>{open[list] ? "Show fewer" : `Show all ${inList.length}`}</Button>
                ) : null}
              </Card>
            );
          })}
          <p className="text-xs text-muted">Fridge and shelf choices apply from the next guide.</p>
        </>
      )}
      <SettingsCard key={v.settings.updated_at} settings={v.settings} />
    </div>
  );
}

/**
 * Ops > Shelf guide. Each week, per dark store: which items to keep within easy reach, in the
 * middle or far, and which in the fridge. Admins review the AI guide with its reasons and accept it;
 * store staff see the accepted lists, with the week's changes and Done ticks.
 */
export default function ShelfGuidePage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const { locations, isLoading } = useWorkLocations();
  const stores = locations.filter((l) => l.kind === "dark_store");
  const [picked, setPicked] = useState<string | null>(null);
  const storeId = stores.some((s) => s.id === picked) ? (picked as string) : stores[0]?.id ?? "";
  const [tab, setTab] = useState<"review" | "lists">("review");
  const showReview = adminUser && tab === "review";
  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Shelf guide</h1>
          <p className="max-w-3xl text-sm text-muted">
            {adminUser
              ? "Each week, per dark store: what to keep within easy reach, in the middle or far, and what goes in the fridge, from the store's picks. You check and accept it; staff then see the lists."
              : "Where to keep things this week: easy reach, middle, far and the fridge. You decide where those places are in your store."}
          </p>
        </div>
        {stores.length > 1 ? (
          <div className="ml-auto w-64">
            <Select label="Dark store" value={storeId} onChange={(e) => setPicked(e.target.value)}>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        ) : null}
      </div>
      {adminUser ? (
        <div className="flex gap-2" role="tablist">
          <Button size="sm" variant={tab === "review" ? "primary" : "ghost"} role="tab" aria-selected={tab === "review"} onClick={() => setTab("review")}>Review (AI)</Button>
          <Button size="sm" variant={tab === "lists" ? "primary" : "ghost"} role="tab" aria-selected={tab === "lists"} onClick={() => setTab("lists")}>What staff see</Button>
        </div>
      ) : null}
      {isLoading ? <Spinner /> : !storeId ? (
        <Card><p className="text-sm text-muted">{adminUser ? "There is no dark store yet." : "You are not linked to a dark store. Ask an admin to add you to yours."}</p></Card>
      ) : showReview ? <Review key={storeId} storeId={storeId} /> : <StaffLists key={storeId} storeId={storeId} />}
    </div>
  );
}
