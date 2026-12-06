"use client";

import { type WelcomeRefusal, type WelcomeRules } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { sourcesApi } from "@/components/customer-sources";
import { useDialog } from "@/components/dialog";
import { EmptyState, Tag } from "@/components/page-head";
import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Field, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { describeSourcesError } from "@ration/api";

// sources build (0190, next-level review point 152): one welcome offer per home, a fixed rule the team controls
// (not AI), built and kept Off. On: a second account at the same home (the same map spot, within the metres set
// here, and the same flat or door) is refused a first-order coupon and the referral reward; each refusal is listed
// on Coupons, where an admin may allow it by hand with a reason (logged under them). A coupon stays one per
// account as before. Off changes nothing. Built once here, so Console 2 has it too.

const err = (e: unknown) => describeSourcesError(e) ?? describeError(e);
const rulesKey = ["welcome-rules"] as const;
const refusalsKey = ["welcome-refusals"] as const;

/** Settings > Customers: the switch and how near counts as the same spot. */
export function WelcomeHomeSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: rulesKey, queryFn: sourcesApi.welcomeRules, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="One welcome offer per home">
      <p className="mb-3 text-xs text-muted">
        Off (the start): nothing changes; a coupon is one per account as before. On: a second account at the same home is refused a new-customer coupon
        (&ldquo;first order only&rdquo;) and the friend&apos;s referral reward, when another account already had one there. The same home is the same map spot
        (within the metres below) and the same flat or door number (the address&apos;s first line, letters and digits only); different flats in one building
        stay apart. The customer sees &ldquo;This welcome offer was already used at this address.&rdquo; and can order without it. Each refusal is listed on{" "}
        <Link href="/coupons#welcome-refusals" className="font-semibold text-primary-ink">Coupons</Link>, where an admin may allow it by hand.
      </p>
      {q.isLoading ? <Spinner /> : q.data ? <RulesForm v={q.data} /> : <p className="text-sm text-danger-ink">{err(q.error)}</p>}
      <SettingChanges setting="welcome_rules" />
    </Card>
  );
}

function RulesForm({ v }: { v: WelcomeRules }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [metres, setMetres] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (rules: Partial<Pick<WelcomeRules, "per_home_on" | "home_metres">>) => sourcesApi.setWelcomeRules(rules),
    onSuccess: (next) => {
      qc.setQueryData(rulesKey, next);
      void qc.invalidateQueries({ queryKey: refusalsKey });
      void qc.invalidateQueries({ queryKey: ["setting-changes"] });
      setMetres(null);
      setError(null);
    },
    onError: (e) => setError(err(e)),
  });
  const flip = async () => {
    const next = !v.per_home_on;
    const yes = next
      ? await ask.confirm({ title: "Switch On one welcome offer per home?", body: "A second account at the same home is refused the new-customer coupon and the referral reward from now on.", confirmLabel: "Switch On" })
      : await ask.confirm({ title: "Switch Off one welcome offer per home?", body: "Every account gets its welcome offer again, wherever it lives.", confirmLabel: "Switch Off" });
    if (yes) save.mutate({ per_home_on: next });
  };
  const saveMetres = () => {
    const m = Number(metres?.trim());
    if (!metres?.trim() || !Number.isInteger(m)) return setError("Enter whole metres, 5 to 200.");
    save.mutate({ home_metres: m });
  };
  return (
    <div className="space-y-3 text-sm">
      <p>
        One welcome offer per home is <b>{v.per_home_on ? "On" : "Off"}</b>
        {v.updated_by_name ? <span className="text-xs text-muted"> · last changed by {v.updated_by_name}, {fmtDate(v.updated_at)}</span> : null}
      </p>
      <Button variant={v.per_home_on ? "secondary" : "primary"} loading={save.isPending && save.variables?.per_home_on !== undefined} onClick={() => void flip()}>{v.per_home_on ? "Switch Off" : "Switch On"}</Button>
      {metres === null ? (
        <p><span className="text-muted">The same spot: within </span><span className="font-semibold">{v.home_metres} m</span>{" "}
          <Button size="sm" variant="ghost" onClick={() => setMetres(String(v.home_metres))}>Change</Button></p>
      ) : (
        <div className="flex items-end gap-2">
          <div className="w-48"><Field label="The same spot: within (m)" inputMode="numeric" value={metres} onChange={(e) => setMetres(e.target.value)} /></div>
          <Button loading={save.isPending} onClick={saveMetres}>Save</Button>
          <Button variant="ghost" onClick={() => { setMetres(null); setError(null); }}>Cancel</Button>
        </div>
      )}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
    </div>
  );
}

const WHY: Record<WelcomeRefusal["why"], string> = {
  home_used: "Another account at this home already had a welcome offer",
  inviter_home: "The friend who invited them lives at the same home",
};

/** Coupons: the welcome offers refused at a home already used, with Allow (a reason, logged under the admin). */
export function WelcomeRefusalsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const ask = useDialog();
  const q = useQuery({ queryKey: refusalsKey, queryFn: sourcesApi.refusals, enabled: admin });
  const allow = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => sourcesApi.allow(id, reason),
    onSuccess: (v) => qc.setQueryData(refusalsKey, v),
  });
  if (!admin) return null;
  const v = q.data;
  if (v && !v.on && !v.refusals.length) return null;
  const allowOne = async (r: WelcomeRefusal) => {
    const reason = await ask.prompt({
      title: r.kind === "coupon" ? `Allow ${r.coupon_code ?? "the coupon"} for ${r.user_name ?? "this customer"}?` : `Pay the referral reward to ${r.other_name ?? "the friend"}?`,
      body: r.kind === "coupon" ? "They can use the coupon on their next order (the order that was refused is not changed)." : "The reward is paid now (or kept owed while the wallet is Off).",
      label: "Why (logged under you)",
      confirmLabel: "Allow",
    });
    if (reason) allow.mutate({ id: r.id, reason });
  };
  return (
    <Card id="welcome-refusals" title="Welcome offers refused at the same home"
      sub={<>One welcome offer per home is <b>{v?.on ? "On" : "Off"}</b> (<Link href="/settings#welcome-per-home" className="font-semibold text-primary-ink">Settings</Link>). A refusal can be allowed by hand, with a reason.</>}>
      {q.isLoading ? <Spinner /> : q.error ? <p className="text-sm text-danger-ink">{err(q.error)}</p> : !v?.refusals.length ? <EmptyState compact title="Nothing refused yet" /> : (
        <Table head={["When", "Customer", "Offer", "Why", "Home", ""]}>
          {v.refusals.map((r) => (
            <tr key={r.id} className="border-b border-line-soft last:border-0">
              <td className="px-2 py-2 text-xs whitespace-nowrap">{fmtDate(r.refused_at)}</td>
              <td className="px-2 py-2"><Link href={`/people/${r.user_id}`} className="font-semibold hover:underline">{r.user_name ?? "A customer"}</Link></td>
              <td className="px-2 py-2">
                {r.kind === "coupon" ? <span className="font-mono font-bold">{r.coupon_code}</span> : <>Referral reward{r.other_name ? <> to {r.other_user_id ? <Link href={`/people/${r.other_user_id}`} className="hover:underline">{r.other_name}</Link> : r.other_name}</> : null}</>}
                {r.order_id ? <span className="block text-xs"><Link href={`/orders/${r.order_id}`} className="hover:underline">#{r.order_number}</Link></span> : null}
              </td>
              <td className="px-2 py-2 text-xs">
                {WHY[r.why]}
                {r.kind === "coupon" && r.other_user_id ? <> (<Link href={`/people/${r.other_user_id}`} className="hover:underline">{r.other_name ?? "the other account"}</Link>)</> : null}
              </td>
              <td className="px-2 py-2 text-xs">{r.home ?? "–"}</td>
              <td className="px-2 py-2 text-right">
                {r.allowed_at ? (
                  <span className="text-xs"><Tag tone="mint">Allowed</Tag><span className="block text-muted">{r.allowed_by_name ?? "An admin"}, {fmtDate(r.allowed_at)}: {r.allow_reason}</span></span>
                ) : <Button size="sm" variant="secondary" loading={allow.isPending && allow.variables?.id === r.id} onClick={() => void allowOne(r)}>Allow</Button>}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {allow.error ? <p className="mt-2 text-sm text-danger-ink">{err(allow.error)}</p> : null}
    </Card>
  );
}
