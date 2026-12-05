"use client";

import { storeIdOf, type Product } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop, RequestIt } from "@/components/home/ending";
import { Eyebrow, MoreCount, RowSkeleton, Thumb, TileButton } from "@/components/home/parts";
import { SignInCard, useTopUp, useUpcomingFestival } from "@/components/home/tiles";
import { catalogApi, discoverApi, dishesApi, uspApi } from "@/lib/api";
import { addLines, rupees, useUserId } from "@/lib/discover";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const card = "mt-3.5 rounded-[20px] border border-line bg-card p-4";

/** "Your kitchen": the staples that usually go on the list around now, at the usual quantities. */
function KitchenCard({ storeId }: { storeId: string }) {
  const topUp = useTopUp(storeId);
  const [state, setState] = useState<"idle" | "busy" | "done" | "later">("idle");
  const items = topUp.data ?? [];
  if (topUp.isPending && topUp.fetchStatus !== "idle") return <RowSkeleton />;
  if (!items.length || state === "later") return null;
  const add = async () => {
    setState("busy");
    await addLines(storeId, items.map((p) => ({ product_id: p.id, quantity: p.quantity })), items).catch(() => 0);
    setState("done");
  };
  return (
    <section className={card} aria-labelledby="kitchen">
      <Eyebrow>{word("forYou.yourKitchen")}</Eyebrow>
      <h2 id="kitchen" className="mt-0.5 text-section font-extrabold">{word("common.kitchenBasicsReadyWhen")}</h2>
      <p className="text-caption text-muted">{word("common.aFewKitchenBasics")}</p>
      <ul className="mt-2.5 space-y-2.5">
        {items.map((p) => (
          <li key={p.id} className="flex items-center gap-3">
            <Thumb src={p.images[0]} alt="" className="h-10 w-10 rounded-btn" />
            <Link href={`/product/${p.slug}`} className="min-w-0 flex-1 truncate text-body font-semibold hover:underline">{p.name}</Link>
            <span className="shrink-0 text-label font-bold text-mint-ink">{p.quantity > 1 ? `${p.quantity} × ` : ""}{p.unit_label} · {formatInr(p.price * p.quantity)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3.5 flex flex-wrap gap-2">
        <TileButton busy={state === "busy"} onClick={() => void add()}>{state === "done" ? word("common.added") : word("common.addTheseToCart")}</TileButton>
        <TileButton tone="outline" onClick={() => setState("later")}>{word("common.notNow")}</TileButton>
      </div>
    </section>
  );
}

/** The saved monthly list (ration plan) with today's prices, and the budget it was made for. */
function useMonthlyList(storeId: string) {
  const section = useLocation((s) => s.section);
  const userId = useUserId();
  const plan = useQuery({ queryKey: ["ration-plan", section], queryFn: () => uspApi.plan.get(section), enabled: !!userId });
  const products = useQuery({
    queryKey: ["ration-plan-products", storeId, plan.data?.updated_at ?? ""],
    queryFn: () => catalogApi.byIds(storeId, plan.data!.items.map((i) => i.product_id)),
    enabled: !!plan.data?.items.length,
  });
  const lines = (plan.data?.items ?? []).flatMap((i) => {
    const p = (products.data ?? []).find((x) => x.id === i.product_id);
    return p ? [{ product: p as Product, quantity: i.quantity }] : [];
  });
  const total = lines.reduce((n, l) => n + l.product.price * l.quantity, 0);
  return { plan: plan.data, lines, total, loading: plan.isPending && !!userId };
}

function MonthlyCards({ storeId }: { storeId: string }) {
  const { plan, lines, total } = useMonthlyList(storeId);
  if (!plan || !lines.length) {
    return (
      <section className="mt-3.5 rounded-[20px] bg-mint p-4">
        <Eyebrow tone="primary">{word("common.yourMonthlyList")}</Eyebrow>
        <h2 className="mt-0.5 text-section font-extrabold">{word("forYou.aMonthSStaples")}</h2>
        <p className="text-caption text-muted">{word("forYou.tellUsYourBudget")}</p>
        <TileButton href="/account/plan" className="mt-3">{word("common.makeMyList")}</TileButton>
      </section>
    );
  }
  // firstlist build (0149): the budget is optional; with none the budget card stays hidden.
  const budget = plan.monthly_budget ?? 0;
  const pct = budget > 0 ? Math.round((total / budget) * 100) : null;
  return (
    <>
      <section className="mt-3.5 rounded-[20px] bg-mint p-4">
        <Eyebrow tone="primary">{word("common.yourMonthlyList")}</Eyebrow>
        <h2 className="mt-0.5 text-section font-extrabold">{word("common.yourMonthSEssentials")}</h2>
        <p className="text-caption text-muted">{word("common.yourUsualItemsFor")}</p>
        <div className="mt-3 flex gap-1.5">
          {lines.slice(0, 4).map((l) => <Thumb key={l.product.id} src={l.product.images[0]} alt={l.product.name} tone="card" className="h-11 w-11 rounded-btn" />)}
          {lines.length > 4 ? <MoreCount n={lines.length - 4} className="h-11 w-11 rounded-btn" /> : null}
        </div>
        <div className="mt-3.5 flex flex-wrap gap-2">
          <TileButton href="/monthly">{word("common.takeALook")}</TileButton>
          <TileButton href="/account/plan" tone="outline">{word("forYou.editMyList")}</TileButton>
        </div>
      </section>
      {pct !== null ? (
        <section className={card}>
          <div className="flex items-start justify-between gap-2">
            <Eyebrow>{word("forYou.yourMonthlyBudget")}</Eyebrow>
            <Link href="/account/plan" className="text-caption font-bold text-primary-ink underline">{word("common.changeBudget")}</Link>
          </div>
          {/* The list at today's prices against the budget it was made for: words the numbers back. */}
          <h2 className="mt-0.5 text-section font-extrabold">{pct <= 90 ? word("forYou.comfortablyOnTrack") : pct <= 100 ? word("forYou.rightOnYourBudget") : word("forYou.aLittleOverYour")}</h2>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={word("forYou.yourListComesToOf", { total: rupees(total), budget: rupees(budget) })}>
            <div className={`h-full rounded-full ${pct <= 100 ? "bg-primary" : "bg-gold"}`} style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
          <p className="mt-1.5 text-caption text-muted">{word("forYou.yourListComesTo")}{rupees(total)}{word("common.of")}{rupees(budget)}{word("forYou.atTodaySPrices")}</p>
        </section>
      ) : null}
    </>
  );
}

/** "Your savings" from the customer's own bills, against MRP (boxes at ₹0 are left out). */
function SavingsBlock() {
  const userId = useUserId();
  const month = useQuery({ queryKey: ["savings", "month", userId], queryFn: () => discoverApi.savings("month"), enabled: !!userId, retry: 0 });
  const year = useQuery({ queryKey: ["savings", "year", userId], queryFn: () => discoverApi.savings("year"), enabled: !!userId, retry: 0 });
  const m = month.data;
  const y = year.data;
  if (!m?.total && !y?.total) return null;
  const boxes = m ? [{ a: m.on_mrp, l: word("common.againstMrp") }, { a: m.coupons, l: word("forYou.fromCoupons") }, { a: m.combos, l: word("forYou.combosAndOffers") }].filter((b) => b.a > 0) : [];
  return (
    <section id="savings" className={card}>
      <Eyebrow>{word("forYou.yourSavings")}</Eyebrow>
      <h2 className="mt-0.5 text-section font-extrabold">{m?.total ? word("common.niceYouSavedThis", { total: rupees(m.total) }) : word("forYou.youVeSavedThis", { total: rupees(y!.total) })}</h2>
      {boxes.length > 1 ? (
        <div className="mt-2.5 grid gap-2" style={{ gridTemplateColumns: `repeat(${boxes.length}, minmax(0, 1fr))` }}>
          {boxes.map((b) => <div key={b.l} className="rounded-card bg-sunken p-2.5"><p className="text-body font-black">{rupees(b.a)}</p><p className="text-small text-muted">{b.l}</p></div>)}
        </div>
      ) : null}
      <p className="mt-2.5 text-caption text-muted">
        {word("common.fromYourOwnBills")}{m?.total && y?.total && y.total > m.total ? word("forYou.thisYearSoFar", { total: rupees(y.total) }) : ""}
      </p>
    </section>
  );
}

/** The festival planner card: the coming festival, a few of its items, the planner and its recipes. */
function FestivalCard({ storeId }: { storeId: string }) {
  const upcoming = useUpcomingFestival(storeId);
  const twoDay = useLocation((s) => s.section === "two_day");
  const coming = useQuery({ queryKey: ["festivals-coming"], queryFn: () => dishesApi.festivalsComing(3), enabled: upcoming.isSuccess && !upcoming.data, staleTime: 30 * 60_000, retry: 0 });
  const f = upcoming.data;
  const next = coming.data?.[0];
  if (!f && !next) return null;
  const id = f?.festival_id ?? next!.festival_id;
  return (
    <section className="mt-3.5 rounded-[20px] bg-primary-dark p-4 text-on-primary">
      <Eyebrow tone="goldOnGreen">{word("common.festivalPlanner")}</Eyebrow>
      <h2 className="mt-0.5 text-section font-extrabold">{f?.title ?? word("forYou.isOnItsWay", { name: next!.name })}</h2>
      <p className="text-caption text-on-primary-muted">{f?.line ?? word("common.shallWeGetYour")}{twoDay ? "" : word("common.bulkItemsComeEasy")}</p>
      {f?.preview.length ? (
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {f.preview.map((p) => <li key={p.product_id} className="rounded-full bg-white/15 px-3 py-1.5 text-caption font-semibold">{p.label}</li>)}
        </ul>
      ) : null}
      <div className="mt-3.5 flex flex-wrap gap-2">
        <TileButton tone="gold" href={`/festival?f=${id}`}>{word("common.planMyFestiveList")}</TileButton>
        <Link href={`/festival?f=${id}#recipes`} className="inline-flex min-h-9 items-center rounded-btn border-[1.5px] border-on-primary/70 px-3 text-caption font-extrabold text-on-primary hover:bg-white/10">{word("common.festivalRecipes")}</Link>
      </div>
    </section>
  );
}

function EntryRow({ href, title, line, action, icon }: { href: string; title: string; line: string; action: string; icon: React.ReactNode }) {
  return (
    <Link href={href} className="mt-3.5 flex items-center gap-3 rounded-[20px] border border-line bg-card p-4 hover:bg-sunken">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-card bg-mint text-primary-ink" aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-card-title font-extrabold">{title}</span>
        <span className="block text-caption text-muted">{line}</span>
      </span>
      <span className="shrink-0 rounded-btn border-[1.5px] border-primary-ink px-3 py-1.5 text-caption font-extrabold text-primary-ink">{action}</span>
    </Link>
  );
}

const icon = (d: string) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={d} /></svg>;

function ForYou({ storeId }: { storeId: string }) {
  const signedIn = useAuth((s) => s.status === "signed_in");
  const profile = useAuth((s) => s.profile);
  const first = profile?.full_name?.trim().split(/\s+/)[0];
  return (
    <div className="py-6">
      <h1 className="text-display font-black leading-tight lg:text-[2rem]">{first ? word("forYou.pickedForYou3", { first }) : word("forYou.pickedForYou")}</h1>
      <p className="text-caption text-muted lg:text-body">{word("forYou.aFewThingsThat")}</p>
      {/* web build: two columns on a laptop: what is picked for the customer on the left, the
          planners and other ways to shop on the right. One column on a phone and a tablet. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
      <div className="min-w-0">
      {signedIn ? (
        <>
          <KitchenCard storeId={storeId} />
          {storeIdOf(storeId) ? <MonthlyCards storeId={storeId} /> : null}
          <SavingsBlock />
        </>
      ) : <SignInCard />}
      </div>
      <div className="min-w-0">
      <FestivalCard storeId={storeId} />
      <EntryRow href="/photo-order" title={word("forYou.snapOrPasteYour")} line={word("forYou.aHandwrittenListOr")} action={word("common.tryIt")}
        icon={icon("M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z")} />
      <EntryRow href="/cook" title={word("common.cookTonight")} line={word("forYou.pickADishWe")} action={word("forYou.open")}
        icon={icon("M4 11h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6zM8 7c0-2 2-2 2-4M13 7c0-2 2-2 2-4")} />
      <EntryRow href="/family" title={word("common.familyCart")} line={word("common.everyoneAtHomeAdds")} action={word("forYou.open")}
        icon={icon("M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a6 6 0 0 1 12 0M12 20a6 6 0 0 1 10 0")} />
      <EntryRow href="/checkout" title={word("common.orderForYourParents")} line={word("forYou.sendItToFamily")} action={word("forYou.start")}
        icon={icon("M3 11 12 4l9 7v9h-6v-6H9v6H3z")} />
      </div>
      </div>
      <BackToTop />
      <RequestIt />
    </div>
  );
}

export default function ForYouPage() {
  return <StoreGate explore>{(storeId) => <ForYou storeId={storeId} />}</StoreGate>;
}
