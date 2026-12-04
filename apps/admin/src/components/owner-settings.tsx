"use client";

import { describeOwnerSettingsError, isBuildNumber, type AppStatus } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { OptionRow } from "@/components/option-row";
import { Button, Card, Field, Spinner, fmtDate } from "@/components/ui";
import { ownerSettings, qk } from "@/lib/api";
import { SettingChanges } from "./setting-changes";

const APP_LABEL: Record<AppStatus["app"], string> = { customer: "Customer app (RATION)", delivery: "Delivery app (RATION Delivery)" };

/**
 * One app's version settings: below the lowest build it must be updated, below the latest it suggests
 * it. Build numbers (release build, R66): every build says version 0.1.0, but each has its own number.
 */
function AppVersionForm({ status }: { status: AppStatus }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ min_version: status.min_version ?? "", latest_version: status.latest_version ?? "", update_url: status.update_url ?? "", message: status.message ?? "" });
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!isBuildNumber(f.min_version) || !isBuildNumber(f.latest_version)) throw new Error("BAD_VERSION");
      return ownerSettings.setAppStatus({ app: status.app, ...f });
    },
    onSuccess: () => {
      setNote({ text: "Saved. The app checks this when it opens.", ok: true });
      void qc.invalidateQueries({ queryKey: qk.appStatuses });
    },
    onError: (e) => setNote({ text: describeOwnerSettingsError(e), ok: false }),
  });
  const set = (patch: Partial<typeof f>) => {
    setF({ ...f, ...patch });
    setNote(null);
  };
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="text-sm font-medium">{APP_LABEL[status.app]}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lowest build that may be used" placeholder="for example 12" inputMode="numeric" value={f.min_version} onChange={(e) => set({ min_version: e.target.value })} />
        <Field label="Latest build" placeholder="for example 14" inputMode="numeric" value={f.latest_version} onChange={(e) => set({ latest_version: e.target.value })} />
      </div>
      <Field label="Update link" placeholder="https://..." value={f.update_url} onChange={(e) => set({ update_url: e.target.value })} />
      <Field label="Message (optional)" maxLength={300} value={f.message} onChange={(e) => set({ message: e.target.value })} />
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" loading={save.isPending}>Save</Button>
        {note ? <span className={`text-xs ${note.ok ? "text-primary-ink" : "text-danger-ink"}`}>{note.text}</span> : <span className="text-xs text-muted">Last changed {fmtDate(status.updated_at)}</span>}
      </div>
    </form>
  );
}

/** Console 1 > Settings, for the company owner only: customer ordering and the apps' versions. */
export function OwnerSettingsCard() {
  const qc = useQueryClient();
  const ordering = useQuery({ queryKey: qk.ordering, queryFn: ownerSettings.ordering });
  const apps = useQuery({ queryKey: qk.appStatuses, queryFn: ownerSettings.appStatuses });
  const [error, setError] = useState<string | null>(null);
  const setOrdering = useMutation({
    mutationFn: ownerSettings.setOrdering,
    onSuccess: (s) => {
      setError(null);
      qc.setQueryData(qk.ordering, s);
    },
    onError: (e) => setError(describeOwnerSettingsError(e)),
  });

  return (
    <Card title="Owner settings">
      <p className="mb-4 text-xs text-muted">Only you, the company owner, see this card.</p>
      {error ? <p className="mb-3 text-sm text-danger-ink">{error}</p> : null}
      {ordering.data ? (
        <OptionRow
          n={1}
          label="Customers can order"
          scope="Every section"
          hint={`Ticked: stores show online and customers order as usual. Unticked (the launch event): every store shows offline to everyone but you; people browse everything but cannot check out. Last changed ${fmtDate(ordering.data.updated_at)}.`}
          checked={ordering.data.customer_ordering_open}
          disabled={setOrdering.isPending}
          onChange={(v) => setOrdering.mutate(v)}
        />
      ) : (
        <Spinner />
      )}
      <div className="mt-6 space-y-2">
        <p className="text-sm font-semibold">App versions</p>
        <p className="text-xs text-muted">
          Each app checks these when it opens. Below the lowest build it shows &quot;Please update&quot; and cannot be used; below the latest build it shows a notice people can close. Both open the update link. Leave a build empty for no check. The build number is the app&apos;s version code: expo.dev &gt; Builds shows it for each build, and the app shows it on the Please update screen.
        </p>
        {apps.data ? (
          <div className="space-y-6 pt-2">
            {apps.data.map((s) => <AppVersionForm key={`${s.app}:${s.updated_at}`} status={s} />)}
          </div>
        ) : (
          <Spinner />
        )}
      </div>
      <SettingChanges setting="customer_ordering" />
      <SettingChanges setting="app_versions" />
    </Card>
  );
}
