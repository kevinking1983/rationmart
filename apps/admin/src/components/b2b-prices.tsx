"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, LinkButton, NotForRole, PageHead, Tabs, Tag, Toolbar } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import {
  ROUNDINGS, SOURCE_CREDIT, SOURCE_NAMES, ageWords, b2bBackupKey, b2bPrices, b2bPricesKey, dayWords, describeB2bPriceError, formulaWords, hourWords, inr, readingWords,
  type B2bAutoItem, type B2bAutoPriceSettings, type B2bAutoPrices, type B2bPriceGroup, type B2bPriceHold, type Cap, type PriceSource,
} from "@/lib/b2b-prices";
import { isAdmin, useAuth } from "@/stores/auth";

import { Button, Card, Checkbox, Field, Select, Spinner, Table, fmtDate } from "./ui";

// b2bprice build (0174): automatic B2B prices from authentic sources, built once here (Console 1), so Console 2
// has it too: the Settings card (On / Off, how often, the move held for a person, the formula per group) and
// Inventory > B2B prices (the moves waiting for a person, the automatic items, the backup line priced by hand,
// the sources with their dates and the runs, the price changes with who or what made each). A fixed rule the
// owner sets, not AI: nothing here is labelled AI. The prices shown credit their source (Government Open Data
// License - India).

const CAP_WORDS: Record<Cap, string> = { mrp: "Capped at MRP", cost: "Raised to cost", cost_above_mrp: "Cost above MRP" };
const pct = (n: number) => `${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
/** Typed rupees as paise, or null when it is not a price. */
const typedPaise = (text: string | null) => {
  if (text === null) return null;
  const n = Number(text.replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : NaN;
};

function Credit({ className = "" }: { className?: string }) {
  return <p className={`text-[11px] leading-relaxed text-muted ${className}`}>{SOURCE_CREDIT}</p>;
}

// ---------------------------------------------------------------------------------------------
// Settings > Prices and money > Automatic B2B prices
// ---------------------------------------------------------------------------------------------
export function B2bAutoPricesSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: b2bPricesKey, queryFn: b2bPrices.page, enabled: admin });
  return (
    <Card title="Automatic B2B prices" actions={<Link href="/inventory/b2b-prices" className="text-sm font-bold text-primary-ink hover:underline">Open B2B prices ›</Link>}>
      <p className="mb-4 text-xs text-muted">
        Wholesale shops&rsquo; loose staples and vegetables can follow the government&rsquo;s published prices: the source&rsquo;s price per kg plus your
        margin, rounded. Never above MRP, never below cost; a big move waits for you on B2B prices. Off: every B2B price stays as it is, and only a
        person changes it. Every other B2B item is priced by hand (the backup line). A fixed rule you set here, not AI.
      </p>
      {q.data ? <SettingsForm key={q.data.settings.updated_at} s={q.data.settings} /> : q.error ? <p className="text-sm text-danger-ink">{describeB2bPriceError(q.error)}</p> : <Spinner />}
      {q.data ? (
        <div className="mt-5 space-y-4">
          <h3 className="text-sm font-extrabold text-ink">The formula per group</h3>
          {q.data.settings.groups.map((g) => <GroupForm key={`${g.key}:${q.data.settings.updated_at}:${g.margin_pct}:${g.round_to}:${g.source}:${g.commodities.join(",")}`} g={g} s={q.data.settings} />)}
          <SettingChanges setting="b2b_price_groups" />
        </div>
      ) : null}
    </Card>
  );
}

function SettingsForm({ s }: { s: B2bAutoPriceSettings }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [hours, setHours] = useState(String(s.every_hours));
  const [atHour, setAtHour] = useState(String(s.at_hour));
  const [move, setMove] = useState(String(s.hold_move_pct));
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (patch: Parameters<typeof b2bPrices.setSettings>[0]) => b2bPrices.setSettings(patch),
    onSuccess: () => { setSaved(true); void qc.invalidateQueries({ queryKey: b2bPricesKey }); },
  });
  const h = Number(hours);
  const m = Number(move);
  const at = Number(atHour);
  const ok = Number.isInteger(h) && h >= 1 && h <= 24 && Number.isInteger(at) && at >= 0 && at <= 23 && Number.isFinite(m) && m >= 1 && m <= 100;
  const toggle = async () => {
    const on = !s.enabled;
    const yes = await ask.confirm(on
      ? { title: "Switch automatic B2B prices on?", body: "From the next reading, the wholesale shops' items with a government source follow your formula. Big moves wait for you.", confirmLabel: "Switch on" }
      : { title: "Switch automatic B2B prices off?", body: "Every B2B price stays as it is now. Only a person changes prices until you switch it on again.", confirmLabel: "Switch off" });
    if (yes) save.mutate({ enabled: on });
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Tag tone={s.enabled ? "mint" : "grey"}>{s.enabled ? "On" : "Off"}</Tag>
        <span className="text-sm text-ink">{s.enabled ? `Reading the sources ${readingWords(s.every_hours, s.at_hour)} (India time)${s.next_at ? `; next ${fmtDate(s.next_at)}` : ""}.` : "Prices are frozen: only a person changes them."}</span>
        <Button size="sm" variant={s.enabled ? "secondary" : "primary"} loading={save.isPending && save.variables?.enabled !== undefined} onClick={() => void toggle()}>
          {s.enabled ? "Switch off" : "Switch on"}
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Read the sources every (hours)" type="number" min={1} max={24} value={hours} onChange={(e) => { setSaved(false); setHours(e.target.value); }} />
        {/* money build (0189): once a day at 4 pm to start: the mandi's prices are mostly in by then, before the 7 pm standing-order message. */}
        <Select label="At what time (India time)" value={atHour} onChange={(e) => { setSaved(false); setAtHour(e.target.value); }}>
          {Array.from({ length: 24 }, (_, x) => <option key={x} value={x}>{hourWords(x)}</option>)}
        </Select>
        <Field label="A move of more than this waits for a person (%)" type="number" min={1} max={100} step="0.5" value={move} onChange={(e) => { setSaved(false); setMove(e.target.value); }} />
      </div>
      <p className="text-xs text-muted">Once a day at 4 pm to start: the mandi prices are mostly in by the afternoon, prices are set before the 7 pm standing-order message, and a held move leaves you time to decide. The readings count from this time (every 6 hours from 4 pm: 4 pm, 10 pm, 4 am, 10 am); each starts within that hour.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={!ok} loading={save.isPending && save.variables?.enabled === undefined} onClick={() => save.mutate({ every_hours: h, at_hour: at, hold_move_pct: m })}>Save</Button>
        {saved ? <span className="text-sm text-mint-ink">Saved.</span> : null}
        {save.error ? <span className="text-sm text-danger-ink">{describeB2bPriceError(save.error)}</span> : null}
      </div>
      <SettingChanges setting="b2b_auto_prices" />
    </div>
  );
}

function GroupForm({ g, s }: { g: B2bPriceGroup; s: B2bAutoPriceSettings }) {
  const qc = useQueryClient();
  const [source, setSource] = useState<PriceSource>(g.source);
  const [margin, setMargin] = useState(String(g.margin_pct));
  const [round, setRound] = useState(String(g.round_to));
  const [items, setItems] = useState<string[]>(g.commodities);
  const [editItems, setEditItems] = useState(false);
  const save = useMutation({
    mutationFn: () => b2bPrices.setGroup(g.key, { source, margin_pct: Number(margin), round_to: Number(round), commodities: items }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: b2bPricesKey }),
  });
  const mg = Number(margin);
  const ok = margin !== "" && Number.isFinite(mg) && mg >= -50 && mg <= 200;
  const inOther = new Set(s.groups.filter((o) => o.key !== g.key).flatMap((o) => o.commodities));
  const label = (k: string) => s.commodities.find((c) => c.key === k)?.label ?? k;
  return (
    <div className="rounded-card border border-line-soft p-3">
      <p className="text-sm font-extrabold text-ink">{g.name}</p>
      <p className="text-xs text-muted">Now: {formulaWords(g)}. Items: {g.labels.join(", ") || "none"}.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Select label="Source" value={source} onChange={(e) => setSource(e.target.value as PriceSource)}>
          <option value="agmarknet">{SOURCE_NAMES.agmarknet} (wholesale)</option>
          <option value="dca">{SOURCE_NAMES.dca}</option>
        </Select>
        <Field label="Margin on the source's price per kg (%)" type="number" min={-50} max={200} step="0.5" value={margin} onChange={(e) => setMargin(e.target.value)} />
        <Select label="Rounding" value={round} onChange={(e) => setRound(e.target.value)}>
          {ROUNDINGS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </Select>
      </div>
      <button type="button" className="mt-2 text-xs font-bold text-primary-ink hover:underline" aria-expanded={editItems} onClick={() => setEditItems(!editItems)}>
        {editItems ? "Hide the items" : "Change the items in this group"}
      </button>
      {editItems ? (
        <div className="mt-2 grid gap-1 sm:grid-cols-3">
          {s.commodities.map((c) => {
            const noSource = source === "agmarknet" ? !c.mandi : !c.dca;
            return (
              <Checkbox key={c.key} label={`${c.label}${inOther.has(c.key) ? " (in another group)" : noSource ? " (not in this source)" : ""}`}
                checked={items.includes(c.key)} disabled={inOther.has(c.key)}
                onChange={(e) => setItems(e.target.checked ? [...items, c.key] : items.filter((x) => x !== c.key))} />
            );
          })}
        </div>
      ) : null}
      {items.some((k) => { const c = s.commodities.find((x) => x.key === k); return c && (source === "agmarknet" ? !c.mandi : !c.dca); }) ? (
        <p className="mt-2 text-xs text-gold-ink">
          {SOURCE_NAMES[source]} does not publish {items.filter((k) => { const c = s.commodities.find((x) => x.key === k); return c && (source === "agmarknet" ? !c.mandi : !c.dca); }).map(label).join(", ")}: those items keep their price until a person changes it.
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={!ok} loading={save.isPending} onClick={() => save.mutate()}>Save this group</Button>
        {save.isSuccess ? <span className="text-sm text-mint-ink">Saved. The next reading uses it.</span> : null}
        {save.error ? <span className="text-sm text-danger-ink">{describeB2bPriceError(save.error)}</span> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Inventory > B2B prices
// ---------------------------------------------------------------------------------------------
type Tab = "waiting" | "automatic" | "backup" | "sources" | "changes";

export function B2bPricesPage() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const q = useQuery({ queryKey: b2bPricesKey, queryFn: b2bPrices.page, enabled: admin, refetchInterval: 60_000 });
  const [tab, setTab] = useState<Tab>("waiting");
  const run = useMutation({ mutationFn: b2bPrices.runNow, onSuccess: () => setTimeout(() => void qc.invalidateQueries({ queryKey: b2bPricesKey }), 20_000) });
  if (!admin) return <NotForRole crumbs={["Inventory"]} title="B2B prices" />;
  const d = q.data;
  const waiting = d?.holds.filter((h) => h.status === "pending") ?? [];
  return (
    <div className="space-y-4">
      <PageHead
        crumbs={["Inventory"]}
        title="B2B prices"
        sub="Wholesale shops' prices: the items that follow a government price by your formula, the moves waiting for you, and the backup line priced by hand. A fixed rule you set in Settings, not AI."
        actions={<>
          <Button variant="secondary" loading={run.isPending} disabled={!d?.kickable} title={d && !d.kickable ? "The server cannot start a reading yet" : undefined} onClick={() => run.mutate()}>Read the sources now</Button>
          <LinkButton href="/settings#b2b-auto-prices" variant="secondary">Settings</LinkButton>
        </>}
      />
      {q.error ? <p className="text-sm text-danger-ink">{describeB2bPriceError(q.error)}</p> : null}
      {run.isSuccess ? <p className="text-sm text-mint-ink">Asked for a reading. This page shows it in a minute.</p> : null}
      {run.error ? <p className="text-sm text-danger-ink">{describeB2bPriceError(run.error)}</p> : null}
      {!d ? <Spinner /> : (
        <>
          <StatusLine d={d} />
          <Tabs label="B2B prices" value={tab} onChange={setTab} tabs={[
            { value: "waiting", label: "Waiting for you", count: waiting.length },
            { value: "automatic", label: "Automatic", count: d.items.length },
            { value: "backup", label: "Backup line (by hand)" },
            { value: "sources", label: "Sources and readings" },
            { value: "changes", label: "Price changes" },
          ]} />
          {tab === "waiting" ? <Waiting d={d} /> : tab === "automatic" ? <Automatic d={d} /> : tab === "backup" ? <BackupLine /> : tab === "sources" ? <Sources d={d} /> : <Changes d={d} />}
          <Credit />
        </>
      )}
    </div>
  );
}

function StatusLine({ d }: { d: B2bAutoPrices }) {
  const s = d.settings;
  const last = d.runs.find((r) => r.finished_at);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <span>Automatic prices <Tag tone={s.enabled ? "mint" : "grey"}>{s.enabled ? "On" : "Off"}</Tag></span>
        <span className="text-muted">{s.enabled ? `Read ${readingWords(s.every_hours, s.at_hour)} (India time); moves over ${pct(s.hold_move_pct)} wait for you.` : "Frozen: only a person changes prices."}</span>
        {/* Present or Missing only, never the key (the server's settings file holds it). */}
        <span>data.gov.in key (DATA_GOV_IN_API_KEY): <Tag tone={d.key === "present" ? "mint" : d.key === "missing" ? "danger" : "grey"}>{d.key === "present" ? "Present" : d.key === "missing" ? "Missing" : "Not checked yet"}</Tag></span>
        <span className="text-muted">{last ? `Last reading ${fmtDate(last.finished_at!)}` : "No reading yet"}</span>
      </div>
      {d.key === "missing" ? <p className="mt-2 text-xs text-muted">Without the key only the DCA retail report is read; the vegetables group needs the mandi prices. The owner types the key into the server&rsquo;s settings file (RUNBOOK, Prices).</p> : null}
    </Card>
  );
}

function Waiting({ d }: { d: B2bAutoPrices }) {
  const pending = d.holds.filter((h) => h.status === "pending");
  const decided = d.holds.filter((h) => h.status !== "pending");
  return (
    <div className="space-y-4">
      <Card title="Moves waiting for you" sub="A move bigger than your limit in one reading, or an item whose cost is above its MRP. Accept the new price, reject it (the old price stays), or type the real price for now. The next reading carries on from the price you leave.">
        {pending.length ? <div className="space-y-3">{pending.map((h) => <HoldRow key={h.id} h={h} today={d.today} />)}</div> : <EmptyState compact title="Nothing waiting." hint="Big moves show here after a reading." />}
      </Card>
      {decided.length ? (
        <Card title="Decided lately" flush>
          <Table head={["Item", "Shop", "Was", "Held at", "Now", "What happened", "Who, when"]}>
            {decided.map((h) => (
              <tr key={h.id}>
                <td className="px-2 py-2">{h.name} <span className="text-muted">{h.unit_label}</span></td>
                <td className="px-2 py-2">{h.store_code}</td>
                <td className="px-2 py-2">{inr(h.price_before)}</td>
                <td className="px-2 py-2">{inr(h.proposed_price)}</td>
                <td className="px-2 py-2">{inr(h.price)}</td>
                <td className="px-2 py-2">
                  {h.status === "accepted" ? "Accepted" : h.status === "rejected" ? "Rejected (the old price stayed)" : h.status === "typed" ? `Typed ${inr(h.decided_price)}` : "Replaced by a newer reading"}
                  {h.note ? <span className="block text-xs text-muted">{h.note}</span> : null}
                </td>
                <td className="px-2 py-2 text-xs text-muted">{h.decided_by_name ?? (h.status === "superseded" ? "Automatic rule" : "–")}{h.decided_at ? ` · ${fmtDate(h.decided_at)}` : ""}</td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}
    </div>
  );
}

function HoldRow({ h, today }: { h: B2bPriceHold; today: string }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [error, setError] = useState<string | null>(null);
  const decide = useMutation({
    mutationFn: (a: { decision: "accept" | "reject" | "type"; price?: number }) => b2bPrices.decide(h.id, a.decision, a.price),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: b2bPricesKey }); },
    onError: (e) => { setError(describeB2bPriceError(e)); void qc.invalidateQueries({ queryKey: b2bPricesKey }); },
  });
  const type = async () => {
    const text = await ask.prompt({
      title: `The real price of ${h.name} ${h.unit_label} at ${h.store_code}`,
      body: `In rupees. For now only: the next reading carries on from it. Between ${inr(h.cost ?? 1)} (cost) and ${inr(h.mrp)} (MRP).`,
      label: "Price (₹)", inputType: "number", confirmLabel: "Use this price",
    });
    const paise = typedPaise(text);
    if (paise === null) return;
    if (Number.isNaN(paise)) { setError("Type a price in rupees, like 42 or 42.50."); return; }
    decide.mutate({ decision: "type", price: paise });
  };
  const up = h.proposed_price > h.price_before;
  return (
    <div className="rounded-card border border-line-soft p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-ink">{h.name} <span className="font-normal text-muted">{h.unit_label}</span> · <span className="text-muted">{h.store_code} {h.store_name}</span></p>
          <p className="text-sm">
            {inr(h.price_before)} → <b>{inr(h.proposed_price)}</b>{" "}
            <Tag tone="danger">{h.reason === "cost_above_mrp" ? "Cost above MRP" : `${up ? "up" : "down"} ${pct(h.move_pct)}`}</Tag>{" "}
            {h.cap && h.cap !== "cost_above_mrp" ? <Tag tone="cream">{CAP_WORDS[h.cap]}</Tag> : null}
          </p>
          <p className="text-xs text-muted">
            {SOURCE_NAMES[h.source]}{h.place ? `, ${h.place}` : ""}: {inr(h.source_price)} a {h.per ?? "kg"} on {dayWords(h.source_date)} ({ageWords(h.source_date, today)}).
            {" "}Cost {inr(h.cost)} · MRP {inr(h.mrp)}{h.price !== h.price_before ? ` · the price is ${inr(h.price)} now` : ""}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={decide.isPending && decide.variables?.decision === "accept"} onClick={() => decide.mutate({ decision: "accept" })}>Accept {inr(h.proposed_price)}</Button>
          <Button size="sm" variant="secondary" loading={decide.isPending && decide.variables?.decision === "type"} onClick={() => void type()}>Type the price</Button>
          <Button size="sm" variant="secondary" loading={decide.isPending && decide.variables?.decision === "reject"} onClick={() => decide.mutate({ decision: "reject" })}>Reject</Button>
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
    </div>
  );
}

const outcomeWords = (i: B2bAutoItem) => {
  switch (i.outcome) {
    case "changed": return "Set by the rule";
    case "same": return "Already at the formula's price";
    case "held": return "Waiting for you";
    case "accepted": return "Accepted by a person";
    case "rejected": return "Rejected: the old price stayed";
    case "typed": return "Typed by a person";
    case "no_source": return "No price from the source yet";
    default: return "Not read yet";
  }
};

function Automatic({ d }: { d: B2bAutoPrices }) {
  const [shop, setShop] = useState("");
  const shops = [...new Map(d.items.map((i) => [i.store_id, `${i.store_code} ${i.store_name}`])).entries()];
  const rows = d.items.filter((i) => !shop || i.store_id === shop);
  return (
    <Card title="Items that follow a government price" sub="A wholesale shop's loose or unbranded items whose name and size match an item a source publishes, in a group. A source that has not updated keeps the last price, shown with its date." flush>
      <div className="px-4 pb-3"><Toolbar>
        <Select label="Shop" value={shop} onChange={(e) => setShop(e.target.value)}>
          <option value="">Every shop</option>
          {shops.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Select>
      </Toolbar></div>
      {rows.length ? (
        <Table head={["Item", "Shop", "Group", "Source price", "Formula", "Price now", "MRP · cost", "Last reading"]}>
          {rows.map((i) => {
            const stale = i.source_date && i.source_date.slice(0, 10) < d.today.slice(0, 10);
            return (
              <tr key={`${i.store_id}:${i.product_id}`}>
                <td className="px-2 py-2">{i.name} <span className="text-muted">{i.unit_label}</span></td>
                <td className="px-2 py-2">{i.store_code}</td>
                <td className="px-2 py-2 text-xs">{i.group_name}<span className="block text-muted">{i.label}</span></td>
                <td className="px-2 py-2 text-xs">
                  {i.source_price !== null ? <>{inr(i.source_price)} a {i.per} <span className="block text-muted">{SOURCE_NAMES[i.source]}{i.place ? `, ${i.place}` : ""}, {dayWords(i.source_date)}</span></> : <span className="text-muted">{SOURCE_NAMES[i.source]}: none yet</span>}
                  {stale ? <Tag tone="cream" title="The source has not published a newer price: the last price stays">{ageWords(i.source_date, d.today)}</Tag> : null}
                </td>
                <td className="px-2 py-2">{inr(i.formula_price)}{i.cap ? <span className="block"><Tag tone="cream">{CAP_WORDS[i.cap]}</Tag></span> : null}</td>
                <td className="px-2 py-2 font-bold">{inr(i.price)}</td>
                <td className="px-2 py-2 text-xs">{inr(i.mrp)}<span className="block text-muted">cost {inr(i.cost)}</span></td>
                <td className="px-2 py-2 text-xs">{i.hold_id ? <Tag tone="danger">Waiting for you</Tag> : outcomeWords(i)}{i.checked_at ? <span className="block text-muted">{fmtDate(i.checked_at)}</span> : null}</td>
              </tr>
            );
          })}
        </Table>
      ) : <div className="px-4"><EmptyState compact title="No wholesale shop lists an item with a government price yet." hint="Loose staples and vegetables (rice, atta, dals, sugar, oils, onion, potato, tomato and the rest) show here once a shop lists them." /></div>}
    </Card>
  );
}

function BackupLine() {
  const qc = useQueryClient();
  const ask = useDialog();
  const [query, setQuery] = useState("");
  const [shop, setShop] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: b2bBackupKey(query, shop, offset), queryFn: () => b2bPrices.backupLine(query, shop, offset) });
  const set = useMutation({
    mutationFn: (a: { store: string; product: string; price: number }) => b2bPrices.setPrice(a.store, a.product, a.price),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["b2b-backup-line"] }); void qc.invalidateQueries({ queryKey: b2bPricesKey }); },
    onError: (e) => setError(describeB2bPriceError(e)),
  });
  const change = async (store: string, product: string, name: string, mrp: number, now: number) => {
    const text = await ask.prompt({ title: `New price of ${name}`, body: `In rupees, at most the MRP ${inr(mrp)}. Now ${inr(now)}.`, label: "Price (₹)", inputType: "number", initial: String(now / 100), confirmLabel: "Save the price" });
    const paise = typedPaise(text);
    if (paise === null) return;
    if (Number.isNaN(paise)) { setError("Type a price in rupees, like 42 or 42.50."); return; }
    set.mutate({ store, product, price: paise });
  };
  const d = q.data;
  return (
    <Card title="Backup line: priced by hand" sub="The wholesale shops' other items (packed, branded, by the piece, or with no government source). Their prices change only when a person changes them, here or in Inventory." flush>
      <div className="px-4 pb-3"><Toolbar right={d ? <span className="text-xs text-muted">{d.total.toLocaleString("en-IN")} item{d.total === 1 ? "" : "s"}</span> : null}>
        <Field label="Search" placeholder="Item or brand" value={query} onChange={(e) => { setOffset(0); setQuery(e.target.value); }} />
        <Select label="Shop" value={shop} onChange={(e) => { setOffset(0); setShop(e.target.value); }}>
          <option value="">Every shop</option>
          {(d?.stores ?? []).map((s) => <option key={s.id} value={s.id}>{s.code} {s.name}</option>)}
        </Select>
      </Toolbar></div>
      {error ? <p className="px-4 pb-2 text-sm text-danger-ink">{error}</p> : null}
      {q.error ? <p className="px-4 text-sm text-danger-ink">{describeB2bPriceError(q.error)}</p> : !d ? <Spinner /> : d.items.length ? (
        <>
          <Table head={["Item", "Shop", "Price", "MRP", "Cost", ""]}>
            {d.items.map((i) => (
              <tr key={`${i.store_id}:${i.product_id}`}>
                <td className="px-2 py-2">{i.name} <span className="text-muted">{i.unit_label}</span>{i.brand ? <span className="block text-xs text-muted">{i.brand}</span> : null}{i.own_item ? <Tag>Shop&apos;s own item</Tag> : null}</td>
                <td className="px-2 py-2">{i.store_code}</td>
                <td className="px-2 py-2 font-bold">{inr(i.price)}</td>
                <td className="px-2 py-2">{inr(i.mrp)}</td>
                <td className="px-2 py-2 text-muted">{inr(i.cost)}</td>
                <td className="px-2 py-2 text-right">
                  <Button size="sm" variant="secondary" loading={set.isPending && set.variables?.product === i.product_id && set.variables?.store === i.store_id}
                    onClick={() => void change(i.store_id, i.product_id, `${i.name} ${i.unit_label} at ${i.store_code}`, i.mrp, i.price)}>Change price</Button>
                </td>
              </tr>
            ))}
          </Table>
          <div className="flex items-center justify-between px-4 pt-2 text-xs text-muted">
            <span>{offset + 1}–{offset + d.items.length} of {d.total.toLocaleString("en-IN")}</span>
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={offset + d.items.length >= d.total} onClick={() => setOffset(offset + 100)}>Next</Button>
            </span>
          </div>
        </>
      ) : <div className="px-4"><EmptyState compact title="Nothing on the backup line." hint={query ? "No item matches the search." : "Every listed B2B item follows a government price."} /></div>}
    </Card>
  );
}

function Sources({ d }: { d: B2bAutoPrices }) {
  return (
    <div className="space-y-4">
      <Card title="The latest government prices" sub="Per kg (milk per litre), each with the day the source published it. A source that has not updated keeps its last price." flush>
        {d.rates.length ? (
          <Table head={["Item", "Source", "Price", "Day", "Where", ""]}>
            {d.rates.map((r) => (
              <tr key={`${r.area}:${r.commodity}:${r.source}`} className={r.used ? "" : "text-muted"}>
                <td className="px-2 py-2">{r.label}</td>
                <td className="px-2 py-2">{SOURCE_NAMES[r.source]}{r.used ? null : <span className="block text-xs">(not used by a group)</span>}</td>
                <td className="px-2 py-2 font-bold">{inr(r.price)} a {r.per}</td>
                <td className="px-2 py-2">{dayWords(r.price_date)} <span className="text-xs text-muted">{ageWords(r.price_date, d.today)}</span></td>
                <td className="px-2 py-2 text-xs">{r.area_name}: {r.place}{r.places > 1 ? ` (middle of ${r.places} markets)` : ""}</td>
                <td className="px-2 py-2 text-xs">{r.source_url ? <a href={r.source_url} target="_blank" rel="noreferrer" className="font-bold text-primary-ink hover:underline" title="Address unverified">Source (unverified) ›</a> : null}</td>
              </tr>
            ))}
          </Table>
        ) : <div className="px-4"><EmptyState compact title="No government prices read yet." hint="They show after the first reading (Read the sources now, or the timed reading while automatic prices are on)." /></div>}
        <Credit className="px-4 pt-3" />
        <p className="px-4 pt-1 text-[11px] text-muted">Source addresses: unverified. They are as the government publishes them and are not checked yet (RUNBOOK, Prices).</p>
      </Card>
      <Card title="Readings" flush>
        {d.runs.length ? (
          <Table head={["Asked", "By", "Sources", "What the rule did"]}>
            {d.runs.map((r) => (
              <tr key={r.id}>
                <td className="px-2 py-2 text-xs">{fmtDate(r.asked_at)}{r.finished_at ? null : <span className="block text-muted">running or not answered</span>}</td>
                <td className="px-2 py-2 text-xs">{r.trigger === "schedule" ? "Timed reading" : r.asked_by_name ?? "A person"}</td>
                <td className="px-2 py-2 text-xs">
                  {r.sources.length ? r.sources.map((s, k) => (
                    <span key={k} className="block">{s.ok ? "✓" : "✗"} {s.name}{s.date ? `, ${dayWords(s.date)}` : ""}: {s.quotes} price{s.quotes === 1 ? "" : "s"}{s.error ? <span className="text-danger-ink"> · {s.error}</span> : null}</span>
                  )) : <span className="text-muted">–</span>}
                </td>
                <td className="px-2 py-2 text-xs">
                  {!r.finished_at ? "–" : r.rule_on === false ? "Off: prices kept, none changed" : (
                    <>{r.changed} changed · {r.held} waiting for you · {r.not_updated} source not updated · {r.same} already right{r.capped ? ` · ${r.capped} capped` : ""}{r.no_source ? ` · ${r.no_source} with no price from the source` : ""}</>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <div className="px-4"><EmptyState compact title="No reading yet." /></div>}
      </Card>
    </div>
  );
}

function Changes({ d }: { d: B2bAutoPrices }) {
  return (
    <Card title="The last B2B price changes" sub="Every change, with who or what made it: the automatic rule, or the person (with the move they decided)." flush>
      {d.changes.length ? (
        <Table head={["When", "Item", "Shop", "Was", "Now", "By"]}>
          {d.changes.map((c) => (
            <tr key={c.id}>
              <td className="px-2 py-2 text-xs">{fmtDate(c.at)}</td>
              <td className="px-2 py-2">{c.name} <span className="text-muted">{c.unit_label}</span></td>
              <td className="px-2 py-2">{c.store_code}</td>
              <td className="px-2 py-2">{inr(c.before)}</td>
              <td className="px-2 py-2 font-bold">{inr(c.after)}</td>
              <td className="px-2 py-2 text-xs">
                {c.rule ? <Tag tone="cream">Automatic rule</Tag> : c.by_name ?? c.by_phone ?? "System"}
                {c.hold_id ? <span className="block text-muted">deciding a held move</span> : null}
              </td>
            </tr>
          ))}
        </Table>
      ) : <div className="px-4"><EmptyState compact title="No B2B price changes yet." /></div>}
    </Card>
  );
}
