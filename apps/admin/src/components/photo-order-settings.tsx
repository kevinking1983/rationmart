"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { describePhotoError, photoCalls } from "@/lib/api";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field, Spinner } from "./ui";

/**
 * Settings > Handwritten lists (photocall build, 0121): when the store tries again after nobody
 * answered the confirmation call. A fixed rule the team controls (not AI); every change is logged.
 */
export function PhotoOrderSettingsCard() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["photo-order-settings"], queryFn: photoCalls.settings });
  const [draft, setDraft] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () => photoCalls.setSettings(Number(draft)),
    onSuccess: (s) => {
      qc.setQueryData(["photo-order-settings"], s);
      setDraft(null);
      setMsg({ ok: true, text: "Saved." });
    },
    onError: (e) => setMsg({ ok: false, text: describePhotoError(e) }),
  });
  return (
    <Card title="Handwritten lists">
      <p className="mb-3 text-xs text-muted">
        The store always calls the customer to confirm a handwritten list before sending the bill. When nobody answers, the list comes back to &ldquo;Call now&rdquo; on Photo orders after this many minutes.
      </p>
      {!settings.data ? <Spinner /> : (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }}>
          <div className="w-64">
            <Field label="No answer: try again after (minutes)" inputMode="numeric" value={draft ?? String(settings.data.retry_minutes)} onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))} />
          </div>
          <Button type="submit" size="sm" loading={save.isPending} disabled={draft === null}>Save</Button>
          {msg ? <span className={`text-sm ${msg.ok ? "text-mint-ink" : "text-danger-ink"}`}>{msg.text}</span> : null}
        </form>
      )}
      <SettingChanges setting="photo_orders" />
    </Card>
  );
}
