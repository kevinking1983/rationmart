"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { describeServerError, notThereYet, saveServerSettings, serverStatus, serverStatusKey, type ServerStatus } from "@/lib/cloud-server";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Checkbox, Field, Spinner, fmtDate } from "./ui";

// Production on the cloud server (0115). Built once here, so Console 2 has it too.
// * Settings > Cloud server: the fixed laptop rule (not AI: the team switches it) that hides the
//   customers' AI buttons while the owner's laptop's AI does not answer, and the days before the
//   backup warning.
// * The backup warning: on every page for admins while the owner's PC has not copied a backup for
//   that many days, or (runner build, 0164) while no backup was made for the hours setting: a nightly
//   backup that fails, on the cloud server or on the PC.

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 2) return "just now";
  if (min < 120) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
};

/** The warning strips for admins: no backup made for the warning hours; the owner's PC has not copied one for the warning days. */
export function BackupCopyBanner() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: serverStatusKey, queryFn: serverStatus, enabled: admin, refetchInterval: 10 * 60_000, retry: (n, e) => !notThereYet(e) && n < 2 });
  const b = q.data?.backups;
  if (!admin || !b) return null;
  if (b.made_warn)
    return (
      <p className="border-b border-gold bg-cream px-4 py-1.5 text-xs" role="alert">
        <b>Backups:</b> no backup has been made for {b.made_warn_hours} hours or more
        {b.last_made_at ? <> (last one {fmtDate(b.last_made_at)})</> : null}: the nightly backup is failing. Make one now (npm run prod -- backup) and see
        what it says. <Link href="/settings#cloud-server" className="font-semibold underline">Cloud server</Link>
      </p>
    );
  if (!b.warn) return null;
  return (
    <p className="border-b border-gold bg-cream px-4 py-1.5 text-xs" role="alert">
      <b>Backups:</b> the owner&apos;s PC has not copied a backup for {b.warn_days} days or more
      {b.last_copied_at ? <> (last copy {fmtDate(b.last_copied_at)}, of {b.last_copied_name})</> : <> (no copy yet)</>}. Turn the PC on with Tailscale
      running; its task &ldquo;RationMart backup copy&rdquo; copies every hour. <Link href="/settings#cloud-server" className="font-semibold underline">Cloud server</Link>
    </p>
  );
}

/** Settings > Cloud server. */
export function CloudServerSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: serverStatusKey, queryFn: serverStatus, enabled: admin, refetchInterval: 60_000, retry: (n, e) => !notThereYet(e) && n < 2 });
  if (!admin || (q.error && notThereYet(q.error))) return null;
  return (
    <div id="cloud-server">
      <Card title="Cloud server">
        <p className="mb-3 text-xs text-muted">
          Production runs on an always-on cloud server. Its AI runs on the owner&apos;s laptop and reaches it over Tailscale; every night&apos;s backup
          is copied to the owner&apos;s PC whenever the PC is on. These are fixed rules the team controls, not AI.
        </p>
        {q.isLoading ? <Spinner /> : q.data ? <CloudServerForm key={JSON.stringify(q.data.settings)} s={q.data} /> : <p className="text-sm text-danger-ink">Could not load the cloud server&apos;s status.</p>}
      </Card>
    </div>
  );
}

function CloudServerForm({ s }: { s: ServerStatus }) {
  const qc = useQueryClient();
  const [rule, setRule] = useState(s.settings.laptop_ai_rule);
  const [features, setFeatures] = useState<string[]>(s.settings.laptop_ai_features);
  const [days, setDays] = useState(String(s.settings.backup_copy_warn_days));
  // runner build (0164): absent on a database without it, then not sent.
  const hasHours = s.settings.backup_made_warn_hours !== undefined;
  const [hours, setHours] = useState(String(s.settings.backup_made_warn_hours ?? 36));
  const save = useMutation({
    mutationFn: () =>
      saveServerSettings({ laptop_ai_rule: rule, laptop_ai_features: features, backup_copy_warn_days: Number(days), ...(hasHours ? { backup_made_warn_hours: Number(hours) } : {}) }),
    onSuccess: (next) => qc.setQueryData(serverStatusKey, next),
  });
  const n = Number(days);
  const daysError = !Number.isInteger(n) || n < 1 || n > 30 ? "1 to 30 days." : null;
  const h = Number(hours);
  const hoursError = hasHours && (!Number.isInteger(h) || (h !== 0 && (h < 25 || h > 168))) ? "25 to 168 hours, or 0 for no warning." : null;
  const changed =
    rule !== s.settings.laptop_ai_rule ||
    n !== s.settings.backup_copy_warn_days ||
    (hasHours && h !== s.settings.backup_made_warn_hours) ||
    [...features].sort().join() !== [...s.settings.laptop_ai_features].sort().join();
  const ai = s.laptop_ai;
  const b = s.backups;
  const toggle = (key: string, on: boolean) => setFeatures(on ? [...new Set([...features, key])] : features.filter((f) => f !== key));
  const nameOf = (key: string) => s.customer_features.find((f) => f.key === key)?.name ?? key;

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">AI on the owner&apos;s laptop</h3>
        <p className="text-sm">
          {!ai.checked ? (
            <span className="text-muted">Not checked here (the check runs on the cloud server every 3 minutes).</span>
          ) : ai.up ? (
            <span className="text-mint-ink">The laptop&apos;s AI answers</span>
          ) : (
            <span className="text-danger-ink">The laptop&apos;s AI does not answer</span>
          )}
          {ai.checked ? <span className="text-muted"> · checked {ago(ai.checked_at)}{ai.changed_at ? ` · since ${fmtDate(ai.changed_at)}` : ""}</span> : null}
        </p>
        {ai.hidden.length ? <p className="text-xs text-danger-ink">Hidden from customers now: {ai.hidden.map(nameOf).join(", ")}.</p> : null}
        <Checkbox label="Hide these AI buttons for customers while the laptop's AI does not answer" checked={rule} onChange={(e) => setRule(e.target.checked)} />
        <div className="grid gap-1 pl-6 sm:grid-cols-2">
          {s.customer_features.map((f) => (
            <Checkbox key={f.key} label={`${f.name}${f.mode === "off" ? " (switched off)" : ""}`} checked={features.includes(f.key)} disabled={!rule} onChange={(e) => toggle(f.key, e.target.checked)} />
          ))}
        </div>
        <p className="text-xs text-muted">
          One check without an answer is not enough (a Wi-Fi blip): the buttons hide after two in a row and show again at the first answer. A feature whose
          provider list (AI features) also has a paid provider set up on the server keeps working and is not hidden.
          {ai.other_providers.length ? ` Set up on the server: ${ai.other_providers.join(", ")}.` : ""}
        </p>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Backups on the owner&apos;s PC</h3>
        <p className="text-sm">
          Last backup made: {b.last_made_at ? `${fmtDate(b.last_made_at)} (${b.last_made_name})` : "none recorded yet"}
          <br />
          Last copied to the PC: {b.last_copied_at ? `${fmtDate(b.last_copied_at)}, ${b.last_copied_name}${b.copied_to ? ` to ${b.copied_to}` : ""}` : "never"}
          {b.warn ? <span className="text-danger-ink"> · not copied for {b.warn_days} days or more</span> : null}
          {b.made_warn ? <span className="text-danger-ink"> · no backup made for {b.made_warn_hours} hours or more</span> : null}
        </p>
        {!b.expects_copies ? <p className="text-xs text-muted">Backups made on the laptop do not wait for a copy: the warning starts once production runs on the cloud server.</p> : null}
        <Field label="Warn when the PC has not copied a backup for (days)" value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" error={daysError} className="max-w-xs" />
        {hasHours ? (
          <>
            <Field
              label="Warn when no backup was made for (hours, 0 for no warning)"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              inputMode="numeric"
              error={hoursError}
              className="max-w-xs"
            />
            <p className="text-xs text-muted">A backup is made every night, so 36 hours means one was missed. This warning shows on the laptop too.</p>
          </>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed || !!daysError || !!hoursError} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describeServerError(save.error)}</span> : null}
      </div>
      <SettingChanges setting="cloud_server" className="" />
    </div>
  );
}
