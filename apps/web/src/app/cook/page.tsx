"use client";

import { MEAL_LABEL, MEALS, storeIdOf, type DishCard, type Meal } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { PeopleStepper, PlanList, useTicks } from "@/components/cook/PlanList";
import { WeekPlanner } from "@/components/cook/WeekPlanner";
import { BackToTop, RequestIt } from "@/components/home/ending";
import { RowSkeleton, Thumb } from "@/components/home/parts";
import { Segmented, Spinner } from "@/components/ui";
import { dishesApi } from "@/lib/api";
import { useUserId } from "@/lib/discover";
import { word } from "@ration/shared/src/words";

/** "Sambar, Pesarattu and Dal tadka". */
const andList = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "");

/** "From your kitchen": dishes the customer's recent buying already covers (login only; hidden otherwise). */
function FromYourKitchen({ store }: { store: string | null }) {
  const userId = useUserId();
  const close = useQuery({ queryKey: ["home", "dishes-close", store, userId], queryFn: () => dishesApi.closeTo(store!, 6), enabled: !!userId && !!store, retry: 0 });
  const names = (close.data ?? []).slice(0, 3).map((d) => d.name);
  if (!names.length) return null;
  return (
    <p className="mt-3 rounded-card bg-mint p-3 text-caption leading-relaxed">
      <b>{word("cook.ideasForTonight")}</b> {andList(names)} {names.length === 1 ? word("cook.needs") : word("cook.need")}{word("cook.onlyACoupleOf")}
    </p>
  );
}

function DishList({ storeId, dish, people, setPeople }: { storeId: string; dish: DishCard; people: number; setPeople: (n: number) => void }) {
  const store = storeIdOf(storeId);
  const plan = useQuery({ queryKey: ["cook-tonight", dish.dish_id, people, store], queryFn: () => dishesApi.cookTonight(dish.dish_id, people, store), placeholderData: (prev) => prev, retry: 0 });
  const { ticked, toggle } = useTicks(plan.data?.lines);
  return (
    <section className="mt-3.5 rounded-[20px] border border-line bg-card p-4" aria-labelledby="dish-title">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line-soft pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <Thumb src={dish.photo_url} alt="" tone="cream" className="h-14 w-14 rounded-card" />
          <div className="min-w-0">
            <h2 id="dish-title" className="text-section font-extrabold">{dish.name}{word("common.for")}{people}</h2>
            <p className="text-caption text-muted">{[dish.is_veg ? "Veg" : "Non-veg", dish.minutes ? `about ${dish.minutes} minutes` : null].filter(Boolean).join(" · ")}</p>
            {dish.short_line ? <p className="text-caption text-muted">{dish.short_line}</p> : null}
          </div>
        </div>
        <PeopleStepper value={people} onChange={setPeople} />
      </div>
      {plan.isPending ? <div className="py-8 text-center"><Spinner /></div> : plan.isError || !plan.data ? (
        <p className="py-6 text-center text-body text-muted">{word("common.weCouldnTMake")}</p>
      ) : (
        <>
          {plan.data.unavailable.length ? <p className="mt-2 text-caption text-muted">{word("common.notInStockHere")}{plan.data.unavailable.join(", ")}.</p> : null}
          <PlanList storeId={storeId} lines={plan.data.lines} ticked={ticked} toggle={toggle} source={{ from: "dish", dish: dish.name }} />
        </>
      )}
    </section>
  );
}

function Cook({ storeId }: { storeId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [meal, setMeal] = useState<Meal | "all">("all");
  const dishes = useQuery({ queryKey: ["dishes", meal], queryFn: () => dishesApi.list(meal === "all" ? null : meal), staleTime: 30 * 60_000 });
  const chosenId = params.get("dish");
  const list = dishes.data ?? [];
  const dish = list.find((d) => d.dish_id === chosenId) ?? list[0] ?? null;
  const [peopleFor, setPeopleFor] = useState<{ dish: string; n: number } | null>(null);
  const people = dish && peopleFor?.dish === dish.dish_id ? peopleFor.n : (dish?.serves ?? 4);
  const week = params.get("week") === "1";
  const pick = (id: string) => router.replace(`/cook?dish=${id}`, { scroll: false });

  return (
    <div className="py-6">
      <h1 className="text-display font-black leading-tight lg:text-[2rem]">{week ? word("cook.planYourWeek") : word("common.cookTonight")}</h1>
      <p className="text-caption text-muted">{week ? word("cook.pickTheMealsWe") : word("cook.pickADishWe")}</p>
      <FromYourKitchen store={storeIdOf(storeId)} />
      {week ? (
        <WeekPlanner storeId={storeId} />
      ) : (
        // web build: on a laptop the dishes to pick from stand in a side panel on the left, the
        // chosen dish's list on the right; a phone and a tablet keep one column.
        <div className="lg:mt-[var(--section-gap)] lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6">
          <div className="lg:sticky lg:top-56 xl:top-40 lg:rounded-tile lg:border lg:border-line lg:bg-card lg:p-4">
          <Segmented className="mt-3.5 lg:mt-0" label={word("common.meal")} value={meal} onChange={(m) => setMeal(m)}
            options={[{ value: "all", label: word("common.all") }, ...MEALS.map((m) => ({ value: m, label: MEAL_LABEL[m] }))]} />
          {dishes.isPending ? <RowSkeleton /> : list.length ? (
            <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={word("common.dish")}>
              {list.map((d) => {
                const on = d.dish_id === dish?.dish_id;
                return (
                  <button key={d.dish_id} type="button" role="radio" aria-checked={on} onClick={() => pick(d.dish_id)}
                    className={`min-h-9 cursor-pointer rounded-full border px-3.5 text-label font-bold ${on ? "border-transparent bg-primary text-on-primary" : "border-line bg-card text-ink hover:bg-sunken"}`}>
                    {d.name}
                  </button>
                );
              })}
            </div>
          ) : <p className="mt-4 text-body text-muted">{word("cook.noDishesForThis")}</p>}
          </div>
          <div className="min-w-0 lg:[&>*:first-child]:mt-0">
          {dish ? <DishList key={dish.dish_id} storeId={storeId} dish={dish} people={people} setPeople={(n) => setPeopleFor({ dish: dish.dish_id, n })} /> : null}
          <p className="mt-3 text-center">
            <Link href="/cook?week=1" className="text-label font-bold text-primary-ink underline">{word("cook.planTheWholeWeek")}</Link>
          </p>
          </div>
        </div>
      )}
      {week ? <p className="mt-3 text-center"><Link href="/cook" className="text-label font-bold text-primary-ink underline">{word("cook.justTonightSDish")}</Link></p> : null}
      <BackToTop />
      <RequestIt />
    </div>
  );
}

export default function CookPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
      <StoreGate explore>{(storeId) => <Cook storeId={storeId} />}</StoreGate>
    </Suspense>
  );
}
