"use client";

import { describeDeletionError, type AccountDeletionRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { SettingChanges, settingChangesKey } from "@/components/setting-changes";
import { useDialog } from "@/components/dialog";
import { FilterNote } from "@/components/filter-note";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { accounts } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

const STATUS_LABEL: Record<AccountDeletionRow["status"], string> = { waiting: "Waiting", done: "Deleted", cancelled: "Kept (cancelled)" };
const STATUS_TONE: Record<AccountDeletionRow["status"], string> = { waiting: "pending", done: "closed", cancelled: "resolved" };
const SOURCE_LABEL: Record<AccountDeletionRow["source"], string> = { app: "Customer app", website: "Website", rider_app: "Delivery app", support: "Support (filed for them)" };
const WAITING_LABEL: Record<string, string> = { open_orders: "an order on its way", refunds: "a refund being paid", dues: "dues still to pay" };
const ERASED_LABEL: Record<string, string> = {
  addresses: "addresses", carts: "cart", customer_preferences: "preferences", customer_product_prefs: "item choices", customer_pairings: "pairings",
  stock_alerts: "stock alerts", ration_plans: "monthly plan", product_reviews: "reviews", push_tokens: "phones", area_waitlist: "area waitlist",
  waitlist: "waitlist", idempotency_keys: "checkout keys", analytics_events: "shopping history events",
  photo_requests: "photo orders", order_addresses: "order addresses", support_messages: "help messages", ai_texts: "AI request texts",
  // familycart build (0122): leaving the family cart takes the person's lines and invite links with it.
  household_members: "family cart",
  // money build (0161): the person's notes on AI answers, and the gateway's payment records (UPI ID).
  ai_reports: "AI report notes", payment_records: "payment gateway records",
};

const summaryText = (s: AccountDeletionRow["summary"]) => {
  if (!s) return "";
  const erased = Object.entries(s.erased ?? {}).map(([k, n]) => `${n} ${ERASED_LABEL[k] ?? k.replace(/_/g, " ")}`).join(", ");
  const kept = s.kept ?? {};
  return `Erased: ${erased || "nothing else"}. Kept: ${kept.orders ?? 0} orders, ${kept.wallet_entries ?? 0} wallet entries${kept.dues ? `, ${kept.dues} dues` : ""}${kept.help_requests ? `, ${kept.help_requests} help requests` : ""}.${s.login_removed ? "" : " The login could not be removed here: remove it in Supabase Studio > Authentication."}`;
};

/**
 * Account deletions (0112): customers' and delivery partners' requests. Customers' accounts are
 * emptied by the hourly job after the grace days, once nothing is open; a delivery partner's by an
 * admin here, after their last pay. Support files a request for someone who asked by phone or e-mail.
 */
export default function AccountDeletionsPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const ask = useDialog();
  const [status, setStatus] = useState<AccountDeletionRow["status"] | "">("waiting");
  // needs build (0178): "Needs you today" opens this with only the deletions past their date (the hourly job is two
  // hours late, or something is still open) and the delivery partners' that an admin deletes.
  const [lateOnly, setLateOnly] = useState(false);
  useUrlFilters({ view: (v) => { if (v === "late") { setStatus("waiting"); setLateOnly(true); } } });
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [days, setDays] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["account-deletions", status], queryFn: () => accounts.list(status || null, 300), enabled: adminUser });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["account-deletions"] });
  const run = (fn: () => Promise<unknown>, done: string) => {
    setError(null);
    setMsg(null);
    return fn().then(() => { setMsg(done); refresh(); }, (e) => setError(describeDeletionError(e)));
  };
  const file = useMutation({ mutationFn: () => run(() => accounts.fileFor(phone, reason), "Request filed. The person can still keep the account until the date shown.").then(() => { setPhone(""); setReason(""); }) });
  const saveDays = useMutation({
    mutationFn: () => run(() => accounts.setGraceDays(Number(days)), "Saved."),
    onSuccess: () => { setDays(null); void qc.invalidateQueries({ queryKey: settingChangesKey("account_deletion") }); },
  });
  const act = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: "erase" | "cancel" }) =>
      kind === "erase" ? run(() => accounts.eraseNow(id), "The account is deleted.") : run(() => accounts.adminCancel(id), "The request is cancelled; the account stays."),
  });

  if (!adminUser) return <NotForRole crumbs={[{ label: "People", href: "/people" }]} title="Account deletions" />;
  const data = list.data;
  const late = (r: AccountDeletionRow) => r.status === "waiting" && (!r.erase_after || new Date(r.erase_after).getTime() < list.dataUpdatedAt - 2 * 3600_000);
  const requests = (data?.requests ?? []).filter((r) => !lateOnly || late(r));
  return (
    <div className="space-y-4">
      <PageHead crumbs={[{ label: "People", href: "/people" }]} title="Account deletions" sub={<>
          Customers ask in the app, on the website (rationmart.in/account/delete) or through support. Their account is deleted after the grace days, once no order or refund is
          open. Deleted: name, phone, e-mail, addresses, cart, saved choices, shopping history, reviews and their words in help requests. Kept: orders, bills, payments,
          refunds, wallet entries and dues, under &quot;Deleted customer&quot;. Delivery partners&apos; accounts are closed here by an admin after their last pay (pay and cash records kept).
      </>} />
      {msg ? <p className="text-sm text-mint-ink">{msg}</p> : null}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Grace days">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Days between the request and the deletion (1-30)" inputMode="numeric" value={days ?? String(data?.grace_days ?? "")}
              onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />
            <Button loading={saveDays.isPending} disabled={days === null || !days} onClick={() => saveDays.mutate()}>Save</Button>
          </div>
          <p className="mt-2 text-xs text-muted">New requests use the new number; waiting ones keep their date.</p>
          <SettingChanges setting="account_deletion" />
        </Card>
        <Card title="File a request for someone">
          <p className="mb-2 text-xs text-muted">Only after checking it is them (they called from the number, or wrote from the e-mail on the account).</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Their phone number" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
            <Field label="How they asked (optional)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Called support on 26 Nov" />
          </div>
          <Button className="mt-2" variant="secondary" loading={file.isPending} disabled={phone.replace(/\D/g, "").length < 10} onClick={() => file.mutate()}>File the request</Button>
        </Card>
      </div>
      {lateOnly ? <FilterNote onClear={() => setLateOnly(false)}>deletions past their date, or waiting for an admin to delete them.</FilterNote> : null}
      <Card title="Requests" actions={
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as AccountDeletionRow["status"] | "")}>
          <option value="waiting">Waiting{data ? ` (${data.counts.waiting})` : ""}</option>
          <option value="done">Deleted{data ? ` (${data.counts.done})` : ""}</option>
          <option value="cancelled">Kept (cancelled){data ? ` (${data.counts.cancelled})` : ""}</option>
          <option value="">All</option>
        </Select>
      }>
        {list.isLoading ? <Spinner /> : list.error ? <p className="text-sm text-danger-ink">{describeDeletionError(list.error)}</p> : !requests.length ? <EmptyState compact title="No requests here" /> : (
          <Table head={["Asked", "Who", "From", "Status", "Deleted on", "Notes", ""]}>
            {requests.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 text-xs">{fmtDate(r.requested_at)}</td>
                <td className="px-3 py-2">
                  <span className="block font-bold">{r.name ?? "No name"}</span>
                  <span className="text-xs text-muted">{r.kind === "rider" ? "Delivery partner" : "Customer"}{r.phone ? ` · ${r.phone}` : ""}</span>
                </td>
                <td className="px-3 py-2 text-xs">{SOURCE_LABEL[r.source]}{r.filed_by_staff && r.requested_by_name ? ` by ${r.requested_by_name}` : ""}</td>
                <td className="px-3 py-2"><Badge value={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status]} /></td>
                <td className="px-3 py-2 text-xs">
                  {r.status === "done" && r.done_at ? `${fmtDate(r.done_at)} · ${r.done_by_name ?? "the hourly job"}`
                    : r.status === "cancelled" && r.cancelled_at ? `Kept ${fmtDate(r.cancelled_at)}${r.cancelled_by_name ? ` by ${r.cancelled_by_name}` : ""}`
                    : r.erase_after ? `${fmtDate(r.erase_after)}${r.waiting_for ? `, after ${WAITING_LABEL[r.waiting_for] ?? r.waiting_for}` : ""}`
                    : `An admin deletes it${r.waiting_for ? ` after ${WAITING_LABEL[r.waiting_for] ?? r.waiting_for}` : ""}`}
                </td>
                <td className="max-w-md px-3 py-2 text-xs">{r.reason ? <span className="block">&quot;{r.reason}&quot;</span> : null}<span className="text-muted">{summaryText(r.summary)}</span></td>
                <td className="px-3 py-2">
                  {r.status === "waiting" ? (
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="danger" disabled={act.isPending || !!r.waiting_for}
                        onClick={() => void ask.confirm({ title: `Delete ${r.name ?? "this account"} now?`, body: "This cannot be undone.", confirmLabel: "Delete now", danger: true }).then((yes) => yes && act.mutate({ id: r.id, kind: "erase" }))}>Delete now</Button>
                      <Button size="sm" variant="ghost" disabled={act.isPending} onClick={() => act.mutate({ id: r.id, kind: "cancel" })}>Cancel request</Button>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
