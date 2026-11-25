"use client";

import { createAppDownloadApi, describeAppDownloadError, isAppDownloadLink, type AppDownloadSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Checkbox, Field, Spinner, fmtDate } from "./ui";

// "Get the app" on the website (0095): a fixed setting the team controls (not AI). Built once here,
// so Console 2 has it too.

const appDownload = createAppDownloadApi(supabase);
const key = ["app-download-settings"] as const;

/** Settings > App download on the website: on or off and the link; every change logged under the admin. */
export function AppDownloadSettingsCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const s = useQuery({ queryKey: key, queryFn: appDownload.settings, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="App download on the website">
      <p className="mb-3 text-xs text-muted">
        While on, rationmart.in shows a &ldquo;Get the app&rdquo; button in its top bar and, once a week per visitor, a popup: on Android a download
        button with the install steps, on an iPhone &ldquo;iPhone app coming soon&rdquo;, on a computer a QR code. The QR code points to
        rationmart.in/get-app, which counts the scan and passes the phone on to the link. It never opens by itself on checkout, payment or login pages.
        The link is the customer app to download: the test app until launch, then the production app. Phone taps and QR scans are counted in
        Reports &gt; Usage. Changes reach the website within five minutes.
      </p>
      {s.isLoading ? <Spinner /> : s.data ? <AppDownloadForm key={`${s.data.updated_at}`} v={s.data} /> : <p className="text-sm text-danger">{describeAppDownloadError(s.error)}</p>}
    </Card>
  );
}

function AppDownloadForm({ v }: { v: AppDownloadSettings }) {
  const qc = useQueryClient();
  const [on, setOn] = useState(v.is_on);
  const [link, setLink] = useState(v.link ?? "");
  const save = useMutation({ mutationFn: () => appDownload.update(on, link), onSuccess: (s) => qc.setQueryData(key, s) });
  const trimmed = link.trim();
  const linkError = trimmed && !isAppDownloadLink(trimmed) ? "The link must start with https:// and have no spaces." : on && !trimmed ? "Add the download link to switch it on." : null;
  const changed = on !== v.is_on || trimmed !== (v.link ?? "");
  return (
    <div className="space-y-3">
      <Checkbox label="Show “Get the app” on the website" checked={on} onChange={(e) => setOn(e.target.checked)} />
      <Field label="Download link (https)" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://test.rationmart.in/download/ration.apk" inputMode="url" error={linkError} />
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed || !!linkError} onClick={() => save.mutate()}>Save</Button>
        {save.error ? <span className="text-sm text-danger">{describeAppDownloadError(save.error)}</span> : null}
        <span className="text-xs text-muted">{v.is_on ? "On now" : "Off now: nothing shows on the website"}{v.updated_by_name ? ` · last changed by ${v.updated_by_name}, ${fmtDate(v.updated_at)}` : ""}</span>
      </div>
      <SettingChanges setting="app_download" className="" />
    </div>
  );
}

/**
 * Reports > Usage: app downloads from the website in the dates: taps on the download button on an
 * Android phone, scans of the popup's QR code (rationmart.in/get-app, 0101), and the total.
 */
export function AppDownloadsCard({ from, to }: { from: string; to: string }) {
  const q = useQuery({ queryKey: ["app-downloads", from, to], queryFn: () => appDownload.downloads(from, to), enabled: !!from && !!to && from <= to });
  const d = q.data;
  // A database without 0101 answers clicks only: those are the taps.
  const taps = d ? d.taps ?? d.clicks : 0;
  const scans = d?.scans ?? 0;
  return (
    <Card>
      <p className="text-xs text-muted">App downloads from the website</p>
      <p className="text-2xl font-bold">{d ? d.total ?? taps + scans : "—"}</p>
      <p className="text-xs text-muted">
        {d
          ? `${taps} phone tap${taps === 1 ? "" : "s"} · ${scans} QR scan${scans === 1 ? "" : "s"} · taps: ${d.from_popup} when the popup opened by itself, ${d.from_top_bar} after the top bar's button`
          : q.error ? "Could not load" : "Phone taps and QR scans"}
      </p>
    </Card>
  );
}
