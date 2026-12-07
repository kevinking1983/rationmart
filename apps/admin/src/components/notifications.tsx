"use client";

import {
  clockText,
  createNotifierAdminApi,
  DAY_NAMES,
  describeNotifierError,
  OPENS_LABEL,
  topicWhen,
  type NotifierAudience,
  type NotifierDestinationKind,
  type NotifierMessage,
  type NotifierOpens,
  type NotifierPhrase,
  type NotifierSettings,
  type NotifierSuggestion,
  type NotifierTopic,
  type NotifierView,
} from "@ration/api";
import { indiaDay } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

// messages build (0186): Messages in Account (didn't reach the phone).
import { MessagesNotReachedTab } from "@/components/account-messages";
import { useAiFeature } from "@/components/ai";
import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, StatGrid, Tabs, Tag, Toolbar } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { admin, ai, dishesAdmin, qk } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { AiBadge, Button, Card, Checkbox, Field, Select, Spinner, Stat, Table, fmtDate, rupees } from "./ui";

// notify build (0143): Admin > Notifications. Built once here (Console 1), so Console 2 has it too.
// The reminders' boundary (topics), the phrase library (only these sentences are sent), the rules,
// admin messages, and what the fixed-rule estimate serves and has learnt (labelled AI; totals only).

const api = createNotifierAdminApi(supabase);
const viewKey = ["notifier"] as const;

export type Tab = "overview" | "knows" | "serving" | "learnt" | "outside" | "add" | "phrases" | "rules" | "messages" | "not_reached";
const TABS: { value: Tab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "knows", label: "What it knows" },
  { value: "serving", label: "Serving now" },
  { value: "learnt", label: "What it has learnt" },
  { value: "outside", label: "Outside its boundary" },
  { value: "add", label: "Add a topic" },
  { value: "phrases", label: "Phrase library" },
  { value: "rules", label: "Rules" },
  { value: "messages", label: "Admin messages" },
  // messages build (0186, point 150): every message kept in Account > Messages, and what didn't reach the phone.
  { value: "not_reached", label: "Messages in Account" },
];
export const NOTIFICATION_TABS: readonly Tab[] = TABS.map((t) => t.value);

const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 1000) / 10} %` : "–");
const SOURCE_LABEL: Record<NotifierPhrase["source"], string> = { owner: "Owner (approved 2 Dec)", seed: "Written with the build", admin: "", ai: "accepted AI suggestion" };

export function NotificationsPage({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: viewKey, queryFn: api.view, enabled: adminUser });
  if (!adminUser) return <NotForRole crumbs={["Admin"]} title="Notifications" />;
  const v = q.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Admin"]} title="Notifications"
        sub={<>What the reminders may say, when, and to whom: a fixed-rule estimate from each customer&rsquo;s own repeat buys (labelled AI where it shows learnt
          figures). It sends only approved sentences, only inside its topics, only while the customer&rsquo;s store is open. A message we start is indirect and
          neutral (design guide section 8); a message the customer waits for is clear.</>}
        tags={v ? (v.settings.is_on ? <Tag tone="mint">Sending</Tag> : <Tag tone="cream" title="Switch it on in Rules">Paused</Tag>) : null} />
      <Tabs label="Notifications" value={tab} onChange={setTab} tabs={TABS} />
      {!v ? (q.error ? <p className="text-sm text-danger-ink">{describeNotifierError(q.error)}</p> : <Spinner />) : (
        <>
          {!v.settings.is_on && tab !== "rules" && tab !== "not_reached" ? (
            <Card tone="cream">
              <p className="text-sm">The reminders are not being sent yet. The estimate keeps learning meanwhile. Switch them on in{" "}
                <button type="button" className="cursor-pointer font-bold text-primary-ink underline" onClick={() => setTab("rules")}>Rules</button>.</p>
            </Card>
          ) : null}
          {tab === "overview" ? <Overview v={v} /> : null}
          {tab === "knows" ? <Knows v={v} onAdd={() => setTab("add")} /> : null}
          {tab === "serving" ? <Serving /> : null}
          {tab === "learnt" ? <Learnt /> : null}
          {tab === "outside" ? <Outside /> : null}
          {tab === "add" ? <AddTopic v={v} /> : null}
          {tab === "phrases" ? <Phrases v={v} /> : null}
          {tab === "rules" ? <Rules key={v.settings.updated_at} v={v} /> : null}
          {tab === "messages" ? <Messages v={v} /> : null}
          {tab === "not_reached" ? <MessagesNotReachedTab /> : null}
        </>
      )}
    </div>
  );
}

function useStores() {
  return useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: viewKey });
}

// ---------------------------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------------------------
function Overview({ v }: { v: NotifierView }) {
  const [today] = useState(() => indiaDay());
  const [from, setFrom] = useState(() => indiaDay(new Date(Date.now() - 6 * 86_400_000)));
  const [to, setTo] = useState(today);
  const [store, setStore] = useState("");
  const [topic, setTopic] = useState("");
  const stores = useStores();
  const q = useQuery({ queryKey: [...viewKey, "overview", from, to, store, topic], queryFn: () => api.overview(from, to, store || null, topic || null) });
  const o = q.data;
  const maxDay = Math.max(1, ...(o?.days ?? []).map((d) => d.sent));
  return (
    <div className="space-y-4">
      <Toolbar card>
        <div className="w-40"><Field label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="w-40"><Field label="To" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="w-56">
          <Select label="Store" value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="">All stores</option>
            {(stores.data ?? []).filter((s) => s.kind !== "retailer").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>
        <div className="w-56">
          <Select label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option value="">All topics</option>
            {v.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </div>
      </Toolbar>
      {!o ? (q.error ? <p className="text-sm text-danger-ink">{describeNotifierError(q.error)}</p> : <Spinner />) : (
        <>
          <StatGrid cols={6}>
            <Stat label="Messages sent" value={o.totals.sent.toLocaleString("en-IN")} sub="in these dates" />
            <Stat label="Opened" value={o.totals.opened.toLocaleString("en-IN")} sub={pct(o.totals.opened, o.totals.sent)} />
            <Stat label="Bought after" value={o.totals.bought.toLocaleString("en-IN")} sub={`${pct(o.totals.bought, o.totals.sent)} of sent, within 24 h of opening`} tone={o.totals.bought ? "mint" : "card"} />
            <Stat label="Customers in a window" value={o.totals.in_window.toLocaleString("en-IN")} sub="right now" />
            <Stat label="Phones that can get them" value={o.totals.phones.toLocaleString("en-IN")} sub="app installed, notifications allowed" />
            <Stat label="Admin messages" value={o.totals.admin_messages} sub="sent in these dates" />
          </StatGrid>
          <Card title="By topic">
            <Table head={["Topic", "Kind", "Sent", "Opened", "Opened %", "Bought after", "Sales after"]}>
              {o.by_topic.map((t) => (
                <tr key={t.topic_id} className="border-b border-line-soft last:border-0">
                  <td className="px-2 py-2 font-semibold">{t.name}{t.occasion === "month" ? <span className="block text-xs font-normal text-muted">first days of the month, everyone</span> : null}</td>
                  <td className="px-2 py-2"><Tag tone="mint">We start</Tag></td>
                  <td className="px-2 py-2">{t.sent}</td>
                  <td className="px-2 py-2">{t.opened}</td>
                  <td className="px-2 py-2">{pct(t.opened, t.sent)}</td>
                  <td className="px-2 py-2">{t.bought}</td>
                  <td className="px-2 py-2">{t.sales ? `₹${rupees(t.sales)}` : "–"}</td>
                </tr>
              ))}
              <tr className="border-b border-line-soft">
                <td className="px-2 py-2 font-semibold">Admin messages</td>
                <td className="px-2 py-2"><Tag tone="mint">We start</Tag></td>
                <td className="px-2 py-2">{o.admin.sent}</td>
                <td className="px-2 py-2">{o.admin.opened}</td>
                <td className="px-2 py-2">{pct(o.admin.opened, o.admin.sent)}</td>
                <td className="px-2 py-2">{o.admin.bought}</td>
                <td className="px-2 py-2">{o.admin.sales ? `₹${rupees(o.admin.sales)}` : "–"}</td>
              </tr>
              <tr>
                <td className="px-2 py-2 font-semibold">Back in stock <span className="block text-xs font-normal text-muted">(Notify me)</span></td>
                <td className="px-2 py-2"><Tag tone="grey">They wait for</Tag></td>
                <td className="px-2 py-2">{o.back_in_stock}</td>
                <td className="px-2 py-2 text-muted" colSpan={4}>Not counted for opens (sent before this page)</td>
              </tr>
            </Table>
            <p className="mt-2 text-xs text-muted">Order updates (placed, on the way, delivered) are messages the customer waits for and are not counted here.</p>
          </Card>
          <Card title="By store">
            {o.by_store.length ? (
              <Table head={["Store", "Customers in a window", "Sent", "Opened", "Bought after", "Held for store hours"]}>
                {o.by_store.map((s) => (
                  <tr key={s.store_id} className="border-b border-line-soft last:border-0">
                    <td className="px-2 py-2 font-semibold">{s.name}<span className="block text-xs font-normal text-muted">{s.kind === "godown" ? "2-day; " : ""}{s.opens_at === s.closes_at ? "open all day" : `open ${clockText(s.opens_at)} to ${clockText(s.closes_at)}`}</span></td>
                    <td className="px-2 py-2">{s.in_window}</td>
                    <td className="px-2 py-2">{s.sent}</td>
                    <td className="px-2 py-2">{s.opened}</td>
                    <td className="px-2 py-2">{s.bought}</td>
                    <td className="px-2 py-2">{s.held}</td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="Nothing sent in these dates" hint="Messages show here per store once they go out." />}
            <p className="mt-2 text-xs text-muted">A message waits while the customer&rsquo;s store is closed and goes when it opens (or is dropped if its occasion has passed).</p>
          </Card>
          {o.days.length ? (
            <Card title="Sent each day">
              <ul className="space-y-1 text-sm">
                {o.days.map((d) => (
                  <li key={d.day} className="flex items-center gap-3">
                    <span className="w-24 text-muted">{new Date(`${d.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>
                    <span className="h-3 rounded-full bg-primary" style={{ width: `${Math.max(2, (d.sent / maxDay) * 60)}%` }} aria-hidden />
                    <span>{d.sent} sent · {d.opened} opened</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <details className="text-sm">
            <summary className="cursor-pointer font-bold text-primary-ink">How these figures are worked out ▾</summary>
            <p className="mt-2 text-muted">Sent: delivered to the phone by the push service. Opened: tapped. Bought after: an order with one of the message&rsquo;s items
              (any order for a message without items) within 24 hours of opening it. A plain count, not a claim that the message caused the order. Dates are India days.</p>
          </details>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// What it knows: the topics (its boundary)
// ---------------------------------------------------------------------------------------------
function Knows({ v, onAdd }: { v: NotifierView; onAdd: () => void }) {
  const refresh = useRefresh();
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const status = useMutation({ mutationFn: ({ id, on }: { id: string; on: boolean }) => api.setTopicOn(id, on), onSuccess: refresh, onError: (e) => setErr(describeNotifierError(e)) });
  const groupLabel = (k: string) => v.item_groups.find((g) => g.key === k)?.label ?? k;
  return (
    <div className="space-y-4">
      <Card title="Topics: its boundary" actions={<Button size="sm" variant="secondary" onClick={onAdd}>Add a topic</Button>}>
        <p className="mb-3 text-sm text-muted">It sends only these topics, only with their approved phrases, only to a customer whose window is open (the month: everyone) and
          only while their store is open. A new topic comes only from an admin (Add a topic).</p>
        {err ? <p className="mb-2 text-sm text-danger-ink" role="alert">{err}</p> : null}
        <Table head={["Topic", "When it applies", "What it may mention", "Approved phrases", "Where a tap opens", "Status", "Sent · opened · bought (7 days)", ""]}>
          {v.topics.map((t) => (
            <tr key={t.id} className="border-b border-line-soft align-top last:border-0">
              <td className="px-2 py-2 font-semibold">
                {t.name}
                {/* b2bhome build (0154): Business topics reach businesses only, in business words. */}
                {t.audience === "business" ? <span className="ml-1.5"><Tag tone="cream">Business</Tag></span> : null}
              </td>
              <td className="px-2 py-2 text-xs">{topicWhen(t, v.settings)}</td>
              <td className="px-2 py-2 text-xs">{t.occasion === "month" ? "Monthly essentials" : t.occasion === "festival" ? "The festival and its list" : t.mentions.length ? t.mentions.map(groupLabel).join(", ") : "Any item group; the store"}</td>
              <td className="px-2 py-2 text-xs"><b>{t.phrases}</b>{t.example ? <span className="block text-muted">“{t.example}”</span> : null}</td>
              <td className="px-2 py-2 text-xs">{OPENS_LABEL[t.opens]}</td>
              <td className="px-2 py-2">{t.status === "on" ? <Tag tone="mint">On</Tag> : <Tag tone="cream">Paused</Tag>}</td>
              <td className="px-2 py-2 text-xs">{t.week.sent} · {t.week.opened} · {t.week.bought}</td>
              <td className="px-2 py-2">
                <div className="flex flex-wrap justify-end gap-2">
                  <Button size="sm" variant={t.status === "on" ? "ghost" : "secondary"} loading={status.isPending && status.variables?.id === t.id}
                    onClick={() => { setErr(null); status.mutate({ id: t.id, on: t.status !== "on" }); }}>
                    {t.status === "on" ? "Pause" : "Switch on"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(editing === t.id ? null : t.id)}>Edit</Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
        {editing ? <TopicEditor key={editing} v={v} topic={v.topics.find((t) => t.id === editing)!} onDone={() => setEditing(null)} /> : null}
      </Card>
      <Card title="Messages customers wait for (not reminders)">
        <Table head={["Message", "When", "Wording"]}>
          <tr className="border-b border-line-soft"><td className="px-2 py-2 font-semibold">Back in stock (Notify me)</td><td className="px-2 py-2 text-xs">Once, when the item is back at their store</td><td className="px-2 py-2 text-xs">“Toor Dal 1 kg is back. Open RationMart to add it to your cart.”</td></tr>
          <tr><td className="px-2 py-2 font-semibold">Order updates</td><td className="px-2 py-2 text-xs">Placed, on the way, delivered, refunds</td><td className="px-2 py-2 text-xs">“Your order is on the way.”</td></tr>
        </Table>
        <p className="mt-2 text-xs text-muted">Clear and direct (section 8, the second kind). Unchanged by this page; listed so the whole picture is in one place.</p>
      </Card>
    </div>
  );
}

function GroupChecks({ v, value, onChange }: { v: NotifierView; value: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {v.item_groups.map((g) => (
        <Checkbox key={g.key} label={g.label} checked={value.includes(g.key)} onChange={(e) => onChange(e.target.checked ? [...value, g.key] : value.filter((x) => x !== g.key))} />
      ))}
    </div>
  );
}

const mdOf = (date: string) => (date ? date.slice(5) : "");
const dateOf = (md: string | null) => (md ? `2026-${md}` : "");

function TopicEditor({ v, topic, onDone }: { v: NotifierView; topic: NotifierTopic; onDone: () => void }) {
  const refresh = useRefresh();
  const [name, setName] = useState(topic.name);
  const [mentions, setMentions] = useState(topic.mentions);
  const [from, setFrom] = useState(dateOf(topic.date_from));
  const [to, setTo] = useState(dateOf(topic.date_to));
  const [timeFrom, setTimeFrom] = useState(topic.time_from?.slice(0, 5) ?? "");
  const [timeTo, setTimeTo] = useState(topic.time_to?.slice(0, 5) ?? "");
  const [extras, setExtras] = useState(topic.extra_words.join(", "));
  // b2bhome build (0154): who an admin's topic reaches (a built-in topic keeps its own).
  const [audience, setAudience] = useState<"household" | "business">(topic.audience ?? "household");
  const save = useMutation({
    mutationFn: async () => {
      await api.saveTopic(topic.id, {
        name, mentions, date_from: mdOf(from) || null, date_to: mdOf(to) || null, time_from: timeFrom || null, time_to: timeTo || null,
        extra_words: extras.split(",").map((w) => w.trim()).filter(Boolean), opens: topic.opens,
      });
      if (!topic.is_system && audience !== (topic.audience ?? "household")) await api.setTopicAudience(topic.id, audience);
    },
    onSuccess: () => { refresh(); onDone(); },
  });
  return (
    <div className="mt-4 space-y-3 rounded-box border border-primary-ink p-3">
      <p className="text-sm font-bold">Edit: {topic.name}</p>
      <div className="w-72"><Field label="Topic name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
      {topic.is_system ? (
        <p className="text-xs text-muted">Reaches {topic.audience === "business" ? "businesses (Business), in business words" : "households (10 minutes and 2-day)"}; a built-in topic keeps who it reaches.</p>
      ) : (
        <div className="w-72">
          <Select label="Who it reaches" value={audience} onChange={(e) => setAudience(e.target.value as "household" | "business")}>
            <option value="household">Households (10 minutes and 2-day)</option>
            <option value="business">Businesses (Business)</option>
          </Select>
        </div>
      )}
      {topic.occasion === "dates" ? (
        <div className="flex flex-wrap gap-3">
          <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      ) : null}
      {topic.occasion === "dates" || topic.occasion === "cooking" ? (
        <div className="flex flex-wrap gap-3">
          <div className="w-32"><Field label="Time of day: from" type="time" value={timeFrom} onChange={(e) => setTimeFrom(e.target.value)} /></div>
          <div className="w-32"><Field label="to" type="time" value={timeTo} onChange={(e) => setTimeTo(e.target.value)} /></div>
        </div>
      ) : null}
      {topic.occasion !== "month" ? (
        <div className="space-y-1">
          <p className="text-sm font-semibold">What it may mention (none ticked: any)</p>
          <GroupChecks v={v} value={mentions} onChange={setMentions} />
        </div>
      ) : null}
      {topic.occasion === "dates" ? (
        <div className="w-96"><Field label="Seasonal extras on the monthly list (product words, commas between)" value={extras} onChange={(e) => setExtras(e.target.value)} /></div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeNotifierError(save.error)}</span> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Outside its boundary
// ---------------------------------------------------------------------------------------------
const NEVER = [
  "Sends a sentence that is not in the phrase library (the AI never sends its own words)",
  "Talks about a person's habits: “you usually”, “we noticed”, day counts, “top-up”, “running out”",
  "Uses pressure or guilt: “hurry”, “last chance”, “only today”, “we miss you”",
  "Names a food that is not in stock at the customer's store",
  "Sends while the customer's store is closed",
  "Sends to a phone whose notification switch is off (no permission question of its own)",
  "Adds Fewer or Stop buttons to a message (the phone's own switch remains)",
  "Changes a cart, an order, a price or stock: a tap only opens a page; the customer decides",
  "Shows one customer's predictions in the Console (totals only)",
  "Uses phone numbers or addresses in what it writes",
  "Sends SMS or WhatsApp (app notifications only, for now)",
  "Starts a new topic, or widens one, without an admin",
  "Mentions a price or an offer (only an admin message may)",
];

function Outside() {
  return (
    <Card title="Outside its boundary: it never does these">
      <ul className="space-y-1.5 text-sm">
        {NEVER.map((n) => <li key={n} className="flex gap-2"><span className="font-bold text-danger-ink" aria-hidden>✕</span>{n}</li>)}
      </ul>
      <p className="mt-3 text-xs text-muted">A request outside this list goes to Add a topic, where an admin decides.</p>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Serving now, and what it has learnt (totals only)
// ---------------------------------------------------------------------------------------------
const SERVE_STATUS: Record<string, { label: string; tone: "mint" | "cream" | "grey" }> = {
  scheduled: { label: "Scheduled", tone: "mint" },
  held: { label: "Held: store closed", tone: "cream" },
  waiting_stock: { label: "Waiting for new stock", tone: "grey" },
  paused: { label: "Paused (Rules)", tone: "grey" },
};

function Serving() {
  const [store, setStore] = useState("");
  const stores = useStores();
  const q = useQuery({ queryKey: [...viewKey, "serving", store], queryFn: () => api.serving(store || null), refetchInterval: 60_000 });
  const s = q.data;
  return (
    <div className="space-y-4">
      <Toolbar card>
        <div className="w-56">
          <Select label="Store" value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="">All stores</option>
            {(stores.data ?? []).filter((x) => x.kind !== "retailer").map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
        </div>
      </Toolbar>
      {!s ? (q.error ? <p className="text-sm text-danger-ink">{describeNotifierError(q.error)}</p> : <Spinner />) : (
        <>
          <StatGrid cols={4}>
            <Stat label="Windows open now" value={s.windows_customers} sub={`customers · ${s.windows_items} items`} />
            <Stat label="Queued now" value={s.queued} sub="going to the phones" />
            <Stat label="Sent today" value={s.sent_today} sub={`opened ${s.opened_today}`} tone={s.sent_today ? "mint" : "card"} />
            <Stat label="Held for store hours" value={s.held} sub="customers whose store is closed now" tone={s.held ? "cream" : "card"} />
          </StatGrid>
          <Card title="What goes next (today and tomorrow morning)">
            {s.next.length ? (
              <Table head={["When", "Topic", "Store", "Customers", "Items", "Phrase", "Status"]}>
                {s.next.map((n, i) => (
                  <tr key={i} className="border-b border-line-soft align-top last:border-0">
                    <td className="px-2 py-2 text-xs">{n.at ? fmtDate(n.at) : "When stock comes in"}</td>
                    <td className="px-2 py-2 font-semibold">{n.topic}</td>
                    <td className="px-2 py-2">{n.store}</td>
                    <td className="px-2 py-2">{n.customers}</td>
                    <td className="px-2 py-2 text-xs">{n.groups.length ? n.groups.join(", ") : "–"}</td>
                    <td className="px-2 py-2 text-xs">{n.phrase ? `“${n.phrase}”` : "–"}</td>
                    <td className="px-2 py-2"><Tag tone={SERVE_STATUS[n.status].tone}>{SERVE_STATUS[n.status].label}</Tag></td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="No windows open right now" hint="Rows appear as customers' items come due." />}
            <p className="mt-2 text-xs text-muted">Counts only, never a name. A customer gets at most one message per occasion, never the same topic twice in a row,
              their items grouped in one message. A window closes when they buy those items.</p>
          </Card>
        </>
      )}
    </div>
  );
}

function Learnt() {
  const q = useQuery({ queryKey: [...viewKey, "learnt"], queryFn: api.learnt });
  const l = q.data;
  if (!l) return q.error ? <p className="text-sm text-danger-ink">{describeNotifierError(q.error)}</p> : <Spinner />;
  return (
    <div className="space-y-4">
      <Card title={<span className="inline-flex items-center gap-2"><AiBadge /> What it has learnt (totals only)</span>}>
        <section className="space-y-1 rounded-box border border-dashed border-line bg-cream p-3 text-sm" aria-label="A forecast from repeat buys">
          <p className="flex flex-wrap items-center gap-2 text-xs"><AiBadge /><span className="font-semibold text-ink">A forecast from repeat buys</span>
            <span className="text-gold-ink">Information only: it opens and closes windows; it never changes an order, a price or stock.</span></p>
          <p className="text-xs text-muted">Per customer and item: 3 or more buys (Rules) give a usual gap, adjusted for pack size. The window opens before the estimated
            date and stays open until they buy; then it resets and learns again. After the habit-change gap without a buy, the item stops and is learnt again when bought.
            Service {l.service}.</p>
        </section>
        <div className="mt-4">
          <StatGrid cols={5}>
            <Stat label="Customers with a learnt habit" value={l.customers.toLocaleString("en-IN")} />
            <Stat label="Item habits learnt" value={l.habits.toLocaleString("en-IN")} sub={`${l.learning} still learning`} />
            <Stat label="Bought while the window was open" value={pct(l.in_window_30.yes, l.in_window_30.of)} sub="of buys of learnt items, 30 days" />
            <Stat label="Stopped this month (habit changed)" value={l.stopped_month} sub={`${l.relearned_month} learnt again`} />
            <Stat label="Windows open now" value={l.open} />
          </StatGrid>
        </div>
      </Card>
      <Card title="By item group">
        {l.groups.length ? (
          <Table head={["Item group", "Habits learnt", "Usual gap (median)", "Windows open now", "Bought in the window", "Stopped this month", "Learnt again"]}>
            {l.groups.map((g) => (
              <tr key={g.key} className="border-b border-line-soft last:border-0">
                <td className="px-2 py-2 font-semibold">{g.label}</td>
                <td className="px-2 py-2">{g.habits}</td>
                <td className="px-2 py-2">{g.median_gap != null ? `${g.median_gap} days` : "–"}</td>
                <td className="px-2 py-2">{g.open}</td>
                <td className="px-2 py-2">{pct(g.in_window_yes, g.in_window_of)}</td>
                <td className="px-2 py-2">{g.stopped_month}</td>
                <td className="px-2 py-2">{g.relearned_month}</td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="Nothing learnt yet" hint="Habits appear after customers buy an item three times." />}
        <p className="mt-2 text-xs text-muted">Never one customer&rsquo;s predictions: no search by phone or name here, and no download of windows.</p>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The section 8 check, as the database runs it
// ---------------------------------------------------------------------------------------------
function useCheck(body: string, adminMessage = false) {
  const [debounced, setDebounced] = useState(body);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(body), 400);
    return () => clearTimeout(t);
  }, [body]);
  return useQuery({
    queryKey: [...viewKey, "check", debounced, adminMessage],
    queryFn: () => api.check(debounced, adminMessage),
    enabled: debounced.trim().length > 1,
    staleTime: Infinity,
  });
}

function CheckLine({ body, adminMessage = false }: { body: string; adminMessage?: boolean }) {
  const c = useCheck(body, adminMessage);
  if (body.trim().length < 2) return null;
  if (!c.data) return <p className="text-xs text-muted">Checking against section 8…</p>;
  return c.data.ok ? (
    <p className="text-xs text-mint-ink">✓ Passes the section 8 check{c.data.names.length ? `; it names foods that must be in stock: ${c.data.names.join(", ")}` : ""}.</p>
  ) : (
    <ul className="text-xs text-danger-ink">{c.data.problems.map((p) => <li key={p}>✕ {p}</li>)}</ul>
  );
}

// ---------------------------------------------------------------------------------------------
// Add a topic, and AI suggestions to widen it
// ---------------------------------------------------------------------------------------------
function AddTopic({ v }: { v: NotifierView }) {
  const refresh = useRefresh();
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [timeFrom, setTimeFrom] = useState("");
  const [timeTo, setTimeTo] = useState("");
  const [opens, setOpens] = useState<NotifierOpens>("search");
  const [mentions, setMentions] = useState<string[]>([]);
  const [phrases, setPhrases] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const lines = phrases.split("\n").map((l) => l.trim()).filter(Boolean);
  const save = useMutation({
    mutationFn: () => api.saveTopic(null, { name, date_from: mdOf(from), date_to: mdOf(to), time_from: timeFrom || null, time_to: timeTo || null, mentions, opens }, lines),
    onSuccess: () => {
      setDone(`"${name}" added, paused. Switch it on from What it knows.`);
      setName(""); setFrom(""); setTo(""); setTimeFrom(""); setTimeTo(""); setMentions([]); setPhrases("");
      refresh();
    },
  });
  const reset = () => { setName(""); setFrom(""); setTo(""); setTimeFrom(""); setTimeTo(""); setMentions([]); setPhrases(""); save.reset(); };
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Card title="Add a topic">
        <div className="space-y-3">
          <div className="w-80"><Field label="Topic name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Exam season" /></div>
          <p className="text-sm"><span className="font-semibold">When it applies:</span> dates every year</p>
          <div className="flex flex-wrap gap-3">
            <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="w-36"><Field label="Time of day: from" type="time" value={timeFrom} onChange={(e) => setTimeFrom(e.target.value)} /></div>
            <div className="w-36"><Field label="to (empty: any time the store is open)" type="time" value={timeTo} onChange={(e) => setTimeTo(e.target.value)} /></div>
          </div>
          <div className="w-80">
            <Select label="Where a tap opens" value={opens} onChange={(e) => setOpens(e.target.value as NotifierOpens)}>
              <option value="search">{OPENS_LABEL.search}</option>
              <option value="monthly">{OPENS_LABEL.monthly}</option>
            </Select>
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold">What it may mention</p>
            <GroupChecks v={v} value={mentions} onChange={setMentions} />
          </div>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold">First phrases (one per line; each must pass the section 8 check)</span>
            <textarea value={phrases} onChange={(e) => setPhrases(e.target.value)} rows={3} className="w-full rounded-btn border border-line bg-card px-3 py-2 text-sm"
              placeholder={"Busy mornings? Quick breakfasts are in.\nLate study nights? Tea and coffee are in."} />
          </label>
          {lines.map((l) => <div key={l}><p className="text-xs font-semibold">“{l}”</p><CheckLine body={l} /></div>)}
          <div className="flex flex-wrap items-center gap-2">
            <Button loading={save.isPending} disabled={!name.trim() || !from || !to || !lines.length} onClick={() => { setDone(null); save.mutate(); }}>Save topic (starts paused)</Button>
            <Button variant="ghost" onClick={reset}>Cancel</Button>
          </div>
          {save.error ? <p className="text-sm text-danger-ink" role="alert">{describeNotifierError(save.error)}</p> : null}
          {done ? <p className="text-sm text-mint-ink" role="status">{done}</p> : null}
          <p className="text-xs text-muted">Switched on from the topics table, by an admin. Logged under you.</p>
        </div>
      </Card>
      <Suggestions v={v} />
    </div>
  );
}

function Suggestions({ v }: { v: NotifierView }) {
  const refresh = useRefresh();
  const ask = useDialog();
  const aiOn = useAiFeature("notify_suggest");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const askAi = useMutation({
    mutationFn: () => ai.notifySuggest(),
    onSuccess: (r) => { setMsg({ text: r.output.suggestions.length ? "New suggestions below." : "No new ideas this time.", ok: true }); refresh(); },
    onError: (e) => setMsg({ text: e instanceof Error ? e.message : "The AI could not answer just now.", ok: false }),
  });
  const decide = useMutation({
    mutationFn: ({ s, d, phrase }: { s: NotifierSuggestion; d: "accepted" | "edited" | "rejected"; phrase?: string }) => api.decide(s.id, d, phrase ?? null),
    onSuccess: refresh,
    onError: (e) => setMsg({ text: describeNotifierError(e), ok: false }),
  });
  const pending = v.suggestions.filter((s) => s.status === "pending");
  const decided = v.suggestions.filter((s) => s.status !== "pending");
  const count = (st: string) => decided.filter((s) => s.status === st).length;
  return (
    <Card title={<span className="inline-flex items-center gap-2"><AiBadge /> Suggestions to widen it</span>}
      actions={aiOn ? <Button size="sm" variant="secondary" loading={askAi.isPending} onClick={() => askAi.mutate()}>Ask AI for ideas</Button> : null}>
      <div className="space-y-3">
        <p className="text-xs text-muted">AI suggests topics and phrases. Nothing is added until an admin accepts it. Accepting adds it as approved under your name, as if you had
          typed it; the AI never sends its own words. From the catalogue, the festivals and search totals (no customer&rsquo;s data in the prompt).
          {aiOn ? null : " The AI feature is off: switch it on in AI features to ask for ideas."}</p>
        {msg ? <p className={`text-sm ${msg.ok ? "text-mint-ink" : "text-danger-ink"}`} role="status">{msg.text}</p> : null}
        {pending.length ? pending.map((s) => (
          <section key={s.id} className="space-y-1.5 rounded-box border border-dashed border-line bg-cream p-3 text-sm" aria-label="AI suggestion">
            <p className="flex flex-wrap items-center gap-2 text-xs">
              <AiBadge />
              <span className="font-semibold">{s.kind === "topic" ? `New topic · ${s.topic?.name} (${s.topic?.date_from} to ${s.topic?.date_to})` : `New phrase · ${s.topic_name ?? ""}`}</span>
            </p>
            <p className="font-semibold">“{s.phrase}”</p>
            {s.why ? <p className="text-xs text-muted">Why: {s.why}</p> : null}
            {s.problems.length ? (
              <p className="text-xs text-danger-ink">✕ Fails the check: {s.problems.join(" ")} It cannot be accepted as it is; Edit or Reject.</p>
            ) : <p className="text-xs text-mint-ink">✓ Passes the section 8 check</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" disabled={s.problems.length > 0} loading={decide.isPending && decide.variables?.s.id === s.id && decide.variables.d === "accepted"}
                onClick={() => decide.mutate({ s, d: "accepted" })}>Accept</Button>
              <Button size="sm" variant="secondary" onClick={async () => {
                const text = await ask.prompt({ title: "Edit the sentence", label: "Sentence", initial: s.phrase, maxLength: 110, confirmLabel: "Add it edited" });
                if (text) decide.mutate({ s, d: "edited", phrase: text });
              }}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => decide.mutate({ s, d: "rejected" })}>Reject</Button>
            </div>
          </section>
        )) : <EmptyState compact title="No suggestions waiting" hint={aiOn ? "Ask AI for ideas when a topic needs more phrases." : undefined} />}
        {decided.length ? (
          <p className="text-xs text-muted">Decided in the last 30 days: {count("accepted")} accepted, {count("edited")} edited, {count("rejected")} rejected{count("expired") ? `, ${count("expired")} expired (nobody decided in time)` : ""}.{" "}
            <Link href="/ai" className="font-bold text-primary-ink hover:underline">See the log</Link></p>
        ) : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// The phrase library
// ---------------------------------------------------------------------------------------------
function Phrases({ v }: { v: NotifierView }) {
  const refresh = useRefresh();
  const ask = useDialog();
  const [find, setFind] = useState("");
  const [topic, setTopic] = useState("");
  const [status, setStatus] = useState<"approved" | "retired" | "">("approved");
  const [body, setBody] = useState("");
  const [addTopic, setAddTopic] = useState(v.topics[0]?.id ?? "");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const check = useCheck(body);
  const topicName = (id: string) => v.topics.find((t) => t.id === id)?.name ?? "";
  const failed = (e: unknown) => setMsg({ text: describeNotifierError(e), ok: false });
  const add = useMutation({ mutationFn: () => api.addPhrase(addTopic, body), onSuccess: () => { setBody(""); setMsg({ text: "Added to the library, under your name.", ok: true }); refresh(); }, onError: failed });
  const edit = useMutation({ mutationFn: ({ id, text }: { id: string; text: string }) => api.editPhrase(id, text), onSuccess: () => { setMsg({ text: "Saved.", ok: true }); refresh(); }, onError: failed });
  const retire = useMutation({ mutationFn: (id: string) => api.retirePhrase(id), onSuccess: () => { setMsg({ text: "Retired: it is never sent again.", ok: true }); refresh(); }, onError: failed });
  const needle = find.trim().toLowerCase();
  const rows = v.phrases.filter((p) => (!topic || p.topic_id === topic) && (!status || p.status === status) && (!needle || p.body.toLowerCase().includes(needle)));
  const approved = v.phrases.filter((p) => p.status === "approved").length;
  return (
    <div className="space-y-4">
      <Card title={`Approved phrases · ${approved}`}>
        <div className="space-y-3">
          <Toolbar>
            <div className="w-64"><Field label="Find a phrase" value={find} onChange={(e) => setFind(e.target.value)} placeholder="rice" /></div>
            <div className="w-56">
              <Select label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="">All topics</option>
                {v.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </div>
            <div className="w-40">
              <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="approved">Approved</option>
                <option value="retired">Retired</option>
                <option value="">Both</option>
              </Select>
            </div>
          </Toolbar>
          <p className="text-xs text-muted">Only these sentences are ever sent. Words in curly brackets are filled in: {"{items}"} with the customer&rsquo;s item groups in stock
            (&ldquo;rice and dals&rdquo;), {"{festival}"} and {"{dish}"} with a name. Foods a sentence names are used only when they are in stock at the store.</p>
          {msg ? <p className={`text-sm ${msg.ok ? "text-mint-ink" : "text-danger-ink"}`} role="status">{msg.text}</p> : null}
          {rows.length ? (
            <Table head={["Phrase", "Topic", "Kind", "Section 8", "Added by", "Sent (7 days)", "Opened", ""]}>
              {rows.map((p) => (
                <tr key={p.id} className={`border-b border-line-soft align-top last:border-0 ${p.status === "retired" ? "text-muted" : ""}`}>
                  <td className="px-2 py-2">“{p.body}”{p.names.length ? <span className="block text-xs text-muted">names: {p.names.join(", ")}</span> : null}</td>
                  <td className="px-2 py-2 text-xs">{topicName(p.topic_id)}</td>
                  <td className="px-2 py-2 text-xs">We start</td>
                  <td className="px-2 py-2 text-mint-ink">✓</td>
                  <td className="px-2 py-2 text-xs">{p.source === "owner" || p.source === "seed" ? SOURCE_LABEL[p.source] : `${p.added_by_name ?? "An admin"}${p.source === "ai" ? ` (${SOURCE_LABEL.ai})` : ""}`}
                    {p.status === "retired" ? <span className="block">Retired by {p.retired_by_name ?? "an admin"}</span> : null}</td>
                  <td className="px-2 py-2">{p.week_sent}</td>
                  <td className="px-2 py-2">{pct(p.week_opened, p.week_sent)}</td>
                  <td className="px-2 py-2">
                    {p.status === "approved" ? (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={async () => {
                          const text = await ask.prompt({ title: "Edit the phrase", body: p.ever_sent ? "It has been sent: the old wording is retired (its figures kept) and the new one added." : undefined,
                            label: "Phrase", initial: p.body, maxLength: 110, confirmLabel: "Save" });
                          if (text && text !== p.body) edit.mutate({ id: p.id, text });
                        }}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={async () => {
                          if (await ask.confirm({ title: `Retire “${p.body}”?`, body: "It stays in the list (greyed) with who retired it, and is never sent again.", confirmLabel: "Retire", danger: true })) retire.mutate(p.id);
                        }}>Retire</Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <EmptyState compact title="No phrase matches" hint="Try another word or topic." />}
          <p className="text-xs text-muted">Retired phrases stay in the list (greyed) with who retired them; they are never sent again.</p>
        </div>
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title="Add a phrase">
          <div className="space-y-3">
            <Field label="Phrase" value={body} maxLength={110} onChange={(e) => setBody(e.target.value)} placeholder="Fresh paneer is in today." />
            <div className="flex flex-wrap gap-3">
              <div className="w-56">
                <Select label="Topic" value={addTopic} onChange={(e) => setAddTopic(e.target.value)}>
                  {v.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select>
              </div>
              <div className="w-56">
                <Select label="Kind" value="start" disabled onChange={() => undefined}>
                  <option value="start">We start (indirect)</option>
                </Select>
              </div>
            </div>
            <p className="text-sm font-semibold">Check against section 8</p>
            {body.trim().length > 1 ? <CheckLine body={body} /> : <p className="text-xs text-muted">Type a sentence to check it.</p>}
            <Button disabled={!check.data?.ok || check.isFetching || !addTopic} loading={add.isPending} onClick={() => { setMsg(null); add.mutate(); }}>Add to the library</Button>
            <p className="text-xs text-muted">Off until the check passes. Added as approved by you, logged.</p>
          </div>
        </Card>
        <Card title="The section 8 check" id="section8">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>A message we start talks about the store, the day, the season or the food, not the person.</li>
            <li>None of: “you usually”, “we noticed”, “based on your orders”, day counts, “top-up”, “running out”, “hurry”, “last chance”, “only today”,
              “don&rsquo;t miss”, “we miss you”, “you haven&rsquo;t ordered”.</li>
            <li>One short, warm sentence; no exclamation marks; no capitals for emphasis.</li>
            <li>No prices or offers (only an admin message may mention one).</li>
          </ul>
          <p className="mt-2 text-xs text-muted">From the design guide, section 8 (docs/design-system.md), approved by the owner on 2 Dec 2026.</p>
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------------------------
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const hhmm = (t: string) => t.slice(0, 5);

function Rules({ v }: { v: NotifierView }) {
  const refresh = useRefresh();
  const ask = useDialog();
  const s = v.settings;
  const start = useMemo(() => ({
    is_on: s.is_on, min_buys: String(s.min_buys), window_days: String(s.window_days), habit_factor: String(s.habit_factor), pack_adjust: s.pack_adjust,
    per_occasion: String(s.per_occasion), min_gap_hours: String(s.min_gap_hours), no_same_hook: s.no_same_hook, group_items: s.group_items,
    store_hours_only: s.store_hours_only, morning_from: hhmm(s.morning_from), morning_to: hhmm(s.morning_to), weekend_from_dow: String(s.weekend_from_dow),
    weekend_from: hhmm(s.weekend_from), weekend_to_dow: String(s.weekend_to_dow), weekend_to: hhmm(s.weekend_to), month_days: String(s.month_days),
    festival_days: String(s.festival_days), monthly_recent_days: String(s.monthly_recent_days), skip_offers_off: s.skip_offers_off,
  }), [s]);
  const [f, setF] = useState(start);
  const set = <K extends keyof typeof f>(k: K, val: (typeof f)[K]) => setF({ ...f, [k]: val });
  const save = useMutation({
    mutationFn: () => api.saveRules({
      is_on: f.is_on, min_buys: num(f.min_buys), window_days: num(f.window_days), habit_factor: num(f.habit_factor), pack_adjust: f.pack_adjust,
      per_occasion: num(f.per_occasion), min_gap_hours: num(f.min_gap_hours), no_same_hook: f.no_same_hook, group_items: f.group_items,
      store_hours_only: f.store_hours_only, morning_from: f.morning_from, morning_to: f.morning_to, weekend_from_dow: num(f.weekend_from_dow),
      weekend_from: f.weekend_from, weekend_to_dow: num(f.weekend_to_dow), weekend_to: f.weekend_to, month_days: num(f.month_days),
      festival_days: num(f.festival_days), monthly_recent_days: num(f.monthly_recent_days), skip_offers_off: f.skip_offers_off,
    } as Partial<NotifierSettings>),
    onSuccess: refresh,
  });
  const changed = JSON.stringify(f) !== JSON.stringify(start);
  const dayOptions = DAY_NAMES.map((d, i) => <option key={d} value={String(i)}>{d}</option>);
  return (
    <div className="space-y-4">
      <Card title="Sending" tone={f.is_on ? "mint" : "cream"}>
        <Checkbox label="Send the reminders (the estimate keeps learning when this is off)" checked={f.is_on} onChange={(e) => set("is_on", e.target.checked)} />
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <Card title="The window" sub="Per customer and item, from their own repeat buys. Fixed rules (not AI) the team sets here.">
          <div className="space-y-3">
            <Field label="A habit needs at least (buys)" type="number" min={2} max={10} value={f.min_buys} onChange={(e) => set("min_buys", e.target.value)} />
            <Field label="Window opens before the estimated date (days)" type="number" min={0} max={14} value={f.window_days} onChange={(e) => set("window_days", e.target.value)} />
            <Field label="Habit changed after (× the usual gap without a buy)" type="number" min={1.5} max={5} step={0.5} value={f.habit_factor} onChange={(e) => set("habit_factor", e.target.value)} />
            <Checkbox label="Adjust the gap for pack size (a 5 kg bag lasts longer than 1 kg)" checked={f.pack_adjust} onChange={(e) => set("pack_adjust", e.target.checked)} />
            <Field label="Monthly list: leave out what was bought in the last (days)" type="number" min={3} max={30} value={f.monthly_recent_days} onChange={(e) => set("monthly_recent_days", e.target.value)} />
          </div>
        </Card>
        <Card title="Pacing (no fixed daily limit)" sub="Messages go when a natural reason comes, mixed across topics. These keep it from becoming too much.">
          <div className="space-y-3">
            <Field label="Messages per occasion, at most" type="number" min={1} max={3} value={f.per_occasion} onChange={(e) => set("per_occasion", e.target.value)} />
            <Field label="Least time between two messages to one customer (hours)" type="number" min={1} max={72} value={f.min_gap_hours} onChange={(e) => set("min_gap_hours", e.target.value)} />
            <Checkbox label="Never the same hook twice in a row" checked={f.no_same_hook} onChange={(e) => set("no_same_hook", e.target.checked)} />
            <Checkbox label="Group a customer's items in one message" checked={f.group_items} onChange={(e) => set("group_items", e.target.checked)} />
          </div>
        </Card>
        <Card title="When it may send" sub="Only while the customer's store is open (hours from Stores). A message that cannot go before its occasion ends is dropped.">
          <div className="space-y-3">
            <Checkbox label="Only while the customer's store is open" checked={f.store_hours_only} onChange={(e) => set("store_hours_only", e.target.checked)} />
            <div className="flex gap-2">
              <Field label="Morning occasion: from" type="time" value={f.morning_from} onChange={(e) => set("morning_from", e.target.value)} />
              <Field label="to" type="time" value={f.morning_to} onChange={(e) => set("morning_to", e.target.value)} />
            </div>
            <div className="flex gap-2">
              <Select label="Weekend occasion: from" value={f.weekend_from_dow} onChange={(e) => set("weekend_from_dow", e.target.value)}>{dayOptions}</Select>
              <Field label="at" type="time" value={f.weekend_from} onChange={(e) => set("weekend_from", e.target.value)} />
            </div>
            <div className="flex gap-2">
              <Select label="to" value={f.weekend_to_dow} onChange={(e) => set("weekend_to_dow", e.target.value)}>{dayOptions}</Select>
              <Field label="at" type="time" value={f.weekend_to} onChange={(e) => set("weekend_to", e.target.value)} />
            </div>
            <Field label="Month: the first days of the month (days)" type="number" min={1} max={7} value={f.month_days} onChange={(e) => set("month_days", e.target.value)} />
            <Field label="Festival: days before" type="number" min={1} max={30} value={f.festival_days} onChange={(e) => set("festival_days", e.target.value)} />
            <p className="text-xs text-muted">Seasons are dated topics (What it knows), such as Season: Winter kitchen ({v.topics.find((t) => t.key === "winter")?.status === "on" ? "on" : "paused"}).</p>
            <Checkbox label="Leave out customers who set Offers to Off in Account > Notifications" checked={f.skip_offers_off} onChange={(e) => set("skip_offers_off", e.target.checked)} />
          </div>
        </Card>
      </div>
      <Card title="Where a tap opens">
        <Table head={["Message", "Opens"]}>
          <tr className="border-b border-line-soft"><td className="px-2 py-2 font-semibold">An item group or a product</td><td className="px-2 py-2 text-sm">Search with that word; their regular first under “Ready for you” (app and website)</td></tr>
          <tr className="border-b border-line-soft"><td className="px-2 py-2 font-semibold">Month</td><td className="px-2 py-2 text-sm">The smart monthly list (they edit and approve before anything reaches the cart)</td></tr>
          <tr className="border-b border-line-soft"><td className="px-2 py-2 font-semibold">Festival</td><td className="px-2 py-2 text-sm">Its page</td></tr>
          <tr className="border-b border-line-soft"><td className="px-2 py-2 font-semibold">Cooking idea</td><td className="px-2 py-2 text-sm">The dish page</td></tr>
          <tr><td className="px-2 py-2 font-semibold">Admin message</td><td className="px-2 py-2 text-sm">What the admin chose</td></tr>
        </Table>
        <p className="mt-2 text-xs text-muted">Fixed; shown here so the whole behaviour is on one page.</p>
      </Card>
      <Card title="What the customer sees">
        <p className="text-sm">No permission question of our own and no Fewer or Stop buttons on the messages (owner&rsquo;s decision, 2 Dec 2026). The phone&rsquo;s own
          notification switch for RationMart remains; on Android these come on their own channel (&ldquo;Store news and ideas&rdquo;), so they can be switched off apart from
          order updates. For the lawyer&rsquo;s list: messages that encourage buying, sent without a separate consent question, checked under the DPDP Act.</p>
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed} onClick={async () => {
          if (f.is_on !== s.is_on && !(await ask.confirm({ title: f.is_on ? "Start sending the reminders?" : "Stop sending the reminders?",
            body: f.is_on ? "Customers with an open window get messages from the next occasion on, within these rules." : "Nothing more is sent until it is switched on again.",
            confirmLabel: f.is_on ? "Start sending" : "Stop sending" }))) return;
          save.mutate();
        }}>Save rules</Button>
        <Button variant="ghost" disabled={!changed} onClick={() => setF(start)}>Cancel</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeNotifierError(save.error)}</span> : null}
        <span className="text-xs text-muted">Last changed{s.updated_by_name ? ` by ${s.updated_by_name}` : ""}, {fmtDate(s.updated_at)}. Applies from the next window.</span>
      </div>
      <SettingChanges setting="notifier" />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Admin messages
// ---------------------------------------------------------------------------------------------
const AUDIENCES: { value: NotifierAudience; label: string }[] = [
  { value: "all", label: "All customers" },
  { value: "store", label: "A store's area" },
  { value: "section", label: "A section" },
  { value: "category", label: "Buyers of a category" },
];
const DESTINATIONS: { value: NotifierDestinationKind; label: string }[] = [
  { value: "home", label: "Home" },
  { value: "search", label: "A search" },
  { value: "category", label: "A category page" },
  { value: "festival", label: "A festival's page" },
  { value: "dish", label: "A dish page" },
  { value: "monthly", label: "The monthly list" },
];
const DRAFT_KEY = "ration.notifier.draft";

type Draft = { audience: NotifierAudience; store: string; section: string; category: string; body: string; dest: NotifierDestinationKind; destValue: string; later: boolean; date: string; time: string };
const EMPTY_DRAFT: Draft = { audience: "all", store: "", section: "", category: "", body: "", dest: "home", destValue: "", later: false, date: "", time: "" };

function Messages({ v }: { v: NotifierView }) {
  const refresh = useRefresh();
  const ask = useDialog();
  const stores = useStores();
  const categories = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list });
  const festivals = useQuery({ queryKey: ["admin-festivals"], queryFn: dishesAdmin.festivals });
  const dishes = useQuery({ queryKey: ["admin-dishes"], queryFn: dishesAdmin.dishes });
  const [d, setD] = useState<Draft>(() => {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem(DRAFT_KEY) : null;
      return raw ? { ...EMPTY_DRAFT, ...(JSON.parse(raw) as Partial<Draft>) } : EMPTY_DRAFT;
    } catch {
      return EMPTY_DRAFT;
    }
  });
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const set = <K extends keyof Draft>(k: K, val: Draft[K]) => setD({ ...d, [k]: val });
  const check = useCheck(d.body, true);
  const storeId = d.audience === "store" ? d.store || null : null;
  const section = d.audience === "section" ? d.section || null : null;
  const category = d.audience === "category" ? d.category || null : null;
  const reach = useQuery({ queryKey: [...viewKey, "reach", storeId, section, category], queryFn: () => api.reach(storeId, section, category) });
  const cats = (categories.data ?? []).filter((c) => c.is_active);
  const destLabel = (): string => {
    switch (d.dest) {
      case "search": return `Search: ${d.destValue}`;
      case "category": return cats.find((c) => c.slug === d.destValue)?.name ?? "A category";
      case "festival": return festivals.data?.find((f) => f.id === d.destValue)?.name ?? "A festival";
      case "dish": return dishes.data?.dishes.find((x) => x.id === d.destValue)?.name ?? "A dish";
      case "monthly": return "The monthly list";
      default: return "Home";
    }
  };
  const sendAt = d.later && d.date && d.time ? new Date(`${d.date}T${d.time}:00+05:30`).toISOString() : null;
  const destOk = d.dest === "home" || d.dest === "monthly" || d.destValue.trim().length >= (d.dest === "search" ? 2 : 1);
  const audienceOk = d.audience === "all" || !!(storeId || section || category);
  const ready = check.data?.ok && !check.isFetching && destOk && audienceOk && (!d.later || !!sendAt);
  const send = useMutation({
    mutationFn: () => api.sendMessage({
      body: d.body, audience: d.audience, store_id: storeId, section: section as "ten_min" | "two_day" | null, category_id: category,
      opens: { kind: d.dest, label: destLabel(), ...(d.dest === "search" ? { q: d.destValue.trim() } : d.dest === "category" ? { slug: d.destValue } : d.dest === "festival" ? { festival_id: d.destValue } : d.dest === "dish" ? { dish_id: d.destValue } : {}) },
      send_at: sendAt,
    }),
    onSuccess: () => {
      setMsg({ text: sendAt ? "Scheduled, under your name." : "Sending now, under your name (store hours kept).", ok: true });
      setD(EMPTY_DRAFT);
      try { window.localStorage.removeItem(DRAFT_KEY); } catch { /* a private window */ }
      refresh();
    },
    onError: (e) => setMsg({ text: describeNotifierError(e), ok: false }),
  });
  const cancel = useMutation({ mutationFn: (m: NotifierMessage) => api.cancelMessage(m.id), onSuccess: refresh, onError: (e) => setMsg({ text: describeNotifierError(e), ok: false }) });
  const me = useAuth((s) => s.profile?.full_name);
  const audienceText = d.audience === "all" ? "All customers" : d.audience === "store" ? `${stores.data?.find((s) => s.id === d.store)?.name ?? "A store"}'s area`
    : d.audience === "section" ? (d.section === "two_day" ? "2-day customers" : "10-minute customers") : `Buyers of ${cats.find((c) => c.id === d.category)?.name ?? "a category"}`;

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card title="New admin message">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold">Audience</p>
              <Tabs label="Audience" value={d.audience} onChange={(a) => set("audience", a)} tabs={AUDIENCES} />
            </div>
            <div className="flex flex-wrap gap-3">
              {d.audience === "store" ? (
                <div className="w-56"><Select label="Store's area" value={d.store} onChange={(e) => set("store", e.target.value)}>
                  <option value="">Choose a store</option>
                  {(stores.data ?? []).filter((s) => s.kind !== "retailer").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select></div>
              ) : null}
              {d.audience === "section" ? (
                <div className="w-48"><Select label="Section" value={d.section} onChange={(e) => set("section", e.target.value)}>
                  <option value="">Choose a section</option>
                  <option value="ten_min">10 min</option>
                  <option value="two_day">2-day</option>
                </Select></div>
              ) : null}
              {d.audience === "category" ? (
                <div className="w-64"><Select label="Category" value={d.category} onChange={(e) => set("category", e.target.value)}>
                  <option value="">Choose a category</option>
                  {cats.filter((c) => !c.parent_id || cats.some((p) => p.id === c.parent_id && !p.parent_id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select></div>
              ) : null}
            </div>
            <p className="text-xs text-muted">Reaches about <b>{reach.data?.toLocaleString("en-IN") ?? "…"} phones</b> now (app installed and notifications allowed).</p>
            <Field label="Message (one short sentence)" value={d.body} maxLength={160} onChange={(e) => set("body", e.target.value)} placeholder="Fresh paneer from a new local dairy is in at Madhapur." />
            <CheckLine body={d.body} adminMessage />
            <p className="text-xs text-muted">Only admin messages may mention an offer.</p>
            <div className="flex flex-wrap gap-3">
              <div className="w-56"><Select label="A tap opens" value={d.dest} onChange={(e) => setD({ ...d, dest: e.target.value as NotifierDestinationKind, destValue: "" })}>
                {DESTINATIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
              </Select></div>
              {d.dest === "search" ? <div className="w-56"><Field label="Search for" value={d.destValue} onChange={(e) => set("destValue", e.target.value)} placeholder="paneer" /></div> : null}
              {d.dest === "category" ? (
                <div className="w-64"><Select label="Category page" value={d.destValue} onChange={(e) => set("destValue", e.target.value)}>
                  <option value="">Choose</option>
                  {cats.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
                </Select></div>
              ) : null}
              {d.dest === "festival" ? (
                <div className="w-56"><Select label="Festival" value={d.destValue} onChange={(e) => set("destValue", e.target.value)}>
                  <option value="">Choose</option>
                  {(festivals.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select></div>
              ) : null}
              {d.dest === "dish" ? (
                <div className="w-56"><Select label="Dish" value={d.destValue} onChange={(e) => set("destValue", e.target.value)}>
                  <option value="">Choose</option>
                  {(dishes.data?.dishes ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select></div>
              ) : null}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold">When</p>
              <Tabs label="When" value={d.later ? "later" : "now"} onChange={(w) => set("later", w === "later")} tabs={[{ value: "now", label: "Send now" }, { value: "later", label: "Later" }] as const} />
            </div>
            {d.later ? (
              <div className="flex flex-wrap gap-3">
                <div className="w-40"><Field label="Date" type="date" value={d.date} min={indiaDay()} onChange={(e) => set("date", e.target.value)} /></div>
                <div className="w-32"><Field label="Time" type="time" value={d.time} onChange={(e) => set("time", e.target.value)} /></div>
              </div>
            ) : null}
            <p className="text-xs text-muted">Store hours are kept: customers whose store is closed then get it when it opens.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={!ready} loading={send.isPending} onClick={async () => {
                setMsg(null);
                const ok = await ask.confirm({
                  title: `Send this message to about ${reach.data?.toLocaleString("en-IN") ?? "…"} customers?`,
                  body: `Audience: ${audienceText}. Message: “${d.body.trim()}”. A tap opens: ${destLabel()}. When: ${sendAt ? fmtDate(sendAt) : "now"} (store hours kept). `
                    + `It goes out under your name${me ? ` (${me})` : ""} and is logged. It cannot be called back once sent; a scheduled one can be cancelled until then.`,
                  confirmLabel: sendAt ? "Yes, schedule it" : "Yes, send now",
                  cancelLabel: "Go back",
                });
                if (ok) send.mutate();
              }}>Review and send</Button>
              <Button variant="secondary" disabled={!d.body.trim()} onClick={() => {
                try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); setMsg({ text: "Draft saved in this browser.", ok: true }); } catch { setMsg({ text: "This browser could not keep the draft.", ok: false }); }
              }}>Save draft</Button>
              <Button variant="ghost" onClick={() => { setD(EMPTY_DRAFT); try { window.localStorage.removeItem(DRAFT_KEY); } catch { /* a private window */ } }}>Cancel</Button>
            </div>
            {msg ? <p className={`text-sm ${msg.ok ? "text-mint-ink" : "text-danger-ink"}`} role="status">{msg.text}</p> : null}
          </div>
        </Card>
        <Card title="Preview on a phone">
          <div className="rounded-box bg-primary-dark p-4">
            <div className="rounded-card bg-card p-3 shadow-sm">
              <p className="text-xs text-muted"><b className="text-ink">RationMart</b> · now</p>
              <p className="mt-1 text-sm">{d.body.trim() || "Your message appears here."}</p>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted">No Fewer or Stop buttons; a tap opens {destLabel().toLowerCase()}.</p>
        </Card>
      </div>
      <Card title="Admin messages, sent and scheduled">
        {v.messages.length ? (
          <Table head={["When", "By", "Audience", "Message", "A tap opens", "Sent · opened · bought", ""]}>
            {v.messages.map((m) => (
              <tr key={m.id} className="border-b border-line-soft align-top last:border-0">
                <td className="px-2 py-2 text-xs">{fmtDate(m.send_at)}</td>
                <td className="px-2 py-2 text-xs">{m.created_by_name ?? "An admin"}</td>
                <td className="px-2 py-2 text-xs">{m.audience === "all" ? "All customers" : m.audience === "store" ? `${m.store_name ?? "A store"} area` : m.audience === "section" ? (m.section === "two_day" ? "2-day" : "10 min") : `Buyers of ${m.category_name ?? "a category"}`}
                  <span className="block text-muted">about {m.reach}</span></td>
                <td className="px-2 py-2">“{m.body}”</td>
                <td className="px-2 py-2 text-xs">{m.opens.label ?? m.opens.kind}</td>
                <td className="px-2 py-2 text-xs">{m.status === "scheduled" || m.status === "cancelled" ? "–" : `${m.counts.sent} · ${m.counts.opened} · ${m.counts.bought}`}</td>
                <td className="px-2 py-2">
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Tag tone={m.status === "sent" ? "grey" : m.status === "cancelled" ? "danger" : m.status === "sending" ? "mint" : "cream"}>
                      {m.status === "sent" ? "Sent" : m.status === "sending" ? "Sending" : m.status === "cancelled" ? `Cancelled${m.cancelled_by_name ? ` by ${m.cancelled_by_name}` : ""}` : "Scheduled"}
                    </Tag>
                    {m.status === "scheduled" ? (
                      <Button size="sm" variant="ghost" loading={cancel.isPending && cancel.variables?.id === m.id}
                        onClick={async () => { if (await ask.confirm({ title: "Cancel this scheduled message?", body: `“${m.body}”`, confirmLabel: "Cancel it", danger: true })) cancel.mutate(m); }}>Cancel</Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : <EmptyState compact title="No admin messages yet" hint="Write one above; it goes out after the confirmation box." />}
      </Card>
    </div>
  );
}
