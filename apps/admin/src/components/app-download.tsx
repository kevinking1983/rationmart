"use client";

import { createAppDownloadApi, describeAppDownloadError, isAppDownloadLink, type AppDownloadSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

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
        button with the install steps, on an iPhone &ldquo;iPhone app coming soon&rdquo;, on a computer a QR code of the link. It never opens by itself on
        checkout, payment or login pages. The link is the customer app to download: the test app until launch, then the production app. Download clicks
        are counted in Reports &gt; Usage. Changes reach the website within five minutes.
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
      {v.log.length ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">Changes ({v.log.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {v.log.map((l, i) => (
              <li key={`${l.at}-${i}`}>
                {fmtDate(l.at)} · {l.admin_name ?? l.admin_phone ?? "an admin"}: {l.after?.is_on ? "on" : "off"}{l.after?.link !== l.before?.link ? `, link ${l.after?.link ?? "removed"}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** Reports > Usage: download button clicks on the website in the dates. */
export function AppDownloadsCard({ from, to }: { from: string; to: string }) {
  const q = useQuery({ queryKey: ["app-downloads", from, to], queryFn: () => appDownload.downloads(from, to), enabled: !!from && !!to && from <= to });
  const d = q.data;
  return (
    <Card>
      <p className="text-xs text-muted">App downloads from the website</p>
      <p className="text-2xl font-bold">{d ? d.clicks : "—"}</p>
      <p className="text-xs text-muted">{d ? `${d.visits} visits · ${d.from_popup} when the popup opened by itself · ${d.from_top_bar} after the top bar's button` : q.error ? "Could not load" : "Download button taps on Android"}</p>
    </Card>
  );
}
