"use client";

// signals build (0181, review point 215): estimates that hand over to real figures. Beside each estimate (the morning
// stop cost and the bags' cost on Pricing and margins, each item of a business type's starting profile on Business
// Home, each shelf-life row) the real figure once there is enough data: "Guess ₹20, real average from 40 days: ₹26".
// "Use the real figure" goes through the same setter as a change by hand, after a confirmation box, logged under
// the person. Never automatic. Every report still using a guess marks it (GuessMark). Plain sums and middles of
// what happened, no AI. Built once here, so Console 2 has it too; there its real-figures filter (the realFigures
// report) leaves its own orders out of the figures from orders.
import {
  describeRealFigureError, profileItemWords, realFigureValue,
  type BagCostFigure, type GuessMarks, type ProfileItemFigure, type RealFigureKind, type RealFigureLists, type RealFigurePart, type RealFigures,
  type ShelfLifeFigure, type StopCostFigure,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { Tag } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Field, Spinner, Table, fmtDate } from "@/components/ui";
import { useStatsSource } from "@/extension";
import { realFigures } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

export const REAL_FIGURES_KEY = ["real-figures"] as const;
export const GUESS_MARKS_KEY = ["guess-marks"] as const;
const SETTINGS_KEY = ["real-figure-settings"] as const;
const BAGS_KEY = ["bag-purchases"] as const;


/** The figures asked for, from Console 2's filter when it is on (its own orders left out), else from the Console's own call. */
export function useRealFigures(parts: RealFigurePart[]) {
  const admin = isAdmin(useAuth((s) => s.profile));
  const source = useStatsSource();
  return useQuery({
    queryKey: [...REAL_FIGURES_KEY, parts.join(","), source?.key ?? "all"],
    queryFn: () => (source ? source.load("realFigures", { parts }) : realFigures.figures(parts)),
    enabled: admin,
    staleTime: 60_000,
  });
}

/** Days and cases as words: "from 34 morning doors in the last 40 days". */
const basisWords = (cases: number, what: string, days?: number) => `${cases.toLocaleString("en-IN")} ${what}${days ? ` in the last ${days} days` : ""}`;

/**
 * One estimate's line: the guess, the real figure (or how far the data is from enough) and "Use the real figure".
 * `show` turns a figure's value into words; `what` names the cases ("morning doors", "businesses").
 */
function FigureLine<V extends number | { amount: number; every_days: number }>({
  kind, figureKey, title, fig, show, what, days, lists, after, note,
}: {
  kind: RealFigureKind;
  figureKey: string;
  title: string;
  fig: { guess: V; real: V | null; so_far: V | null; cases: number; min_cases: number; enough: boolean; is_guess: boolean; used: { used_at: string; used_by_name: string | null } | null };
  show: (v: V) => string;
  what: string;
  days?: number;
  lists?: RealFigureLists | null;
  after?: () => void;
  note?: string;
}) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [error, setError] = useState<string | null>(null);
  const use = useMutation({
    mutationFn: (real: V) => realFigures.use(kind, figureKey, realFigureValue(kind, real), lists),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: REAL_FIGURES_KEY });
      void qc.invalidateQueries({ queryKey: GUESS_MARKS_KEY });
      after?.();
    },
    onError: (e) => setError(describeRealFigureError(e)),
  });
  const same = fig.real !== null && JSON.stringify(fig.real) === JSON.stringify(fig.guess);
  return (
    <span className="mt-1 block text-xs">
      {fig.is_guess ? <Tag tone="cream" title="An estimate set by hand, not yet a real figure">Guess</Tag> : <Tag tone="mint" title="The real figure a person last used">Real figure</Tag>}{" "}
      {fig.real !== null ? (
        <>
          <span>
            Guess {show(fig.guess)}, real {kind === "profile_item" ? "middle" : kind === "shelf_life" ? "middle" : "average"} from {basisWords(fig.cases, what, days)}: <b>{show(fig.real)}</b>.
          </span>{" "}
          {fig.is_guess || !same ? (
            <Button
              size="sm"
              variant="secondary"
              loading={use.isPending}
              onClick={async () => {
                const real = fig.real as V;
                if (await ask.confirm({
                  title: "Use the real figure?",
                  body: (
                    <span className="block space-y-1">
                      <span className="block">{title}: {show(fig.guess)} → <b>{show(real)}</b></span>
                      <span className="block text-muted">From {basisWords(fig.cases, what, days)}.{note ? ` ${note}` : ""} Saved as a change by hand would be, logged under your name.</span>
                    </span>
                  ),
                  confirmLabel: "Use the real figure",
                })) use.mutate(real);
              }}
            >Use the real figure</Button>
          ) : null}
        </>
      ) : (
        <span className="text-muted">
          Real figure: not enough data yet ({fig.cases.toLocaleString("en-IN")} of {fig.min_cases.toLocaleString("en-IN")} {what}{days ? ` in the last ${days} days` : ""}
          {fig.so_far !== null ? `; so far ${show(fig.so_far)}` : ""}).
        </span>
      )}
      {fig.used ? <span className="block text-muted">Real figure last used by {fig.used.used_by_name ?? "an admin"}, {fmtDate(fig.used.used_at)}.</span> : null}
      {error ? <span className="block text-danger-ink">{error}</span> : null}
    </span>
  );
}

const inr = (paise: number) => formatInr(paise);

/** Pricing and margins: under the morning stop cost. */
export function StopCostReal({ after }: { after?: () => void }) {
  const q = useRealFigures(["stop_cost"]);
  const f: StopCostFigure | undefined = q.data?.stop_cost;
  if (!f) return null;
  return (
    <FigureLine kind="stop_cost" figureKey="city" title="Morning stop cost (city-wide)" fig={f} show={inr} what="delivered morning doors" days={f.days} lists={lists(q.data)} after={after}
      note={`Rider pay ${f.rider_pay !== null ? inr(f.rider_pay) : "–"} and bags ${f.bags !== null ? inr(f.bags) : "–"} a door on average.`} />
  );
}

/** Pricing and margins: under the bags' cost. */
export function BagCostReal({ after }: { after?: () => void }) {
  const q = useRealFigures(["bag_cost"]);
  const f: BagCostFigure | undefined = q.data?.bag_cost;
  if (!f) return null;
  if (f.purchases < 2) {
    return (
      <span className="mt-1 block text-xs">
        {f.is_guess ? <Tag tone="cream">Guess</Tag> : <Tag tone="mint">Real figure</Tag>}{" "}
        <span className="text-muted">Real figure: record at least two bag purchases below ({f.purchases} so far): the bags bought before the latest, over the orders with bags in between.</span>
      </span>
    );
  }
  return (
    <FigureLine kind="bag_cost" figureKey="city" title="Bags' cost per order (city-wide)" fig={f} show={inr} what="delivered orders with bags" lists={lists(q.data)} after={after}
      note={`${inr(f.spent)} spent on ${f.bags_bought.toLocaleString("en-IN")} bags${f.from && f.to ? ` from ${f.from} to ${f.to}` : ""}${f.bags_per_order !== null ? `, about ${f.bags_per_order} bags an order` : ""}.`} />
  );
}

/** Business Home: the real buying beside one item of a type's starting profile. */
export function ProfileItemReal({ businessType, n, after }: { businessType: string; n: number; after?: () => void }) {
  const q = useRealFigures(["profiles"]);
  const f: ProfileItemFigure | undefined = q.data?.profiles?.find((p) => p.business_type === businessType)?.items.find((i) => i.n === n);
  if (!f) return null;
  return (
    <FigureLine kind="profile_item" figureKey={f.key} title={f.label} fig={f}
      show={(v) => profileItemWords({ amount: v.amount, unit: f.unit, every_days: v.every_days })} what="businesses of this type" days={f.days} lists={lists(q.data)} after={after}
      note="Each business's middle buy and middle gap between buys, then the middle business." />
  );
}

/** Settings > Shelf life by kind: the real days beside a row. */
export function ShelfLifeReal({ slug, after }: { slug: string; after?: () => void }) {
  const q = useRealFigures(["shelf_life"]);
  const f: ShelfLifeFigure | undefined = q.data?.shelf_life?.find((r) => r.category_slug === slug);
  if (!f) return null;
  return (
    <FigureLine kind="shelf_life" figureKey={slug} title={`Shelf life of ${f.category ?? slug}`} fig={f} show={(d) => `${d} days`} what="batches received" days={f.days} after={after}
      note="Days from the day received to the expiry date on the batch: the shortest a shopper may meet." />
  );
}

/** Console 2's lists come back with its figures; Use passes them on so the same figure is checked. */
const lists = (d: RealFigures | undefined): RealFigureLists | null => (d?.lists ? d.lists : null);

// ---------------------------------------------------------------------------------------------
// The reports' guess marks
// ---------------------------------------------------------------------------------------------
type Mark = "stop_cost" | "bag_cost" | "profiles" | "shelf_life";
const MARK_WORDS: Record<Mark, (g: GuessMarks) => string | null> = {
  stop_cost: (g) => (g.stop_cost.guess ? `the morning stop cost (${inr(g.stop_cost.value)})` : null),
  bag_cost: (g) => (g.bag_cost.guess ? `the bags' cost (${inr(g.bag_cost.value)} an order)` : null),
  profiles: (g) => (g.profiles.guesses ? `${g.profiles.guesses} of ${g.profiles.items} business profile items` : null),
  shelf_life: (g) => (g.shelf_life.guesses ? `${g.shelf_life.guesses} of ${g.shelf_life.rows} shelf-life rows` : null),
};
const MARK_HREF: Record<Mark, string> = { stop_cost: "/pricing", bag_cost: "/pricing", profiles: "/settings/business-home", shelf_life: "/settings#shelf-life" };

/** On a report that uses estimates: which are still guesses (admins; nothing when all are real figures). */
export function GuessMark({ uses, className = "" }: { uses: Mark[]; className?: string }) {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: GUESS_MARKS_KEY, queryFn: realFigures.guessMarks, enabled: admin, staleTime: 5 * 60_000 });
  if (!admin || !q.data) return null;
  const g = q.data;
  const words = uses.map((u) => [u, MARK_WORDS[u](g)] as const).filter(([, w]) => w);
  if (!words.length) return null;
  return (
    <p className={`text-xs text-gold-ink ${className}`}>
      <Tag tone="cream">Uses a guess</Tag> Still estimates, not real figures yet:{" "}
      {words.map(([u, w], i) => (
        <span key={u}>{i ? "; " : ""}<Link href={MARK_HREF[u]} className="underline">{w}</Link></span>
      ))}
      .
    </p>
  );
}

// ---------------------------------------------------------------------------------------------
// Settings > Real figures, and the bag purchases (Pricing and margins)
// ---------------------------------------------------------------------------------------------
const SETTING_FIELDS: { key: "window_days" | "profile_days" | "min_orders" | "min_businesses" | "min_batches"; label: string; hint: string }[] = [
  { key: "window_days", label: "Stop cost and shelf life: days looked back", hint: "7 to 365." },
  { key: "profile_days", label: "Business profiles: days looked back", hint: "14 to 400." },
  { key: "min_orders", label: "Fewest orders for a real cost", hint: "Morning doors for the stop cost, orders with bags for the bags' cost." },
  { key: "min_businesses", label: "Fewest businesses for a real profile item", hint: "Each needs two buys at least." },
  { key: "min_batches", label: "Fewest batches for a real shelf life", hint: "Goods received with an expiry date." },
];

export function RealFiguresSettingsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: SETTINGS_KEY, queryFn: realFigures.settings });
  const [typed, setTyped] = useState<Partial<Record<(typeof SETTING_FIELDS)[number]["key"], string>>>({});
  const save = useMutation({
    mutationFn: () => realFigures.setSettings(Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, Number(String(v).trim())]))),
    onSuccess: (v) => {
      qc.setQueryData(SETTINGS_KEY, v);
      setTyped({});
      void qc.invalidateQueries({ queryKey: REAL_FIGURES_KEY });
    },
  });
  if (!q.data) return q.isLoading ? <Spinner /> : null;
  const s = q.data;
  return (
    <Card title="Real figures">
      <p className="mb-3 text-xs text-muted">
        Beside each estimate (the morning stop cost, the bags&apos; cost, the business profiles, the shelf-life rows) its real figure shows once there is this much data.
        A person presses &ldquo;Use the real figure&rdquo;; nothing changes by itself.
      </p>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {SETTING_FIELDS.map((f) => (
          <div key={f.key}>
            <Field label={f.label} inputMode="numeric" value={typed[f.key] ?? String(s[f.key])} onChange={(e) => setTyped({ ...typed, [f.key]: e.target.value.replace(/\D/g, "") })} />
            <p className="mt-0.5 text-[11px] text-muted">{f.hint}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button disabled={!Object.keys(typed).length} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {Object.keys(typed).length ? <Button variant="ghost" onClick={() => setTyped({})}>Cancel</Button> : null}
        {save.error ? <p className="text-xs text-danger-ink">{describeRealFigureError(save.error)}</p> : null}
      </div>
      <SettingChanges setting="real_figures" />
    </Card>
  );
}

const todayIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Pricing and margins: the carry-bag rolls bought, which give the bags' real cost. */
export function BagPurchasesCard() {
  const qc = useQueryClient();
  const ask = useDialog();
  const q = useQuery({ queryKey: BAGS_KEY, queryFn: realFigures.bagPurchases });
  const [f, setF] = useState({ on: todayIndia(), bags: "", amount: "", note: "" });
  const done = (rows: unknown) => {
    qc.setQueryData(BAGS_KEY, rows);
    void qc.invalidateQueries({ queryKey: REAL_FIGURES_KEY });
  };
  const add = useMutation({
    mutationFn: () => realFigures.addBagPurchase({ boughtOn: f.on, bags: Number(f.bags), amount: Math.round(Number(f.amount) * 100), note: f.note.trim() || null }),
    onSuccess: (rows) => { done(rows); setF({ on: todayIndia(), bags: "", amount: "", note: "" }); },
  });
  const remove = useMutation({ mutationFn: realFigures.removeBagPurchase, onSuccess: done });
  const err = add.error ?? remove.error;
  return (
    <Card id="bag-purchases" title="Bag purchases" sub="Each time carry bags are bought: the day, how many and what was paid. From two purchases on, the bags' real cost per order shows beside the bags' cost above.">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <div className="w-40"><Field label="Bought on" type="date" value={f.on} max={todayIndia()} onChange={(e) => setF({ ...f, on: e.target.value })} /></div>
        <div className="w-28"><Field label="Bags" inputMode="numeric" value={f.bags} onChange={(e) => setF({ ...f, bags: e.target.value.replace(/\D/g, "") })} /></div>
        <div className="w-32"><Field label="Paid (₹)" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} /></div>
        <div className="min-w-40 flex-1"><Field label="Note (optional)" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        <Button type="submit" variant="secondary" loading={add.isPending} disabled={!f.on || !(Number(f.bags) > 0) || !(Number(f.amount) > 0)}>Add</Button>
      </form>
      {err ? <p className="mt-2 text-xs text-danger-ink">{describeRealFigureError(err)}</p> : null}
      {q.data?.length ? (
        <Table head={["Bought on", "Bags", "Paid", "A bag", "Note", ""]} className="mt-3">
          {q.data.map((b) => (
            <tr key={b.id}>
              <td className="px-3 py-1.5">{b.bought_on}</td>
              <td className="px-3 py-1.5">{b.bags.toLocaleString("en-IN")}</td>
              <td className="px-3 py-1.5">{inr(b.amount)}</td>
              <td className="px-3 py-1.5 text-muted">{inr(Math.round(b.amount / b.bags))}</td>
              <td className="px-3 py-1.5 text-xs text-muted">{b.note ?? ""}{b.recorded_by_name ? ` · ${b.recorded_by_name}` : ""}</td>
              <td className="px-3 py-1.5 text-right">
                <Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === b.id}
                  onClick={async () => { if (await ask.confirm({ title: `Remove the purchase of ${b.bought_on}?`, body: `${b.bags} bags, ${inr(b.amount)}.`, confirmLabel: "Remove", danger: true })) remove.mutate(b.id); }}>Remove</Button>
              </td>
            </tr>
          ))}
        </Table>
      ) : q.isLoading ? <Spinner /> : <p className="mt-3 text-sm text-muted">No bag purchases recorded yet.</p>}
      <SettingChanges setting="bag_purchases" />
    </Card>
  );
}
