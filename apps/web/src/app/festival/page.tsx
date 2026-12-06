"use client";

import { storeIdOf } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { PeopleStepper, PlanList, useTicks } from "@/components/cook/PlanList";
import { BackToTop, RequestIt } from "@/components/home/ending";
import { Eyebrow, RowSkeleton, Thumb, TileButton } from "@/components/home/parts";
import { Rail, Spinner } from "@/components/ui";
import { dishesApi } from "@/lib/api";
import { addLines } from "@/lib/discover";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const day = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });

/**
 * The festival planner (0119): Hyderabad's coming festivals, the festive list for the people at home
 * (ticked when not already bought), its recipes, and what the customer bought for it last time. Fixed
 * rules on a list the team writes and reviews; the customer ticks and adds. Warm words, no countdown.
 */
function Festival({ storeId }: { storeId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const twoDay = useLocation((s) => s.section === "two_day");
  const store = storeIdOf(storeId);
  const coming = useQuery({ queryKey: ["festivals-coming", 6], queryFn: () => dishesApi.festivalsComing(6), staleTime: 30 * 60_000 });
  const id = params.get("f") ?? coming.data?.[0]?.festival_id ?? null;
  const [people, setPeople] = useState(4);
  const plan = useQuery({ queryKey: ["festival-plan", id, people, store], queryFn: () => dishesApi.festivalPlan(id!, people, store), enabled: !!id, placeholderData: (p) => p, retry: 0 });
  const { ticked, toggle } = useTicks(plan.data?.lines);
  const [again, setAgain] = useState<"idle" | "busy" | "done">("idle");
  const f = plan.data;
  const lastAvailable = (f?.last_time?.items ?? []).filter((i) => i.available);

  if (coming.isPending) return <div className="py-20 text-center"><Spinner /></div>;
  if (!id) {
    return (
      <div className="py-6">
        <h1 className="text-display font-black">{word("common.festivalPlanner")}</h1>
        <p className="mt-2 text-body text-muted">{word("festival.noFestivalsOnThe")}</p>
        <BackToTop />
        <RequestIt />
      </div>
    );
  }
  const hasLast = !!f?.last_time && lastAvailable.length > 0;
  return (
    <div className="py-6">
      <section className="rounded-[20px] bg-primary-dark p-4 text-on-primary lg:p-6">
        <Eyebrow tone="goldOnGreen">{word("common.festivalPlanner")}</Eyebrow>
        <h1 className="mt-0.5 text-title font-black">{f ? word("festival.isComingUp", { name: f.name }) : word("festival.yourFestiveList")}</h1>
        <p className="text-caption text-on-primary-muted">
          {f?.day ? word("festival.on", { day: day(f.day) }) : ""}{word("common.shallWeGetYour")}{twoDay ? "" : word("common.bulkItemsComeEasy")}
        </p>
        {f?.short_line ? <p className="mt-1 text-caption text-on-primary-muted">{f.short_line}</p> : null}
      </section>
      {(coming.data?.length ?? 0) > 1 ? (
        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto" role="radiogroup" aria-label={word("festival.festival")}>
          {coming.data!.map((x) => {
            const on = x.festival_id === id;
            return (
              <button key={x.festival_id} type="button" role="radio" aria-checked={on} onClick={() => router.replace(`/festival?f=${x.festival_id}`, { scroll: false })}
                className={`min-h-9 shrink-0 cursor-pointer rounded-full border px-3.5 text-label font-bold ${on ? "border-transparent bg-primary text-on-primary" : "border-line bg-card hover:bg-sunken"}`}>
                {x.name} · {day(x.day)}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* web build: on a laptop the list on the left and "Last time" beside it (when there is one). */}
      <div className={`lg:mt-[var(--section-gap)] lg:grid lg:items-start lg:gap-6 ${hasLast ? "lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" : ""}`}>
      <section className="mt-3.5 rounded-[20px] border border-line bg-card p-4 lg:mt-0 lg:p-5" aria-label={word("festival.yourFestiveList")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-3">
          <h2 className="text-section font-extrabold">{word("festival.yourFestiveList")}</h2>
          <PeopleStepper value={people} onChange={setPeople} />
        </div>
        {plan.isPending ? <div className="py-8 text-center"><Spinner /></div> : !f ? (
          <p className="py-6 text-center text-body text-muted">{word("common.weCouldnTMake")}</p>
        ) : (
          <>
            {f.unavailable.length ? <p className="mt-2 text-caption text-muted">{word("common.notInStockHere")}{f.unavailable.join(", ")}.</p> : null}
            <PlanList storeId={storeId} lines={f.lines} ticked={ticked} toggle={toggle} source={{ from: "list", list: "festival" }} />
          </>
        )}
      </section>

      {f?.last_time && hasLast ? (
        <section className="mt-3.5 rounded-[20px] bg-cream p-4 lg:mt-0 lg:p-5">
          <Eyebrow tone="gold">{word("festival.lastTime2")}</Eyebrow>
          <h2 className="mt-0.5 text-card-title font-extrabold">{word("festival.whatYouBoughtFor")}{f.name}{word("festival.lastTime")}</h2>
          <ul className="mt-2 text-caption leading-relaxed text-muted">
            {f.last_time.items.map((i) => <li key={i.product_id}>{i.quantity} × {i.name} {i.unit_label}{i.available ? "" : word("festival.notInStockNow")}</li>)}
          </ul>
          <TileButton className="mt-3" busy={again === "busy"} onClick={() => void (async () => {
            setAgain("busy");
            await addLines(storeId, lastAvailable.map((i) => ({ product_id: i.product_id, quantity: i.quantity })), [], { from: "list", list: "festival" }).catch(() => 0);
            setAgain("done");
          })()}>{again === "done" ? word("common.added") : word("festival.addTheSameAgain")}</TileButton>
        </section>
      ) : null}
      </div>

      <div id="recipes">
        <Rail items={f?.dishes} min={1} itemClass="w-44" wide="tiles" lines={2} head={{ title: word("common.festivalRecipes"), subtitle: word("festival.tapOneForIts") }} keyOf={(d) => d.dish_id} render={(d) => (
          <Link href={`/cook?dish=${d.dish_id}`} className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-card hover:bg-sunken">
            <Thumb src={d.photo_url} alt="" tone="cream" className="h-24 w-full sm:h-36" />
            <span className="px-2.5 pb-2.5 pt-2 sm:px-4 sm:pb-4 sm:pt-3">
              <span className="block text-body font-extrabold sm:text-card-title">{d.name}</span>
              {d.short_line ? <span className="line-clamp-2 block text-small text-muted">{d.short_line}</span> : null}
            </span>
          </Link>
        )} />
      </div>
      {plan.isPending && !f ? <RowSkeleton /> : null}
      <BackToTop />
      <RequestIt />
    </div>
  );
}

export default function FestivalPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
      <StoreGate explore>{(storeId) => <Festival storeId={storeId} />}</StoreGate>
    </Suspense>
  );
}
