"use client";

import {
  STANDING_BOARD_ESTIMATE_NOTE,
  STANDING_BOARD_STATE_LABEL,
  STANDING_DAY_LABEL,
  boardAmountWords,
  boardPatternShort,
  businessTypeLabel,
  clockWords,
  createStandingBoardApi,
  dateWords,
  describeStandingBoardError,
  filterStandingBoard,
  groupStandingDays,
  standingDayCancelled,
  type StandingBoard,
  type StandingBoardDay,
  type StandingBoardState,
  type StandingDayState,
  type StandingSettings,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, StatGrid, Tabs, Tag, Toolbar } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { useMyShops } from "@/lib/shop";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { Button, Card, Select, Spinner, Stat, Table, fmtDate } from "./ui";

// standing build (0173, point 130): standing orders seen ahead. Built once here (Console 1), so Console 2 has it
// too: Ops > Standing orders (every shop, admins), the partner's Standing orders (their shop), and the Settings
// switch that turns standing orders off and on. Amounts are estimates at today's prices until the bill is made,
// just before the order leaves the shop. Standing orders are made only by the businesses' own standing orders
// (never by Console 2, never pushed from the test system), so Console 2's real-figures filter has nothing to
// leave out here. Fixed rules the team sets in Settings; nothing here is AI.

export const standingBoardApi = createStandingBoardApi(supabase);
const boardKey = (store: string | null) => ["standing-board", store ?? "all"] as const;
const settingsKey = ["standing-settings"] as const;

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const stateTone = (s: StandingBoardState) => (s === "running" ? "mint" : s === "stopped" ? "grey" : "cream");
const dayTone = (s: StandingDayState) => (s === "billed" || s === "sent" ? "mint" : s === "problem" ? "danger" : s === "skipped" || s === "off" ? "grey" : "cream");
const windowWords = (from: string, to: string) => `${clockWords(from)} to ${clockWords(to)}`;
const payWords = (p: "cod" | "prepaid") => (p === "prepaid" ? "Prepaid: online when billed, or at the door" : "At the door");

/** Console > Ops > Standing orders: every shop (admins). */
export function StandingOrdersPage() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: boardKey(null), queryFn: () => standingBoardApi.board(null), enabled: admin, refetchInterval: 60_000 });
  if (!admin) return <NotForRole crumbs={["Ops"]} title="Standing orders" who="admins (a shop sees its own under Standing orders in its menu)" />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Ops"]} title="Standing orders"
        sub={<>Every business&rsquo;s standing order by shop, and the coming 8 weeks. The switch and the times are in{" "}
          <Link href="/settings#standing-orders" className="font-bold text-primary-ink">Settings</Link>.</>} />
      {q.data ? <StandingBoardBody b={q.data} byShop link /> : q.error ? <p className="text-sm text-danger-ink">{describeStandingBoardError(q.error)}</p> : <Spinner />}
    </div>
  );
}

/** The partner's Standing orders: the same for their shop. */
export function PartnerStandingPage() {
  const { shop, shops } = useMyShops();
  const storeId = shop?.id ?? null;
  const q = useQuery({ queryKey: boardKey(storeId), queryFn: () => standingBoardApi.board(storeId), enabled: !!storeId, refetchInterval: 60_000 });
  if (shops.isLoading) return <Spinner />;
  if (!shop) return <EmptyState title="No shop yet" hint="Standing orders show here once you work at a shop." />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Shop"]} title="Standing orders"
        sub={<>Businesses&rsquo; standing orders at {shop.name}, and the coming 8 weeks, so you can plan stock and riders.
          Each order reaches your Orders at the evening cut-off.</>} />
      {q.data ? <StandingBoardBody b={q.data} /> : q.error ? <p className="text-sm text-danger-ink">{describeStandingBoardError(q.error)}</p> : <Spinner />}
    </div>
  );
}

function StandingBoardBody({ b, byShop, link }: { b: StandingBoard; byShop?: boolean; link?: boolean }) {
  const [tab, setTab] = useState<"standing" | "coming">("standing");
  const [store, setStore] = useState("");
  const [weekday, setWeekday] = useState(0);
  const [state, setState] = useState<StandingBoardState | "">("");
  const shops = [...new Map(b.standing.map((s) => [s.store_id, s.store_name])).entries()].sort((x, y) => x[1].localeCompare(y[1]));
  const f = filterStandingBoard(b, { store, weekday, state });
  const running = f.standing.filter((s) => s.state === "running");
  const groups = groupStandingDays(f.days);
  const week = groups.filter((g) => g.date < addDaysIso(b.today, 7));
  const weekAmount = week.reduce((sum, g) => sum + g.amount, 0);
  const weekOrders = week.reduce((sum, g) => sum + g.coming, 0);

  return (
    <>
      {!b.standing_on ? (
        <Card tone="cream">
          <p className="text-sm"><b>Standing orders are off.</b> No evening messages and no orders are made; an order already sent still comes.
            {" "}The businesses were told. Turn them on again in <Link href="/settings#standing-orders" className="font-bold text-primary-ink">Settings</Link>.</p>
        </Card>
      ) : null}
      <StatGrid cols={4}>
        <Stat label="Running" value={running.length} sub={`of ${f.standing.length} standing orders`} tone="mint" />
        <Stat label="Coming in 7 days" value={weekOrders} sub="orders" />
        <Stat label="Next 7 days (estimate)" value={`About ${formatInr(weekAmount)}`} sub="at today's prices" />
        <Stat label="Evening message, cut-off" value={`${clockWords(b.message_at)}, ${clockWords(b.cutoff)}`} sub="the evening before" />
      </StatGrid>

      <Toolbar card>
        {byShop && shops.length > 1 ? (
          <div className="w-56"><Select label="Shop" value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="">All shops</option>
            {shops.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select></div>
        ) : null}
        <div className="w-44"><Select label="Day" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
          <option value={0}>Any day</option>
          {DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
        </Select></div>
        <div className="w-56"><Select label="Status" value={state} onChange={(e) => setState(e.target.value as StandingBoardState | "")}>
          <option value="">Any status</option>
          {(Object.keys(STANDING_BOARD_STATE_LABEL) as StandingBoardState[]).map((k) => <option key={k} value={k}>{STANDING_BOARD_STATE_LABEL[k]}</option>)}
        </Select></div>
      </Toolbar>

      <Tabs label="Standing orders or the coming days" value={tab} onChange={setTab}
        tabs={[{ value: "standing", label: "Standing orders", count: f.standing.length }, { value: "coming", label: "Coming days (8 weeks)", count: groups.length }]} />
      <p className="text-xs text-muted">{STANDING_BOARD_ESTIMATE_NOTE}</p>

      {tab === "standing" ? (
        f.standing.length ? (
          <Table head={[...(byShop ? ["Shop"] : []), "Business", "Days", "Delivery time", "Pays", "Status", "Next", "Next amount"]}>
            {f.standing.map((s) => (
              <tr key={s.id}>
                {byShop ? <td className="px-2 py-2">{s.store_name}</td> : null}
                <td className="px-2 py-2"><b>{s.business_name ?? "Business"}</b>{s.business_type ? <div className="text-xs text-muted">{businessTypeLabel(s.business_type)}</div> : null}</td>
                <td className="px-2 py-2">{boardPatternShort(s)}<div className="text-xs text-muted">{s.items} {s.items === 1 ? "item" : "items"}</div></td>
                <td className="px-2 py-2">{windowWords(s.window_from, s.window_to)}</td>
                <td className="px-2 py-2 text-xs">{payWords(s.payment)}</td>
                <td className="px-2 py-2">
                  <Tag tone={stateTone(s.state)}>{STANDING_BOARD_STATE_LABEL[s.state]}</Tag>
                  {s.state === "paused" && s.paused_until ? <div className="text-xs text-muted">until {dateWords(s.paused_until)}</div> : null}
                  {s.state === "stopped" && s.stopped_at ? <div className="text-xs text-muted">{fmtDate(s.stopped_at)}</div> : null}
                </td>
                <td className="px-2 py-2">{s.next_date ? dateWords(s.next_date) : "—"}</td>
                <td className="px-2 py-2">{s.next_amount != null && s.next_date ? boardAmountWords(s.next_amount, true) : "—"}</td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState title="No standing orders here" hint="Businesses set them up in the app or on the website; they show here at once." />
      ) : groups.length ? (
        <div className="space-y-3">
          {groups.map((g) => (
            <Card key={g.date} title={dateWords(g.date)}
              actions={<span className="text-sm">{g.coming} {g.coming === 1 ? "order" : "orders"}{g.skipped ? `, ${g.skipped} not coming` : ""}{g.coming ? ` · ${boardAmountWords(g.amount, g.estimate)}` : ""}</span>}>
              <Table head={[...(byShop ? ["Shop"] : []), "Business", "Delivery time", "Items", "Amount", "Status"]}>
                {g.days.map((d) => <DayRow key={`${d.standing_order_id}-${d.date}`} d={d} byShop={byShop} link={link} />)}
              </Table>
            </Card>
          ))}
        </div>
      ) : <EmptyState title="Nothing comes in the next 8 weeks" hint={b.standing_on ? "No standing order has a coming date with these filters." : "Standing orders are off."} />}
    </>
  );
}

function DayRow({ d, byShop, link }: { d: StandingBoardDay; byShop?: boolean; link?: boolean }) {
  return (
    <tr>
      {byShop ? <td className="px-2 py-2">{d.store_name}</td> : null}
      <td className="px-2 py-2"><b>{d.business_name ?? "Business"}</b>{d.payment === "prepaid" ? <div className="text-xs text-muted">Prepaid</div> : null}</td>
      <td className="px-2 py-2">{windowWords(d.window_from, d.window_to)}</td>
      <td className="px-2 py-2">{d.items}</td>
      <td className="px-2 py-2">
        {boardAmountWords(d.amount, d.estimate) || "—"}
        {!d.estimate && d.quoted_amount != null && d.quoted_amount !== d.amount ? <div className="text-xs text-muted">Evening estimate {formatInr(d.quoted_amount)}</div> : null}
      </td>
      <td className="px-2 py-2">
        {standingDayCancelled(d) ? <Tag tone="grey">Cancelled</Tag> : <Tag tone={dayTone(d.state)}>{STANDING_DAY_LABEL[d.state]}</Tag>}
        {d.order_number ? (
          <div className="text-xs text-muted">{link && d.order_id ? <Link href={`/orders/${d.order_id}`} className="hover:underline">#{d.order_number}</Link> : `#${d.order_number}`}</div>
        ) : null}
        {d.state === "problem" && d.problem ? <div className="text-xs text-danger-ink">{d.problem}</div> : null}
      </td>
    </tr>
  );
}

const addDaysIso = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Settings > Orders and delivery > Standing orders: on or off, every change logged under the admin. */
export function StandingSwitchCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const s = useQuery({ queryKey: settingsKey, queryFn: standingBoardApi.settings, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="Standing orders">
      <p className="mb-3 text-xs text-muted">
        On: businesses set up standing orders, get the evening estimate and their orders are made at the cut-off. Each bill is made just
        before the order leaves the shop, at the prices then. Off: no new standing orders, no evening messages and no orders made; the ones
        set up pause (an order already sent to the shop still comes) and each business gets a message. On again: they run from the next date
        still open to changes, and each business gets a message with its next day.
      </p>
      {s.isLoading ? <Spinner /> : s.data ? <SwitchForm v={s.data} /> : <p className="text-sm text-danger-ink">{describeStandingBoardError(s.error)}</p>}
      <SettingChanges setting="standing_orders" />
    </Card>
  );
}

function SwitchForm({ v }: { v: StandingSettings }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const save = useMutation({
    mutationFn: (on: boolean) => standingBoardApi.setOn(on),
    onSuccess: (next) => {
      qc.setQueryData(settingsKey, next);
      void qc.invalidateQueries({ queryKey: ["standing-board"] });
      void qc.invalidateQueries({ queryKey: ["setting-changes"] });
    },
  });
  const who = `${v.businesses} ${v.businesses === 1 ? "business" : "businesses"}`;
  const flip = async () => {
    const next = !v.is_on;
    const yes = next
      ? await ask.confirm({ title: "Turn standing orders on again?", body: `They run from the next date still open to changes. ${who} get a message.`, confirmLabel: "Turn on" })
      : await ask.confirm({ title: "Turn standing orders off?", body: `They pause: no evening messages and no orders made. ${who} get a message.`, confirmLabel: "Turn off", danger: true });
    if (yes) save.mutate(next);
  };
  return (
    <div className="space-y-2 text-sm">
      <p>
        Standing orders are <b>{v.is_on ? "On" : "Off"}</b>
        {v.updated_by_name && v.changed_at ? <span className="text-xs text-muted"> · last changed by {v.updated_by_name}, {fmtDate(v.changed_at)}</span> : null}
      </p>
      <p className="text-xs text-muted">{v.active} standing {v.active === 1 ? "order" : "orders"} set up, from {who}. <Link href="/ops/standing" className="font-bold text-primary-ink">See them</Link></p>
      <Button variant={v.is_on ? "secondary" : "primary"} loading={save.isPending} onClick={() => void flip()}>{v.is_on ? "Turn off" : "Turn on"}</Button>
      {save.error ? <p className="text-sm text-danger-ink">{describeStandingBoardError(save.error)}</p> : null}
    </div>
  );
}
