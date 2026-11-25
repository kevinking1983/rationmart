"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { changedBy, describeChange, settingChanges } from "@/lib/settings-log";
import { isAdmin, useAuth } from "@/stores/auth";

import { fmtDate } from "./ui";

// Under each settings card: its last changes, each under the admin who made it (0101). Read only when
// opened, so a page of settings cards does not load every log at once. Built once here, so Console 2
// has it too.

export const settingChangesKey = (setting: string) => ["setting-changes", setting] as const;

export function SettingChanges({ setting, className = "mt-4" }: { setting: string; className?: string }) {
  const admin = isAdmin(useAuth((s) => s.profile));
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: settingChangesKey(setting), queryFn: () => settingChanges({ setting, limit: 5 }), enabled: admin && open });
  if (!admin) return null;
  return (
    <details className={`text-xs ${className}`} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-muted hover:text-ink">Last changes</summary>
      {q.isLoading ? <p className="mt-1 text-muted">Loading…</p> : q.error ? <p className="mt-1 text-danger">Could not load the changes.</p> : (
        <div className="mt-1 space-y-1.5">
          {q.data?.length ? (
            <ul className="space-y-1.5">
              {q.data.map((c) => (
                <li key={c.id}>
                  <span className="text-muted">{fmtDate(c.at)} · {changedBy(c)}</span>
                  {describeChange(c).map((line, i) => <span key={i} className="block pl-3">{line}</span>)}
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">No changes logged yet.</p>}
          <Link href={`/settings/log?setting=${encodeURIComponent(setting)}`} className="font-semibold text-primary hover:underline">All changes to this setting</Link>
        </div>
      )}
    </details>
  );
}
