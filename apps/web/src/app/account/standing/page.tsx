"use client";

import {
  addDays,
  clockWords,
  DAY_LONG,
  dateWords,
  describeStandingError,
  isoDow,
  istDate,
  STANDING_OFF_NOTE,
  STANDING_PRICES_NOTE,
  standingAmountWords,
  standingDateNote,
  standingDateOpen,
  standingPatternWords,
  windowWords,
  type StandingDate,
  type StandingLine,
  type StandingOrder,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { PageHead, Sheet, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button, Card, Tag, type TagTone } from "@/components/ui";
import { b2bOrdersApi } from "@/lib/api";
import { word } from "@ration/shared/src/words";

const STATE_TAG: Record<StandingDate["state"], { label: string; tone: TagTone }> = {
  comes: { label: word("account.comes"), tone: "mint" },
  changed: { label: word("account.changed"), tone: "cream" },
  skipped: { label: word("common.skipped"), tone: "muted" },
  sent: { label: word("account.withTheShop"), tone: "primary" },
  problem: { label: word("account.notSent"), tone: "danger" },
};

/**
 * Account › Standing orders (b2border build, 0151; the B2B-StandingWeek mockup): each standing order
 * with the weeks ahead. Each coming day: its estimate at today's prices (the bill once made, as it leaves the shop:
 * standing build, 0173), Change (this day only, or every
 * such day) and Skip until the cut-off the evening before; after it, the day is with the shop. Pause
 * until a date (it starts again by itself), Stop, Change for good, and the delivered orders.
 */
export default function StandingOrdersPage() {
  const userId = useRequireLogin("/account/standing");
  const mine = useQuery({ queryKey: ["standing", userId], queryFn: () => b2bOrdersApi.standingMine(), enabled: !!userId });
  return (
    <div className="mx-auto max-w-2xl space-y-3 py-6">
      <PageHead title={word("account.standingOrders")} sub={word("account.theSameOrderOnThe")} back="/account" />
      {mine.isLoading ? <Skeleton className="h-48" /> : null}
      {mine.isError ? (
        <p className="text-body text-danger-ink">{word("account.couldNotLoadYourStandingOrders")}<button type="button" className="cursor-pointer font-bold underline" onClick={() => void mine.refetch()}>{word("common.tryAgain")}</button></p>
      ) : null}
      {mine.data ? (
        <>
          {/* standing build (0173): RationMart turned standing orders off for now. */}
          {mine.data.standing_on === false ? (
            <Card tone="cream"><p className="text-label font-extrabold" role="status">{STANDING_OFF_NOTE}</p></Card>
          ) : null}
          {mine.data.standing.length === 0 ? (
            <Card tone="cream">
              <h2 className="text-section font-extrabold">{word("account.theWeekSStock")}</h2>
              <p className="mt-1 text-caption text-muted">
                {word("account.aStandingOrderComes")}{clockWords(mine.data.message_at)}{word("account.weSendTheDay")}{clockWords(mine.data.cutoff)}.
              </p>
            </Card>
          ) : null}
          {mine.data.standing.map((so) => <StandingCard key={so.id} so={so} cutoff={mine.data.cutoff} userId={userId} />)}
          {mine.data.standing_on === false ? null : (
            <Link href="/account/standing/setup"
              className={`block rounded-xl px-4 py-3 text-center font-extrabold ${mine.data.standing.length ? "border-[1.5px] border-primary-ink bg-card text-primary-ink hover:bg-mint" : "bg-gold text-on-gold hover:brightness-95"}`}>
              {word("account.setUpAStanding")}
            </Link>
          )}
        </>
      ) : null}
    </div>
  );
}

function StandingCard({ so, cutoff, userId }: { so: StandingOrder; cutoff: string; userId: string }) {
  const qc = useQueryClient();
  const [changing, setChanging] = useState<StandingDate | null>(null);
  const [pausing, setPausing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = async () => {
    setError(null);
    await qc.invalidateQueries({ queryKey: ["standing", userId] });
  };
  const act = useMutation({
    mutationFn: async (f: () => Promise<unknown>) => {
      try {
        await f();
      } catch (e) {
        throw new Error(describeStandingError(e));
      }
    },
    onSuccess: done,
    onError: (e) => setError(e instanceof Error ? e.message : word("common.couldNotSave")),
  });
  const coming = so.dates.slice(0, 8);

  return (
    <Card>
      <p className="text-micro font-extrabold uppercase tracking-wide text-muted">{so.store_name}</p>
      <h2 className="text-section font-extrabold">{standingPatternWords(so)}</h2>
      <p className="text-caption text-muted">
        {windowWords(so.window_from, so.window_to)} · {so.payment === "prepaid" ? word("account.prepaidOnlineOrAt") : word("account.payAtDelivery")} · {so.address_line}
      </p>
      {so.paused_until ? (
        <div className="mt-2 rounded-card bg-cream p-3">
          <p className="text-label">{word("account.pausedUntil")}{dateWords(so.paused_until)}{word("account.itStartsAgainBy")}</p>
          <Button className="mt-1" variant="ghost" size="sm" onClick={() => act.mutate(() => b2bOrdersApi.standingPause(so.id, null))}>{word("account.startAgainNow")}</Button>
        </div>
      ) : null}

      <ul className="mt-2 divide-y divide-line-soft">
        {coming.map((d) => {
          const open = standingDateOpen(d);
          const tag = STATE_TAG[d.state];
          return (
            <li key={d.date} className="space-y-1 py-2">
              <div className="flex items-center gap-2">
                <span className="flex-1 text-label font-extrabold">{dateWords(d.date)}</span>
                <Tag label={tag.label} tone={tag.tone} />
              </div>
              {d.state !== "skipped" ? <p className="text-caption">{d.items} {d.items === 1 ? word("common.item3") : word("common.items2")} · {standingAmountWords(d.amount, d.billed)}</p> : null}
              <p className={`text-caption ${d.state === "problem" ? "text-danger-ink" : "text-muted"}`}>{standingDateNote(d, cutoff)}</p>
              {open ? (
                <div className="flex flex-wrap gap-2">
                  {d.state === "skipped" ? (
                    <Button variant="secondary" size="sm" onClick={() => act.mutate(() => b2bOrdersApi.standingSkip(so.id, d.date, false))}>{word("account.undoSkip")}</Button>
                  ) : (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => setChanging(d)}>{word("common.change")}</Button>
                      <Button variant="ghost" size="sm" onClick={() => act.mutate(() => b2bOrdersApi.standingSkip(so.id, d.date, true))}>{word("common.skip")}</Button>
                    </>
                  )}
                </div>
              ) : d.order_id ? (
                <Link href={`/account/orders/${d.order_id}`} className="text-label font-extrabold text-primary-ink hover:underline">{word("account.seeTheOrder")}</Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-caption text-muted">{STANDING_PRICES_NOTE}{word("account.theEveningMessageHas")}</p>
      {error ? <p className="mt-1 text-caption text-danger-ink" role="alert">{error}</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href={`/account/standing/setup?id=${so.id}`} className="inline-flex h-9 items-center rounded-xl border-[1.5px] border-primary-ink bg-card px-3 text-label font-bold text-primary-ink hover:bg-mint">{word("account.changeForGood")}</Link>
        {so.paused_until ? null : <Button variant="ghost" size="sm" onClick={() => setPausing(true)}>{word("account.pause")}</Button>}
        <Button variant="ghost" size="sm" onClick={() => setStopping(true)}>{word("account.stop")}</Button>
      </div>
      {so.delivered.length ? (
        <>
          <h3 className="mt-3 text-label font-extrabold">{word("account.delivered")}</h3>
          <ul>
            {so.delivered.map((o) => (
              <li key={o.order_id}>
                <Link href={`/account/orders/${o.order_id}`} className="flex min-h-9 items-center gap-2 text-caption hover:underline">
                  <span className="flex-1">#{o.order_number} · {dateWords(istDate(o.delivered_at))}</span>
                  <b>{formatInr(o.total)}</b> ›
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <ChangeDaySheet so={so} date={changing} onClose={() => setChanging(null)} onSaved={done} />
      <Sheet open={pausing} onClose={() => setPausing(false)} title={word("account.pauseUntil")} subtitle={word("account.nothingComesUntilThen")}>
        <div className="space-y-2">
          {[1, 2, 4].map((w) => {
            const until = addDays(so.open_from, 7 * w);
            return (
              <Button key={w} variant="secondary" full onClick={() => { setPausing(false); act.mutate(() => b2bOrdersApi.standingPause(so.id, until)); }}>
                {dateWords(until)} ({w} {w === 1 ? word("account.week") : word("account.weeks")})
              </Button>
            );
          })}
        </div>
      </Sheet>
      <Sheet open={stopping} onClose={() => setStopping(false)} title={word("account.stopThisStandingOrder")} subtitle={word("account.noMoreOrdersCome")}
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setStopping(false)}>{word("common.keepIt")}</Button>
            <Button variant="danger" className="flex-1" onClick={() => { setStopping(false); act.mutate(() => b2bOrdersApi.standingStop(so.id)); }}>{word("account.yesStopIt")}</Button>
          </div>
        }>
        <span />
      </Sheet>
    </Card>
  );
}

/** Change one day's list: only this day, or every such day from now on ("Change only Monday, 7 Dec, or every Monday?"). */
function ChangeDaySheet({ so, date, onClose, onSaved }: { so: StandingOrder; date: StandingDate | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [lines, setLines] = useState<StandingLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dow = date ? isoDow(date.date) : 0;
  const listDay = so.same_list || so.frequency === "monthly" ? 0 : dow;
  const base = so.lists.filter((l) => l.day === listDay);
  const info = new Map(so.lists.map((l) => [l.product_id, l]));
  const current = lines ?? date?.own_list ?? base.map((l) => ({ product_id: l.product_id, quantity: l.quantity }));
  const save = useMutation({
    mutationFn: async (forGood: boolean) => {
      try {
        await b2bOrdersApi.standingChangeDay(so.id, date!.date, current, forGood);
      } catch (e) {
        throw new Error(describeStandingError(e));
      }
    },
    onSuccess: async () => {
      setLines(null);
      onClose();
      await onSaved();
    },
    onError: (e) => setError(e instanceof Error ? e.message : word("common.couldNotSave")),
  });
  const close = () => {
    setLines(null);
    setError(null);
    onClose();
  };
  const dayName = DAY_LONG[dow - 1] ?? "";
  const amount = current.reduce((n, l) => n + (info.get(l.product_id)?.price ?? 0) * l.quantity, 0);
  const step = (id: string, by: number) => setLines(current.map((x) => (x.product_id === id ? { ...x, quantity: Math.min(500, Math.max(1, x.quantity + by)) } : x)));
  return (
    <Sheet open={!!date} onClose={close} title={date ? word("account.change", { date: dateWords(date.date) }) : ""} subtitle={word("account.estimateAtTodayS", { amount: formatInr(amount) })}
      footer={
        <div className="space-y-2">
          {error ? <p className="text-caption text-danger-ink" role="alert">{error}</p> : null}
          <Button full loading={save.isPending && save.variables === false} onClick={() => save.mutate(false)}>{date ? word("account.onlyThis", { dayName }) : word("account.onlyThisDay")}</Button>
          {so.frequency === "monthly" ? null : <Button full variant="secondary" loading={save.isPending && save.variables === true} onClick={() => save.mutate(true)}>{word("account.every")}{dayName}</Button>}
        </div>
      }>
      <ul className="divide-y divide-line-soft">
        {current.map((l) => {
          const p = info.get(l.product_id);
          return (
            <li key={l.product_id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-label">{p?.name ?? word("account.item")}</p>
                <p className="text-caption text-muted">{p ? word("account.today2", { unit_label: p.unit_label, price: formatInr(p.price) }) : ""}</p>
              </div>
              <button type="button" aria-label={word("common.oneLess")} className="h-9 w-9 cursor-pointer rounded-full border border-line text-primary-ink hover:bg-mint" onClick={() => step(l.product_id, -1)}>−</button>
              <b className="w-8 text-center text-label">{l.quantity}</b>
              <button type="button" aria-label={word("common.oneMore")} className="h-9 w-9 cursor-pointer rounded-full border border-line text-primary-ink hover:bg-mint" onClick={() => step(l.product_id, 1)}>+</button>
              {current.length > 1 ? (
                <button type="button" aria-label={word("common.remove")} className="h-9 w-9 cursor-pointer rounded-full text-muted hover:bg-sunken" onClick={() => setLines(current.filter((x) => x.product_id !== l.product_id))}>✕</button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
