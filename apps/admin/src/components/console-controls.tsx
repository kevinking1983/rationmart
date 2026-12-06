"use client";

import type { ConsoleAlert, LoginCodeSettings, PaymentSettings, StockLevelSettings, SupportRulesPatch, WalletCreditSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { CashAlerts } from "@/components/cash";
import { CloseDayAlerts } from "@/components/close-day";
import { StoreOpsAlerts } from "@/components/store-ops";
// signals build (0181).
import { SpeedSignalAlerts } from "@/components/speed-signals";
// leftovers build (0185): the catalogue pages' late refresh, as an alert.
import { CatalogPurgeAlerts } from "@/components/speed";
import { Button, Card, Checkbox, Field, Spinner, fmtDate, rupees, toPaise } from "@/components/ui";
import { controls, describeControlError, supportApi, walletCreditLimits } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { SettingChanges } from "./setting-changes";

// Console controls (0087). Fixed settings the team sets here (not AI) and the Console's alerts.

const ckey = {
  alerts: (storeId: string | null) => ["console-alerts", storeId ?? "all"] as const,
  payments: ["payment-settings"] as const,
  loginCodes: (days: number) => ["login-codes", days] as const,
  supportSettings: ["support-settings-controls"] as const,
};

/** Dashboard > Alerts: low stock (the store's staff and admins), login codes and payments (admins). */
export function AlertsCard({ storeId }: { storeId: string | null }) {
  const qc = useQueryClient();
  const profile = useAuth((s) => s.profile);
  const allowed = profile?.role === "admin" || profile?.role === "store_staff";
  const alerts = useQuery({ queryKey: ckey.alerts(storeId), queryFn: () => controls.alerts.open(storeId), refetchInterval: 60_000, enabled: allowed });
  const seen = useMutation({ mutationFn: controls.alerts.seen, onSuccess: () => void qc.invalidateQueries({ queryKey: ["console-alerts"] }) });
  if (!allowed || !alerts.data?.length) return null;
  const stock = alerts.data.filter((a) => a.kind === "low_stock");
  const codes = alerts.data.filter((a) => a.kind === "login_codes");
  const money = alerts.data.filter((a) => a.kind === "extra_payment");
  return (
    <Card title={`Alerts (${alerts.data.length})`} actions={isAdmin(profile) ? <Link href="/inventory/levels" className="text-sm font-semibold text-primary-ink">Low-stock levels</Link> : null}>
      <div className="space-y-3 text-sm">
        {codes.map((a) => <LoginCodeAlert key={a.id} a={a} onSeen={() => seen.mutate(a.id)} busy={seen.isPending} />)}
        {money.map((a) => <PaymentAlert key={a.id} a={a} onSeen={() => seen.mutate(a.id)} busy={seen.isPending} />)}
        <StoreOpsAlerts alerts={alerts.data} onSeen={(id) => seen.mutate(id)} busy={seen.isPending} />
        {/* cash build (0171): rider and store cash alerts (admins). */}
        <CashAlerts alerts={alerts.data} onSeen={(id) => seen.mutate(id)} busy={seen.isPending} />
        {/* closeday build (0187): stores not closed for the day by the time in Settings (admins; quiet, no ring). */}
        <CloseDayAlerts alerts={alerts.data} onSeen={(id) => seen.mutate(id)} busy={seen.isPending} />
        {/* signals build (0181): a speed signal over its trigger line (admins). */}
        <SpeedSignalAlerts alerts={alerts.data} onSeen={(id) => seen.mutate(id)} busy={seen.isPending} />
        {/* leftovers build (0185): catalogue pages not cleared at Cloudflare (admins). */}
        <CatalogPurgeAlerts alerts={alerts.data} onSeen={(id) => seen.mutate(id)} busy={seen.isPending} />
        {stock.length ? (
          <div>
            <p className="mb-1 text-xs text-muted">Items at or below their low-stock level (worked out from expected sales over the next few days and the supplier&apos;s lead time). Each closes by itself once stock is back above it.</p>
            <ul className="max-h-80 divide-y divide-line-soft overflow-y-auto rounded-lg border border-line">
              {stock.map((a) => (
                <li key={a.id} className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${a.seen_at ? "opacity-60" : ""}`}>
                  <span className="min-w-0 flex-1 truncate"><b>{a.name}</b> <span className="text-muted">{a.unit_label}</span>{storeId ? null : <span className="text-muted"> · {a.store_code}</span>}</span>
                  <span className={a.free !== null && a.free <= 0 ? "font-semibold text-danger-ink" : ""}>{a.free ?? "—"} left · level {a.level ?? "—"}</span>
                  {a.seen_at ? <span className="text-xs text-muted">seen</span> : <Button size="sm" variant="ghost" loading={seen.isPending && seen.variables === a.id} onClick={() => seen.mutate(a.id)}>Seen</Button>}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {seen.error ? <p className="text-xs text-danger-ink">{describeControlError(seen.error)}</p> : null}
      </div>
    </Card>
  );
}

const WHY: Record<string, string> = {
  ceiling: "Login codes reached the ceiling: more customers were asked to wait.",
  half: "Login codes reached about half the hourly ceiling.",
  unusual: "Login codes are far above the usual rate for this hour.",
};

function LoginCodeAlert({ a, onSeen, busy }: { a: ConsoleAlert; onSeen: () => void; busy: boolean }) {
  const d = a.details as { why?: string; last_hour?: number; ceiling?: number; usual?: number | null };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-tint p-2">
      <span className="min-w-0 flex-1">
        <b>{WHY[d.why ?? ""] ?? "Login codes need a look."}</b> {d.last_hour ?? 0} in the last hour, ceiling {d.ceiling ?? "—"}{d.usual ? `, usually about ${d.usual}` : ""} ({fmtDate(a.updated_at)}).{" "}
        <Link href="/reports/login-codes" className="font-semibold text-primary-ink">Login codes</Link>
      </span>
      <Button size="sm" variant="ghost" loading={busy} onClick={onSeen}>Seen</Button>
    </div>
  );
}

// build pay (0160): money that came in and that we could not use. Refunds go back by themselves
// (the payments worker); money for an order this system does not have waits for a person.
const PAY_WHY: Record<string, (ref: string) => string> = {
  order_short: (ref) => `Order ${ref} was paid less than it costs. Nothing was placed; the money goes back in full and the order still waits for its payment.`,
  morning_twice: (ref) => `Morning booking ${ref} was paid twice. The second payment goes back in full.`,
  morning_amount: (ref) => `Morning booking ${ref} was paid with another amount. It goes back in full; the booking still waits for its payment.`,
  dues_extra: (ref) => `Dues for order ${ref} were paid more than once. What was extra goes back.`,
  no_order: (ref) => `A payment came in for an order this system does not have${ref ? ` (${ref})` : ""}. Nothing goes back by itself: check it in the gateway's dashboard, then refund it there or make the order again.`,
  refund_failed: (ref) => `Money back for ${ref || "an extra payment"} failed after several tries. Refund it in the gateway's dashboard.`,
  // rvmoney (0167): a refund paid by transfer that the gateway then paid too.
  refund_twice: (ref) => `A refund on order ${ref} was paid by transfer and then went through at the gateway too: the customer got it twice. Check with them before anything else goes back.`,
};

function PaymentAlert({ a, onSeen, busy }: { a: ConsoleAlert; onSeen: () => void; busy: boolean }) {
  const d = a.details as { what?: string; ref?: string | null; paid?: number; refund?: number };
  const why = PAY_WHY[d.what ?? ""]?.(d.ref ?? "") ?? "A payment needs a look.";
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-tint p-2">
      <span className="min-w-0 flex-1">
        <b>{why}</b> {d.what === "refund_twice" ? "Refund" : "Paid"} ₹{rupees(d.paid ?? 0)}{d.refund ? `, going back ₹${rupees(d.refund)}` : ""} ({fmtDate(a.opened_at)}).
      </span>
      <Button size="sm" variant="ghost" loading={busy} onClick={onSeen}>Seen</Button>
    </div>
  );
}

function NumberRow({ label, value, onChange, hint, unit }: { label: string; value: string; onChange: (v: string) => void; hint?: string; unit?: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[16rem_8rem_1fr] sm:items-center">
      <span className="text-sm">{label}</span>
      <Field aria-label={label} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder={unit} />
      {hint ? <span className="text-xs text-muted">{hint}</span> : <span />}
    </div>
  );
}

/** Settings > Payment options: what checkout offers (the build no longer decides). */
export function PaymentOptionsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ckey.payments, queryFn: controls.payments.settings });
  const save = useMutation({
    mutationFn: (patch: Partial<Omit<PaymentSettings, "updated_at">>) => controls.payments.update(patch),
    onSuccess: (v) => qc.setQueryData(ckey.payments, v),
  });
  const v = s.data;
  return (
    <Card title="Payment options">
      <p className="mb-3 text-xs text-muted">What the website and the apps offer at checkout (10 min and 2 day). Online payment also needs a payment gateway&apos;s keys on the server; B2B orders are paid after the shop confirms them. Changes reach checkout within a minute.</p>
      {!v ? <Spinner /> : (
        <div className="space-y-2">
          <Checkbox label="Online payment" checked={v.online_on} disabled={save.isPending} onChange={(e) => save.mutate({ online_on: e.target.checked })} />
          <div className="ml-6 flex flex-wrap gap-4">
            <Checkbox label="UPI" checked={v.upi_on} disabled={save.isPending || !v.online_on} onChange={(e) => save.mutate({ upi_on: e.target.checked })} />
            <Checkbox label="Cards" checked={v.card_on} disabled={save.isPending || !v.online_on} onChange={(e) => save.mutate({ card_on: e.target.checked })} />
            <Checkbox label="Netbanking" checked={v.netbanking_on} disabled={save.isPending || !v.online_on} onChange={(e) => save.mutate({ netbanking_on: e.target.checked })} />
          </div>
          <Checkbox label="Cash on delivery" checked={v.cod_on} disabled={save.isPending} onChange={(e) => save.mutate({ cod_on: e.target.checked })} />
          <p className="text-xs text-muted">The RATION wallet is offered while Settings &gt; Wallet is On. <Link href="/reports/payments" className="font-bold text-primary-ink">Payment figures ›</Link></p>
        </div>
      )}
      {save.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(save.error)}</p> : null}
      <SettingChanges setting="payment_options" />
    </Card>
  );
}

/** Settings > Low-stock levels: N days, the level without sales, alerts on. */
export function StockLevelSettingsCard() {
  // Without a location the levels answer carries only the settings.
  const s = useQuery({ queryKey: ["stock-level-settings"], queryFn: async () => (await controls.stockLevels.list(null)).settings });
  return (
    <Card title="Low-stock levels">
      <p className="mb-3 text-xs text-muted">Each item&apos;s low-stock level per dark store and godown: the sales expected over N days plus the supplier&apos;s lead time (from the demand forecast when it is on, otherwise the last 28 days&apos; sales). Loose items work from their basin, plus its leeway. Worked out every night; an admin can set an item&apos;s own level on <Link href="/inventory/levels" className="font-bold text-primary-ink">Low-stock levels</Link>. The store and admins see an alert when an item falls to its level.</p>
      {!s.data ? <Spinner /> : <StockLevelSettingsForm key={s.data.updated_at} initial={s.data} />}
      <SettingChanges setting="stock_levels" />
    </Card>
  );
}

function StockLevelSettingsForm({ initial }: { initial: StockLevelSettings }) {
  const qc = useQueryClient();
  const [cover, setCover] = useState(String(initial.cover_days));
  const [def, setDef] = useState(String(initial.default_level));
  const save = useMutation({
    mutationFn: (patch: { cover_days?: number; default_level?: number; alerts_on?: boolean }) => controls.stockLevels.settings(patch),
    onSuccess: (v) => { qc.setQueryData(["stock-level-settings"], v); void qc.invalidateQueries({ queryKey: ["stock-levels"] }); },
  });
  return (
    <div className="space-y-2">
      <NumberRow label="N: days of sales a level covers" value={cover} onChange={setCover} hint="plus the supplier's lead time (2 days when none is set); 0 to 30" />
      <NumberRow label="Level for items with no sales yet" value={def} onChange={setDef} hint="units (the old fixed number was 5)" />
      <Checkbox label="Alert the store and admins" checked={initial.alerts_on} disabled={save.isPending} onChange={(e) => save.mutate({ alerts_on: e.target.checked })} />
      {/* console3 build (p30): Save only once a number changed, like the other cards. */}
      <Button size="sm" loading={save.isPending} disabled={cover === String(initial.cover_days) && def === String(initial.default_level)} onClick={() => save.mutate({ cover_days: Number(cover), default_level: Number(def) })}>Save</Button>
      {save.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(save.error)}</p> : null}
    </div>
  );
}

/** Settings > Login codes: the hourly ceiling and when admins are alerted. */
export function LoginCodesCard() {
  const s = useQuery({ queryKey: ckey.loginCodes(1), queryFn: () => controls.loginCodes.get(1) });
  return (
    <Card title="Login codes">
      <p className="mb-3 text-xs text-muted">Every login code is a paid SMS. The ceiling is for all customers together in an hour; each number also gets at most 3 codes in 10 minutes and 10 a day. <Link href="/reports/login-codes" className="font-bold text-primary-ink">Codes per hour ›</Link></p>
      {!s.data ? <Spinner /> : <LoginCodesForm key={s.data.settings.updated_at} initial={s.data.settings} />}
      <SettingChanges setting="login_codes" />
    </Card>
  );
}

function LoginCodesForm({ initial }: { initial: LoginCodeSettings }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ per_hour: String(initial.per_hour), alert_share: String(Math.round(initial.alert_share * 100)), alert_times_usual: String(initial.alert_times_usual) });
  const save = useMutation({
    mutationFn: (patch: Partial<Pick<LoginCodeSettings, "per_hour" | "alert_share" | "alert_times_usual">>) => controls.loginCodes.update(patch),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["login-codes"] }),
  });
  return (
    <div className="space-y-2">
      <NumberRow label="Ceiling: codes an hour" value={f.per_hour} onChange={(v) => setF({ ...f, per_hour: v })} hint="10 to 3000" />
      <NumberRow label="Alert at this share of the ceiling" value={f.alert_share} onChange={(v) => setF({ ...f, alert_share: v })} hint="%, 10 to 100" />
      <NumberRow label="Or at this many times the usual rate" value={f.alert_times_usual} onChange={(v) => setF({ ...f, alert_times_usual: v })} hint="usual: the same hour's average over the last 14 days" />
      {/* console3 build (p30): Save only once a number changed, like the other cards. */}
      <Button size="sm" loading={save.isPending} disabled={f.per_hour === String(initial.per_hour) && f.alert_share === String(Math.round(initial.alert_share * 100)) && f.alert_times_usual === String(initial.alert_times_usual)} onClick={() => save.mutate({ per_hour: Number(f.per_hour), alert_share: Number(f.alert_share) / 100, alert_times_usual: Number(f.alert_times_usual) })}>Save</Button>
      {save.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(save.error)}</p> : null}
    </div>
  );
}

/** Settings > Wallet credit: the most one credit can be, and when a second yes is needed. */
export function WalletCreditCard() {
  // The fields show the saved limits, from their own read (hunt-console, 0135; it was the wallet
  // lookup on the admin's own number, which came back empty for an admin without a phone profile).
  const s = useQuery({ queryKey: ["wallet-credit-settings"], queryFn: walletCreditLimits });
  // Kept here, not in the form: a save reloads the limits and the form starts again from them.
  const [saved, setSaved] = useState<WalletCreditSettings | null>(null);
  return (
    <Card title="Wallet credit by admins">
      <p className="mb-3 text-xs text-muted">Credit given by an admin on <Link href="/people/wallet" className="font-bold text-primary-ink">Wallet credit</Link> (goodwill, a correction): it always needs a reason and is recorded under the admin. None while Settings › Wallet is Off. Starting values: at most ₹2,000 at a time, a second yes above ₹500.</p>
      {s.isLoading ? <Spinner /> : s.error ? <p className="text-sm text-danger-ink">{describeControlError(s.error)}</p> : <WalletCreditForm key={s.data ? `${s.data.max_credit}/${s.data.confirm_above}` : "none"} initial={s.data ?? null} onSaved={setSaved} />}
      {saved ? <p className="mt-2 text-xs text-mint-ink">Saved: at most ₹{rupees(saved.max_credit)}, confirm above ₹{rupees(saved.confirm_above)}.</p> : null}
      <SettingChanges setting="wallet_credit" />
    </Card>
  );
}

function WalletCreditForm({ initial, onSaved }: { initial: WalletCreditSettings | null; onSaved: (v: WalletCreditSettings) => void }) {
  const qc = useQueryClient();
  const [max, setMax] = useState(initial ? rupees(initial.max_credit).replace(/\.00$/, "") : "");
  const [confirm, setConfirm] = useState(initial ? rupees(initial.confirm_above).replace(/\.00$/, "") : "");
  const save = useMutation({
    mutationFn: () => controls.wallet.settings(toPaise(max), toPaise(confirm)),
    onSuccess: (v) => { onSaved(v); void qc.invalidateQueries({ queryKey: ["wallet-credit-settings"] }); },
  });
  const changed = !initial || toPaise(max) !== initial.max_credit || toPaise(confirm) !== initial.confirm_above;
  return (
    <div className="space-y-2">
      <NumberRow label="At most, in one credit" value={max} onChange={setMax} unit="₹" />
      <NumberRow label="Ask to confirm above" value={confirm} onChange={setConfirm} unit="₹" />
      <Button size="sm" loading={save.isPending} disabled={!max || !confirm || !changed} onClick={() => save.mutate()}>Save</Button>
      {save.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(save.error)}</p> : null}
    </div>
  );
}

/** Settings > Missing-item refunds: when an agent's claim goes back to an admin. */
export function MissingItemsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ckey.supportSettings, queryFn: supportApi.settings });
  const limit = s.data ? `₹${rupees(s.data.approval_above)}` : "₹200";
  return (
    <Card title="Missing-item refunds">
      <p className="mb-3 text-xs text-muted">Agents settle missing-item refunds alone within their limit of {limit} a ticket when the ticket has a photo of what arrived. A customer with frequent missing-item claims goes back to an admin&apos;s approval.</p>
      {!s.data ? <Spinner /> : <MissingItemsForm key={`${s.data.missing_claims}/${s.data.missing_claims_days}`} claims0={s.data.missing_claims ?? 3} days0={s.data.missing_claims_days ?? 30} onSaved={() => void qc.invalidateQueries({ queryKey: ckey.supportSettings })} />}
      <SettingChanges setting="support" />
    </Card>
  );
}

function MissingItemsForm({ claims0, days0, onSaved }: { claims0: number; days0: number; onSaved: () => void }) {
  const [claims, setClaims] = useState(String(claims0));
  const [days, setDays] = useState(String(days0));
  const save = useMutation({ mutationFn: () => controls.missingItemRules(Number(claims), Number(days)), onSuccess: onSaved });
  return (
    <>
      <div className="space-y-2">
        <NumberRow label="Claims that need an admin" value={claims} onChange={setClaims} hint="this many missing-item claims (this one included) ..." />
        <NumberRow label="... within these days" value={days} onChange={setDays} />
        <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </div>
      {save.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(save.error)}</p> : null}
    </>
  );
}

/**
 * console build (r4, 0165): Settings > Support limits: what support may pay alone and how fast it
 * answers (support_settings, fixed rules the team sets; logged as "Support rules"). The defaults are
 * the owner's: refunds above ₹200 a ticket and every whole-order refund go to an admin, goodwill up
 * to ₹50 an order, 3 claims in 30 days go to an admin, first reply within 15 minutes, sorted within 24 hours.
 */
export function SupportLimitsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ckey.supportSettings, queryFn: supportApi.settings });
  return (
    <Card title="Support limits">
      <p className="mb-3 text-xs text-muted">What an agent may pay alone before an admin approves, and the reply times the help desk works to. Customers see the first reply time on their help request.</p>
      {!s.data ? <Spinner /> : (
        <SupportLimitsForm
          key={JSON.stringify([s.data.approval_above, s.data.goodwill_limit, s.data.approve_full_order, s.data.repeat_claims, s.data.repeat_claims_days, s.data.first_response_minutes, s.data.resolution_hours])}
          v={{
            approval_above: s.data.approval_above, goodwill_limit: s.data.goodwill_limit ?? 5000, approve_full_order: s.data.approve_full_order,
            repeat_claims: s.data.repeat_claims, repeat_claims_days: s.data.repeat_claims_days, first_response_minutes: s.data.first_response_minutes, resolution_hours: s.data.resolution_hours,
          }}
          onSaved={() => void qc.invalidateQueries({ queryKey: ckey.supportSettings })}
        />
      )}
      <SettingChanges setting="support" />
    </Card>
  );
}

type SupportLimits = Required<SupportRulesPatch>;

function SupportLimitsForm({ v, onSaved }: { v: SupportLimits; onSaved: () => void }) {
  const [ticket, setTicket] = useState(rupees(v.approval_above));
  const [goodwill, setGoodwill] = useState(rupees(v.goodwill_limit));
  const [whole, setWhole] = useState(v.approve_full_order);
  const [claims, setClaims] = useState(String(v.repeat_claims));
  const [claimDays, setClaimDays] = useState(String(v.repeat_claims_days));
  const [firstReply, setFirstReply] = useState(String(v.first_response_minutes));
  const [resolution, setResolution] = useState(String(v.resolution_hours));
  const save = useMutation({
    mutationFn: () => controls.supportRules({
      approval_above: toPaise(ticket), goodwill_limit: toPaise(goodwill), approve_full_order: whole,
      repeat_claims: Number(claims), repeat_claims_days: Number(claimDays), first_response_minutes: Number(firstReply), resolution_hours: Number(resolution),
    }),
    onSuccess: onSaved,
  });
  return (
    <>
      <div className="space-y-2">
        <NumberRow label="Refunds an agent pays alone, a ticket" value={ticket} onChange={setTicket} unit="₹" hint="above it, an admin approves" />
        <NumberRow label="Goodwill an agent pays alone, an order" value={goodwill} onChange={setGoodwill} unit="₹" hint="money not for items; 0: always an admin" />
        <Checkbox label="A whole-order refund always needs an admin" checked={whole} onChange={(e) => setWhole(e.target.checked)} />
        <NumberRow label="Claims that need an admin" value={claims} onChange={setClaims} hint="this many claims by one customer ..." />
        <NumberRow label="... within these days" value={claimDays} onChange={setClaimDays} />
        <NumberRow label="First reply within (minutes)" value={firstReply} onChange={setFirstReply} hint="the help desk's countdown; customers see it" />
        <NumberRow label="Sorted within (hours)" value={resolution} onChange={setResolution} hint="the help desk marks tickets open longer" />
        <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </div>
      {save.error ? <p className="mt-2 text-sm text-danger-ink">{describeControlError(save.error)}</p> : save.isSuccess ? <p className="mt-2 text-sm text-mint-ink">Saved.</p> : null}
    </>
  );
}
