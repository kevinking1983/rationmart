"use client";

import {
  addAllLabel, addAllSwitches, addedFromListNote, answersFromSaved, budgetPaise, budgetProblem, describeOrderError, FIRST_LIST_WORDS as W, FOOD_CHOICES,
  GRAIN_CHOICES, planSection, showQuestions, type FirstListAnswers, type PlanItem, type Product, type SavedPlan, type Section,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop } from "@/components/home/ending";
import { Eyebrow, Thumb } from "@/components/home/parts";
import { useLocationModal } from "@/components/location/LocationModal";
import { FirstListQuestions } from "@/components/plan/FirstListQuestions";
import { Button, Chip, Spinner, TextField } from "@/components/ui";
import { catalogApi, uspApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, useCart } from "@/stores/cart";
import { useFirstList, useListAddedNote } from "@/stores/firstList";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

type Line = { product: Product; quantity: number; reason: string | null };

const SECTION_NAME: Record<Section, string> = { ten_min: "10-minute", two_day: "2-day", b2b: "Business" };

/**
 * The monthly ration plan: the answers (people, rice or wheat, food at home, a budget, optional) give a month's
 * staples from the per-person table in Console > Words, plan and freshness. Fixed rules, not AI; the customer
 * edits it, saves it, and adds it to the cart in one go each month. firstlist build (0149): the first list is
 * always for 2-day, priced at the 2-day store, and "Add all to the 2-day cart" moves the customer to 2-day.
 */
function Plan({ storeId, section, saved, plansKey }: { storeId: string; section: Section; saved: SavedPlan | null; plansKey: readonly unknown[] }) {
  const router = useRouter();
  const qc = useQueryClient();
  const current = useLocation((s) => s.section);
  const setSection = useLocation((s) => s.setSection);
  const add = useCart((s) => s.add);
  const made = useFirstList((s) => s.made);
  const madeAnswers = useFirstList((s) => s.answers);
  const doneFirst = useFirstList((s) => s.done);
  const setNote = useListAddedNote((s) => s.set);
  // The saved plan with today's prices and stock.
  const savedLines = useQuery({
    queryKey: ["ration-plan-lines", section, saved?.updated_at ?? "", storeId],
    queryFn: async (): Promise<Line[]> => {
      const plan = saved!;
      const products = await catalogApi.byIds(storeId, plan.items.map((i) => i.product_id));
      return plan.items.flatMap((i) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: null }] : [];
      });
    },
    enabled: !!saved,
  });
  const [answersInput, setAnswers] = useState<FirstListAnswers | null>(null);
  const [edited, setLines] = useState<Line[] | null>(null);
  const [leftOut, setLeftOut] = useState<{ label: string; why: string }[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const answers: FirstListAnswers = answersInput ?? (made ? madeAnswers : saved ? answersFromSaved(saved) : { people: 3, grain: null, food: null, budget: "" });
  const lines = edited ?? (made ? null : savedLines.data ?? null);
  const set = (a: Partial<FirstListAnswers>) => setAnswers({ ...answers, ...a });

  const suggest = useMutation({
    mutationFn: async () => {
      if (!answers.people) throw new Error("Choose how many people eat at home.");
      const problem = budgetProblem(answers.budget);
      if (problem) throw new Error(problem);
      const s = await uspApi.plan.suggest(storeId, budgetPaise(answers.budget), answers.people, answers.grain, answers.food);
      const products = await catalogApi.byIds(storeId, s.items.map((i) => i.product_id));
      return { s, products };
    },
    onSuccess: ({ s, products }) => {
      setLines(s.items.flatMap((i: PlanItem) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? [{ product, quantity: i.quantity, reason: i.reason }] : [];
      }));
      setLeftOut(s.left_out);
      setMessage(null);
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : describeOrderError(e)),
  });
  // Make my list: the list is made from the answers straight away.
  const autoMade = useRef(false);
  useEffect(() => {
    if (made && !edited && !autoMade.current) {
      autoMade.current = true;
      suggest.mutate();
    }
  }, [made, edited, suggest]);

  const save = useMutation({
    mutationFn: () => uspApi.plan.save(section, budgetPaise(answers.budget), answers.people || 1, (lines ?? []).map((l) => ({ product_id: l.product.id, quantity: l.quantity })), answers.grain, answers.food),
    // The saved list is read back before the first list's answers are let go (else the page would show the questions).
    onSuccess: async () => { setMessage(W.saved); await qc.invalidateQueries({ queryKey: plansKey }); doneFirst(); },
    onError: (e) => setMessage(e instanceof Error ? e.message : word("account.couldNotSaveThe")),
  });

  const addAll = () => {
    // The first list is for 2-day: Add all moves the customer there (its own cart) before adding.
    if (addAllSwitches(section) && current !== section) setSection(section);
    let added = 0;
    const out: string[] = [];
    for (const l of lines ?? []) {
      if (l.product.available <= 0) { out.push(l.product.name); continue; }
      for (let i = 0; i < Math.min(l.quantity, MAX_PER_LINE, l.product.available); i++) add(l.product, storeId, { from: "list", list: "plan" });
      added += 1;
    }
    setNote(addedFromListNote(added, section, out));
    router.push("/checkout");
  };

  const total = (lines ?? []).reduce((sum, l) => sum + l.product.price * l.quantity, 0);
  const setQty = (i: number, q: number) => setLines((lines ?? []).flatMap((l, j) => (j !== i ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, MAX_PER_LINE) }])));

  const budgetInPaise = budgetPaise(answers.budget) ?? 0;
  return (
    <div className="mx-auto max-w-2xl space-y-3.5 py-6">
      <div>
        <h1 className="text-display font-black leading-tight">{W.title}</h1>
        <p className="mt-1 text-caption text-muted">{W.listSub}</p>
      </div>
      <section className="rounded-[20px] bg-mint p-4">
        <Eyebrow tone="primary">{W.answers}</Eyebrow>
        <p className="mt-0.5 text-caption text-muted">{W.answersSub}</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <TextField label={W.budgetLabel} inputMode="numeric" value={answers.budget} onChange={(e) => set({ budget: e.target.value.replace(/[^\d]/g, "").slice(0, 7) })} placeholder="4500" />
          <TextField label={word("account.peopleAtHome")} inputMode="numeric" value={answers.people ? String(answers.people) : ""} onChange={(e) => { const n = Number(e.target.value.replace(/[^\d]/g, "").slice(0, 2)); set({ people: n ? Math.min(20, n) : null }); }} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2" role="radiogroup" aria-label={W.mostly}>
          <span className="w-28 text-caption font-bold">{W.mostly}</span>
          {GRAIN_CHOICES.map((g) => <Chip key={g.value} selected={answers.grain === g.value} onClick={() => set({ grain: g.value })}>{g.label}</Chip>)}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label={W.food}>
          <span className="w-28 text-caption font-bold">{W.food}</span>
          {FOOD_CHOICES.map((f) => <Chip key={f.value} selected={answers.food === f.value} onClick={() => set({ food: f.value })}>{f.label}</Chip>)}
        </div>
        <div className="mt-3"><Button loading={suggest.isPending} onClick={() => suggest.mutate()}>{lines ? word("account.suggestAgain") : word("account.suggestMyMonth")}</Button></div>
      </section>
      {message ? <p className="text-caption font-semibold text-primary-ink" role="status">{message}</p> : null}
      {lines ? (
        <section className="rounded-[20px] border border-line bg-card p-4" aria-label={word("account.theList")}>
          <Eyebrow>{saved && !edited ? word("account.savedList") : word("account.suggestedList")}{lines.length ? ` · ${lines.length} ${lines.length === 1 ? word("common.item3") : word("common.items2")}` : ""}</Eyebrow>
          {lines.length === 0 ? <p className="mt-2 text-body text-muted">{word("account.nothingFitsYetTry")}</p> : (
            <ul className="mt-1 divide-y divide-line-soft">
              {lines.map((l, i) => (
                <li key={l.product.id} className="flex items-center gap-3 py-2.5">
                  <Thumb src={l.product.images[0]} alt="" className="h-11 w-11 rounded-btn" />
                  <div className="min-w-0 flex-1">
                    <p className="text-body font-semibold">{l.product.name} <span className="text-caption font-normal text-muted">· {l.product.unit_label}</span></p>
                    {l.reason ? <p className="text-small text-muted">{l.reason}</p> : null}
                    {l.product.available <= 0 ? <p className="text-small text-danger-ink">{word("common.outOfStockRight")}</p> : null}
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-btn bg-primary text-on-primary">
                    <button type="button" className="h-8 w-8 cursor-pointer font-bold" aria-label={word("common.oneLess2", { name: l.product.name })} onClick={() => setQty(i, l.quantity - 1)}>−</button>
                    <span className="w-5 text-center text-caption font-extrabold" aria-live="polite">{l.quantity}</span>
                    <button type="button" className="h-8 w-8 cursor-pointer font-bold" aria-label={word("common.oneMore2", { name: l.product.name })} onClick={() => setQty(i, l.quantity + 1)}>+</button>
                  </span>
                  <span className="w-20 text-right text-body font-extrabold">{formatInr(l.product.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
          )}
          {leftOut.length ? <p className="mt-2 text-small text-muted">{word("account.leftOut")}{leftOut.map((x) => `${x.label} (${x.why.toLowerCase()})`).join(", ")}</p> : null}
          <div className="mt-3 border-t border-line-soft pt-3">
            <p className="flex justify-between text-body font-extrabold"><span>{word("account.monthSTotal")}</span><span>{formatInr(total)}{budgetInPaise > 0 ? <span className="text-caption font-normal text-muted">{word("common.of")}{formatInr(budgetInPaise)}</span> : null}</span></p>
            {budgetInPaise > 0 && lines.length ? (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
                <div className={`h-full rounded-full ${total <= budgetInPaise ? "bg-primary" : "bg-gold"}`} style={{ width: `${Math.min(100, Math.round((total / budgetInPaise) * 100))}%` }} />
              </div>
            ) : null}
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <Button disabled={!lines.length} onClick={addAll}>{addAllLabel(section)}</Button>
            <Button variant="secondary" disabled={!lines.length || !answers.people} loading={save.isPending} onClick={() => save.mutate()}>{word("account.saveThisList")}</Button>
          </div>
        </section>
      ) : null}
      <BackToTop />
    </div>
  );
}

/** A 2-day list while shopping another section: priced at the 2-day store (Add all moves there). */
function TwoDayStore({ children }: { children: (storeId: string) => React.ReactNode }) {
  const { stores, location, hydrated } = useLocation();
  const open = useLocationModal((s) => s.open);
  if (!hydrated) return <div className="py-20 text-center"><Spinner /></div>;
  const id = stores.two_day?.id;
  if (id) return <>{children(id)}</>;
  return (
    <div className="py-16 text-center">
      <h2 className="text-xl font-bold">{location ? word("common.weAreNotHere") : word("common.whereShouldWeDeliver")}</h2>
      <p className="mx-auto mt-2 max-w-md text-muted">{location ? word("account.rationmart2DayDelivery") : word("account.chooseYourDeliveryLocation")}</p>
      <Button className="mt-4" onClick={open}>{location ? word("common.changeLocation") : word("account.chooseLocation")}</Button>
    </div>
  );
}

/**
 * Account > Your monthly list. firstlist build (0149): while no list is saved (and to visitors) the questions come
 * first; Make my list asks for a login when needed and the answers wait in memory. With a saved list it opens on
 * the list, as before.
 */
export default function PlanPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const signedIn = status === "signed_in";
  const current = useLocation((s) => s.section);
  const made = useFirstList((s) => s.made);
  const kept = useFirstList((s) => s.answers);
  const make = useFirstList((s) => s.make);
  // ?section= (a saved list of that section), read on the client so the page needs no Suspense boundary; the first
  // render is the spinner either way (the login is still being read), so server and client agree.
  const [asked] = useState<Section | null>(() => {
    const q = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("section");
    return (["ten_min", "two_day", "b2b"] as const).find((x) => x === q) ?? null;
  });
  const plansKey = ["ration-plans"] as const;
  const plans = useQuery({ queryKey: plansKey, queryFn: () => uspApi.plan.list(), enabled: signedIn });

  if (status === "loading" || (signedIn && plans.isLoading)) return <div className="py-20 text-center"><Spinner /></div>;
  const list = plans.data ?? [];
  if (showQuestions({ signedIn, savedCount: list.length, answered: made, asked })) {
    return (
      <FirstListQuestions initial={kept} onMake={(a) => {
        make(a);
        if (!signedIn) router.push(`/login?next=${encodeURIComponent("/account/plan")}`);
      }} />
    );
  }
  const section: Section = made && !asked ? "two_day" : planSection(asked, current, list.map((p) => p.section));
  const saved = list.find((p) => p.section === section) ?? null;
  const body = (storeId: string) => <Plan key={`${section}:${storeId}`} storeId={storeId} section={section} saved={saved} plansKey={plansKey} />;
  // The section being shopped keeps its usual checks (location, closed, B2B); a 2-day list elsewhere uses the 2-day store.
  if (section === current) return <StoreGate>{body}</StoreGate>;
  if (addAllSwitches(section)) return <TwoDayStore>{body}</TwoDayStore>;
  return <OtherSection section={section} />;
}

/** A saved list of another section (10-minute or Business): switch to it to see today's prices, as before. */
function OtherSection({ section }: { section: Section }) {
  const setSection = useLocation((s) => s.setSection);
  return (
    <div className="mx-auto max-w-2xl space-y-3.5 py-6">
      <h1 className="text-display font-black leading-tight">{W.title}</h1>
      <section className="rounded-[20px] bg-cream p-4">
        <h2 className="text-section font-extrabold">{word("account.thisListIsFor")}{SECTION_NAME[section]}{word("account.delivery")}</h2>
        <p className="text-caption text-muted">{word("account.switchTo")}{SECTION_NAME[section]}{word("account.toSeeTodayS")}</p>
        <Button className="mt-3" onClick={() => setSection(section)}>{word("account.switchTo")}{SECTION_NAME[section]}</Button>
      </section>
    </div>
  );
}
