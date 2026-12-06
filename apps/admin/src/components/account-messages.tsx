"use client";

import { createMessagesAdminApi, describeMessagesError, messageKindName, type MessagesAdminView, notReachedWhy } from "@ration/api";
import { indiaDay } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { EmptyState, StatGrid, Toolbar } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { admin as adminApi, qk } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { Button, Card, Field, Select, Spinner, Stat, Table, fmtDate } from "./ui";

// messages build (0186, review point 150): every message we send a customer is kept in Account > Messages. Built once
// here (Console 1), so Console 2 has it too. Admin > Notifications > "Messages in Account": what didn't reach the
// phone (a push no phone took and no SMS sent, or an SMS that failed); Settings > Customers > "Messages in Account":
// how many days they are kept. Plain figures; nothing here is AI and nothing here changes a message.

const api = createMessagesAdminApi(supabase);
const viewKey = ["account-messages"] as const;

/** Admin > Notifications > Messages in Account: didn't reach the phone, by kind, and the list. */
export function MessagesNotReachedTab() {
  const [today] = useState(() => indiaDay());
  const [from, setFrom] = useState(() => indiaDay(new Date(Date.now() - 6 * 86_400_000)));
  const [to, setTo] = useState(today);
  const [store, setStore] = useState("");
  const stores = useQuery({ queryKey: qk.stores, queryFn: adminApi.stores.list });
  const q = useQuery({ queryKey: [...viewKey, from, to, store], queryFn: () => api.view(from, to, store || null) });
  const v: MessagesAdminView | undefined = q.data;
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
      </Toolbar>
      {!v ? (q.error ? <p className="text-sm text-danger-ink">{describeMessagesError(q.error)}</p> : <Spinner />) : (
        <>
          <StatGrid cols={4}>
            <Stat label="Didn't reach the phone" value={v.totals.not_reached.toLocaleString("en-IN")} sub="no push reached a phone and no SMS went" tone={v.totals.not_reached ? "cream" : "mint"} />
            <Stat label="Messages" value={v.totals.messages.toLocaleString("en-IN")} sub="in these dates, kept in Account" />
            <Stat label="Push reached a phone" value={v.totals.pushed.toLocaleString("en-IN")} />
            <Stat label="SMS sent" value={v.totals.sms.toLocaleString("en-IN")} />
          </StatGrid>
          <Card title="By kind">
            {v.by_kind.length ? (
              <Table head={["Kind", "Messages", "Push reached a phone", "SMS sent", "Didn't reach the phone"]}>
                {v.by_kind.map((k) => (
                  <tr key={k.kind} className="border-b border-line-soft last:border-0">
                    <td className="px-2 py-2 font-semibold">{messageKindName(k.kind)}</td>
                    <td className="px-2 py-2">{k.messages}</td>
                    <td className="px-2 py-2">{k.pushed}</td>
                    <td className="px-2 py-2">{k.sms}</td>
                    <td className={`px-2 py-2 ${k.not_reached ? "font-bold text-danger-ink" : ""}`}>{k.not_reached}</td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="No messages in these dates" hint="Every message we send a customer shows here by kind." />}
          </Card>
          <Card title="Didn't reach the phone">
            {v.not_reached.length ? (
              <Table head={["When", "Customer", "Message", "Why", "Store"]}>
                {v.not_reached.map((m) => (
                  <tr key={m.id} className="border-b border-line-soft last:border-0">
                    <td className="px-2 py-2 whitespace-nowrap">{fmtDate(m.at)}</td>
                    <td className="px-2 py-2">{m.customer_name || "Customer"}</td>
                    <td className="px-2 py-2">
                      <span className="block text-xs text-muted">{messageKindName(m.kind)}</span>
                      <span className="font-semibold">{m.title}</span>
                      {m.order_id ? <Link href={`/orders/${m.order_id}`} className="ml-2 text-xs font-bold text-primary-ink">#{m.order_number}</Link> : null}
                    </td>
                    <td className="px-2 py-2 text-sm">{notReachedWhy(m)}</td>
                    <td className="px-2 py-2">{m.store_name ?? "–"}</td>
                  </tr>
                ))}
              </Table>
            ) : <EmptyState compact title="Every message reached a phone" hint="A message shows here when no push reached a phone and no SMS went, or its SMS failed." />}
            <p className="mt-2 text-xs text-muted">
              The customer still has every message in Account &gt; Messages in the app and on the website. Not counted here: customers without the app and
              with no SMS for that message (kept in Messages only), and order updates a customer switched off. Kept {v.settings.keep_days} days
              (<Link href="/settings#messages-in-account" className="font-semibold text-primary-ink">Settings</Link>); {v.kept.toLocaleString("en-IN")} kept now.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}

/** Settings > Customers > Messages in Account: how many days a message stays in Account > Messages. */
export function MessagesKeepCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [...viewKey, "settings"], queryFn: () => api.view(null, null, null), enabled: admin });
  const [days, setDays] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const n = Number(days?.trim());
      if (!Number.isInteger(n) || n < 30 || n > 365) throw new Error("Choose between 30 and 365 days.");
      return api.setKeepDays(n);
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: viewKey }); setDays(null); setError(null); },
    onError: (e) => setError(e instanceof Error && !/BAD_DAYS|FORBIDDEN/.test(e.message) ? e.message : describeMessagesError(e)),
  });
  if (!admin) return null;
  const s = q.data?.settings;
  return (
    <Card title="Messages in Account"
      actions={s && days === null ? <Button size="sm" variant="secondary" onClick={() => setDays(String(s.keep_days))}>Change</Button> : null}>
      {q.isLoading ? <Spinner /> : q.error ? <p className="text-sm text-danger-ink">{describeMessagesError(q.error)}</p> : s ? (
        <div className="space-y-3">
          {days !== null ? (
            <div className="w-48"><Field label="Kept for (days)" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></div>
          ) : (
            <p className="text-sm"><span className="text-muted">Kept for: </span><span className="font-semibold">{s.keep_days} days</span></p>
          )}
          <p className="text-xs text-muted">
            Every message we send a customer (order updates, the business&apos;s 7 pm standing-order message, &ldquo;We&apos;re now open&rdquo;, reminders and admin
            messages) stays in Account &gt; Messages in the app and on the website for this many days, then the nightly job removes it. Deleting an account
            removes its messages at once. What didn&apos;t reach the phone: <Link href="/notifications?view=not_reached" className="font-semibold text-primary-ink">Notifications › Messages in Account</Link>.
          </p>
          {days !== null ? (
            <div className="flex gap-3">
              <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
              <Button variant="ghost" onClick={() => { setDays(null); setError(null); }}>Cancel</Button>
            </div>
          ) : s.updated_by_name ? <p className="text-xs text-muted">Last changed by {s.updated_by_name}{s.updated_at ? `, ${fmtDate(s.updated_at)}` : ""}.</p> : null}
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        </div>
      ) : null}
      <SettingChanges setting="account_messages" />
    </Card>
  );
}
