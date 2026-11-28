"use client";

// discover build (0118): Console > Settings > Home rows, Console > Product requests and the
// customer's rating on the order page. Built once here, so Console 2 has them too.

import { PRODUCT_REQUEST_STATUS_LABEL, errorMessage, type ComboName, type HomeRowSettings, type HomeRowSettingsPatch, type ProductRequestGroup, type ProductRequestStatus, type ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead, Tabs } from "@/components/page-head";
import { ProductPicker } from "@/components/product-picker";
import { Badge, Button, Card, Field, Spinner, fmtDate } from "@/components/ui";
import { describeError, discover } from "@/lib/api";

import { OptionRow } from "./option-row";
import { SettingChanges } from "./setting-changes";

const SETTINGS_KEY = ["home-row-settings"] as const;

const describe = (e: unknown): string => {
  const m = errorMessage(e);
  if (m === "NAME_TAKEN") return "Another combo already has that name.";
  if (m === "BAD_REQUEST") return "Check the numbers and names: each must be in its range, and every category must exist (its short name, as on the Categories page).";
  return describeError(e);
};

type Flag = "because_on" | "combos_on" | "deals_on" | "fresh_on" | "trending_on" | "brands_on" | "recent_on" | "top_up_on";

// In the order they sit on Home (Today for you first), each with what it shows.
const ROWS: { key: Flag; label: string; hint: string }[] = [
  { key: "top_up_on", label: "Today for you: time to top up", hint: "The customer's usual items that are due again, from their own orders." },
  { key: "combos_on", label: "Combos people here buy together", hint: "Sets of 2 to 4 products often in the same order at the store, each at its usual quantity, at today's prices." },
  { key: "because_on", label: "Because you bought, and People also bought", hint: "Products often in the same orders as the customer's latest purchase (Home) or as the product shown (product page)." },
  { key: "deals_on", label: "Deals today", hint: "Real discounts on MRP, biggest first. \"Lowest in 30 days\" only when the price history proves it." },
  { key: "fresh_on", label: "Packed today", hint: "Fresh items with what the data shows: packed for the order (loose items), the day the batch arrived, its best before." },
  { key: "trending_on", label: "Trending near you", hint: "Ordered clearly more this week than in the 4 weeks before, with the reason in plain words." },
  { key: "brands_on", label: "Brands you buy", hint: "The customer's most bought brands, two products each." },
  { key: "recent_on", label: "Recently viewed", hint: "The latest 50 products each customer opened. Off: nothing new is remembered." },
];

type NumberKey = "pair_min_orders" | "combo_min_orders" | "trend_min_orders" | "trend_ratio" | "morning_share_pct" | "deal_min_pct" | "fresh_shelf_days" | "row_items" | "row_min_items";
const NUMBERS: { key: NumberKey; label: string; decimal?: boolean }[] = [
  { key: "row_items", label: "Items per row (3 to 30)" },
  { key: "row_min_items", label: "Fewest items to show a row (1 to 10)" },
  { key: "pair_min_orders", label: "Bought together: orders together, last 90 days (2+)" },
  { key: "combo_min_orders", label: "Combos: orders with the whole set, last 60 days (2+)" },
  { key: "trend_min_orders", label: "Trending: orders this week (1+)" },
  { key: "trend_ratio", label: "Trending: times the usual week (1.2 to 20)", decimal: true },
  { key: "morning_share_pct", label: "\"Morning favourite\": % of orders 6 to 11 am (50 to 100)" },
  { key: "deal_min_pct", label: "Deals: at least % off MRP (1 to 90)" },
  { key: "fresh_shelf_days", label: "Fresh: shelf life up to (days, 1 to 60)" },
];

/**
 * Settings > Home rows: which rows customers see on Home (app and website), the minimum counts
 * behind them and the combo names. Fixed rules over real orders, prices and stock (not AI): a row
 * with too few items hides itself. Bought-together, combos and trending are rebuilt every night at
 * 02:22, at once when a minimum changes, and with "Refresh now".
 */
export function HomeRowsSettingsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: SETTINGS_KEY, queryFn: discover.admin.settings });
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const done = (text: string) => (d: HomeRowSettings) => {
    qc.setQueryData(SETTINGS_KEY, d);
    setMessage({ text, ok: true });
  };
  const fail = (e: unknown) => setMessage({ text: e instanceof Error && !/^[A-Z_]+$/.test(e.message) && !("code" in e) ? e.message : describe(e), ok: false });
  const toggle = useMutation({ mutationFn: (patch: HomeRowSettingsPatch) => discover.admin.setSettings(patch), onSuccess: done("Saved."), onError: fail });
  const save = useMutation({
    mutationFn: () => {
      const patch: Record<string, number> = {};
      for (const n of NUMBERS) {
        const v = (f ?? {})[n.key]?.trim();
        if (v === undefined) continue;
        if (!(n.decimal ? /^\d+(\.\d)?$/ : /^\d+$/).test(v)) throw new Error(`${n.label}: enter a ${n.decimal ? "number with at most one decimal" : "whole number"}`);
        patch[n.key] = Number(v);
      }
      return discover.admin.setSettings(patch as HomeRowSettingsPatch);
    },
    onSuccess: (d) => { setF(null); done("Saved. Rows that depend on a minimum were rebuilt.")(d); },
    onError: fail,
  });
  const refresh = useMutation({
    mutationFn: discover.admin.refresh,
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: SETTINGS_KEY }); setMessage({ text: `Rebuilt: ${r.pairs} bought-together pairs, ${r.combos} combos, ${r.trending} trending items.`, ok: true }); },
    onError: fail,
  });

  if (!s.data) return <Card title="Home rows">{s.error ? <p className="text-sm text-danger-ink">{describe(s.error)}</p> : <Spinner />}</Card>;
  const d = s.data;
  const v: Record<string, string> = f ?? Object.fromEntries(NUMBERS.map((n) => [n.key, String(d[n.key])]));
  return (
    <Card title="Home rows">
      <div className="space-y-4">
        <p className="text-xs text-muted">
          The rows on Home in the app and on the website, built from real orders, prices and stock by these rules (not AI). A row with fewer items than the minimum hides itself, so Home is never left with half-empty rows.
        </p>
        <div className="space-y-3">
          {ROWS.map((r, i) => (
            <OptionRow key={r.key} n={i + 1} label={r.label} hint={r.hint} checked={d[r.key]} disabled={toggle.isPending} onChange={(on) => toggle.mutate({ [r.key]: on })} />
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {NUMBERS.map((n) => (
            <Field key={n.key} label={n.label} value={v[n.key]} inputMode={n.decimal ? "decimal" : "numeric"}
              onChange={(e) => { setF({ ...v, [n.key]: e.target.value }); setMessage(null); }} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" loading={save.isPending} disabled={!f} onClick={() => save.mutate()}>Save</Button>
          <Button size="sm" variant="secondary" loading={refresh.isPending} onClick={() => refresh.mutate()}>Refresh now</Button>
          <span className="text-xs text-muted">
            Last built {d.refreshed_at ? fmtDate(d.refreshed_at) : "never"} · {d.counts.pairs} bought-together pairs, {d.counts.combos} combos, {d.counts.trending} trending
          </span>
        </div>
        {message ? <p className={`text-sm ${message.ok ? "text-mint-ink" : "text-danger-ink"}`}>{message.text}</p> : null}
        <ComboNames names={d.combo_names} onSaved={(n) => qc.setQueryData(SETTINGS_KEY, n)} />
      </div>
      <SettingChanges setting="home_rows" />
      <SettingChanges setting="combo_names" className="mt-2" />
    </Card>
  );
}

/** Combo names: the first (lowest order) whose categories hold every item of a combo names it. */
function ComboNames({ names, onSaved }: { names: ComboName[]; onSaved: (d: HomeRowSettings) => void }) {
  const ask = useDialog();
  const blank = { id: null as number | null, name: "", slugs: "", sort: "100", active: true };
  const [edit, setEdit] = useState<typeof blank | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (e: typeof blank) => {
      if (!/^\d+$/.test(e.sort.trim())) throw new Error("Order: enter a whole number");
      return discover.admin.saveComboName({ id: e.id, name: e.name, category_slugs: e.slugs.split(",").map((x) => x.trim()).filter(Boolean), sort_order: Number(e.sort), active: e.active });
    },
    onSuccess: (d) => { setEdit(null); setError(null); onSaved(d); },
    onError: (e) => setError(e instanceof Error && e.message.startsWith("Order:") ? e.message : describe(e)),
  });
  const remove = useMutation({ mutationFn: discover.admin.removeComboName, onSuccess: (d) => { setError(null); onSaved(d); }, onError: (e) => setError(describe(e)) });
  return (
    <div className="space-y-2 border-t border-line-soft pt-4">
      <p className="text-sm font-semibold">Combo names</p>
      <p className="text-xs text-muted">A combo takes the first name (lowest order) whose categories hold every one of its items, counting the categories under them; otherwise it is called &ldquo;Often bought together&rdquo;. Categories by their short name, as on the Categories page (for example dairy-bread-eggs).</p>
      <ul className="divide-y divide-line-soft text-sm">
        {names.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="w-8 text-xs text-muted">{n.sort_order}</span>
            <span className="font-medium">{n.name}</span>
            {n.active ? null : <Badge value="cancelled" label="Off" />}
            <span className="min-w-0 flex-1 truncate text-xs text-muted">{n.category_slugs.join(", ")}</span>
            <button className="text-xs text-primary-ink" onClick={() => setEdit({ id: n.id, name: n.name, slugs: n.category_slugs.join(", "), sort: String(n.sort_order), active: n.active })}>Change</button>
            <button className="text-xs text-danger-ink" onClick={() => void ask.confirm({ title: `Remove the combo name "${n.name}"?`, confirmLabel: "Remove", danger: true }).then((yes) => yes && remove.mutate(n.id))}>Remove</button>
          </li>
        ))}
      </ul>
      {edit ? (
        <div className="grid gap-3 rounded-lg border border-line p-3 md:grid-cols-[1fr_2fr_80px]">
          <Field label="Name" value={edit.name} maxLength={40} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <Field label="Categories (comma between)" value={edit.slugs} onChange={(e) => setEdit({ ...edit, slugs: e.target.value })} />
          <Field label="Order" value={edit.sort} inputMode="numeric" onChange={(e) => setEdit({ ...edit, sort: e.target.value })} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />In use</label>
          <div className="flex gap-2 md:col-span-2">
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate(edit)}>Save</Button>
            <Button size="sm" variant="ghost" onClick={() => { setEdit(null); setError(null); }}>Cancel</Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setEdit(blank)}>Add a combo name</Button>
      )}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
    </div>
  );
}

/**
 * Console > Product requests (admins, as the catalogue pages): what customers asked for, grouped by
 * their words, most asked first, with the words asked most (demand). Marking a group added with the
 * product tells each customer once ("It's in"); declined tells nobody.
 */
export function ProductRequestsView() {
  const qc = useQueryClient();
  const ask = useDialog();
  const [status, setStatus] = useState<ProductRequestStatus>("open");
  const view = useQuery({ queryKey: ["product-requests", status], queryFn: () => discover.admin.requests(status) });
  const [adding, setAdding] = useState<ProductRequestGroup | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const mark = useMutation({
    mutationFn: ({ key, to, product }: { key: string; to: ProductRequestStatus; product?: ProductRow }) => discover.admin.markRequests(key, to, product?.id ?? null),
    onSuccess: (n, { to, product }) => {
      setAdding(null);
      setMessage({ text: to === "added" ? `Marked added with ${product?.name}: ${n} ${n === 1 ? "customer is" : "customers are"} told "It's in".` : `${n} ${n === 1 ? "request" : "requests"} marked ${PRODUCT_REQUEST_STATUS_LABEL[to].toLowerCase()}.`, ok: true });
      void qc.invalidateQueries({ queryKey: ["product-requests"] });
    },
    onError: (e) => setMessage({ text: describe(e), ok: false }),
  });
  const d = view.data;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHead crumbs={["Main", { label: "Products", href: "/products" }]} title="Product requests" sub="What customers asked us to stock (Account > Request a product, app and website). The same words are one group. When you add the product to the catalogue, mark the group added with it: each customer who asked gets one notification, &ldquo;It&apos;s in&rdquo;." />
      {/* console2 build (p30): the three lists as the mockup's tab strip. */}
      <Tabs label="Requests" value={status} onChange={(s) => { setStatus(s); setMessage(null); }}
        tabs={(["open", "added", "declined"] as const).map((s) => ({ value: s, label: PRODUCT_REQUEST_STATUS_LABEL[s], count: s === "open" && d ? d.open : undefined }))} />
      {message ? <p className={`rounded-box border px-4 py-3 text-sm ${message.ok ? "border-mint-ink bg-mint" : "border-danger bg-danger-tint text-danger-ink"}`}>{message.text}</p> : null}
      {adding ? (
        <Card title={`Added: which product is "${adding.words}"?`} actions={<button className="text-xs font-bold text-primary-ink" onClick={() => setAdding(null)}>Cancel</button>}>
          <ProductPicker label="The product in the catalogue" onPick={async (p) => { if (await ask.confirm({ title: `Mark "${adding.words}" added as ${p.name} (${p.unit_label})?`, body: `${adding.customers} ${adding.customers === 1 ? "customer is" : "customers are"} told "It's in", once.`, confirmLabel: "Mark added" })) mark.mutate({ key: adding.key, to: "added", product: p }); }} />
        </Card>
      ) : null}
      {view.isLoading ? <Spinner /> : view.error ? <p className="text-sm text-danger-ink">{describe(view.error)}</p> : d ? (
        <>
          {status === "open" && d.words.length ? (
            <Card title="Words asked most">
              <div className="flex flex-wrap gap-2 text-sm">
                {d.words.map((w) => <span key={w.word} className="rounded-full bg-mint px-2.5 py-1 text-primary-ink">{w.word} <b>{w.requests}</b></span>)}
              </div>
            </Card>
          ) : null}
          <Card>
            {d.groups.length ? (
              <ul className="divide-y divide-line-soft text-sm">
                {d.groups.map((g) => (
                  <li key={g.key} className="flex flex-wrap items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <b>{g.words}</b>
                      <span className="block text-xs text-muted">
                        {g.requests} {g.requests === 1 ? "request" : "requests"} from {g.customers} {g.customers === 1 ? "customer" : "customers"}
                        {g.stores.length ? ` · ${g.stores.join(", ")}` : ""} · last {fmtDate(g.last_at)}
                        {g.product ? ` · added as ${g.product.name} (${g.product.unit_label})` : ""}
                      </span>
                    </span>
                    {status === "open" ? (
                      <>
                        <Button size="sm" onClick={() => { setAdding(g); setMessage(null); }}>Added…</Button>
                        <Button size="sm" variant="ghost" loading={mark.isPending && mark.variables?.key === g.key} onClick={async () => { if (await ask.confirm({ title: `Decline "${g.words}"?`, body: "Nobody is told. You can open it again from Declined.", confirmLabel: "Decline", danger: true })) mark.mutate({ key: g.key, to: "declined" }); }}>Decline</Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => mark.mutate({ key: g.key, to: "open" })}>Open again</Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : status === "open" ? <EmptyState title="No open requests" hint={<>When a customer asks for a product we do not stock, it shows here, grouped by their words.</>} />
              : <EmptyState title={`Nothing ${PRODUCT_REQUEST_STATUS_LABEL[status].toLowerCase()} yet`} hint={<>Requests you mark {PRODUCT_REQUEST_STATUS_LABEL[status].toLowerCase()} from the open list show here.</>} />}
          </Card>
        </>
      ) : null}
    </div>
  );
}

const DELIVERY_TAG: Record<string, string> = { polite: "Polite", on_time: "On time", careful: "Careful" };

/** The order page: how the customer rated the order (one tap or stars) and the delivery. */
export function OrderFeedbackCard({ orderId }: { orderId: string }) {
  const q = useQuery({ queryKey: ["order-feedback", orderId], queryFn: () => discover.admin.orderFeedback(orderId) });
  const f = q.data;
  if (!f || (!f.order && !f.delivery)) return null;
  return (
    <Card title="Customer's rating">
      <div className="space-y-2 text-sm">
        {f.order ? (
          <p>
            Order: <b>{f.order.rating >= 4 ? "Good" : f.order.rating <= 2 ? "Not great" : "Okay"}</b> ({f.order.rating} of 5) <span className="text-muted">· {fmtDate(f.order.at)}</span>
            {f.order.note ? <span className="block text-muted">&ldquo;{f.order.note}&rdquo;</span> : null}
          </p>
        ) : null}
        {f.delivery ? (
          <p>
            Delivery: <b>{f.delivery.stars} of 5</b>{f.delivery.tags.length ? ` · ${f.delivery.tags.map((t) => DELIVERY_TAG[t] ?? t).join(", ")}` : ""} <span className="text-muted">· {fmtDate(f.delivery.at)}</span>
          </p>
        ) : null}
      </div>
    </Card>
  );
}
