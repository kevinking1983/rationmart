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
  // console3 build (p30): the mockups' footer of every settings card: a line above, "Last changes" as a
  // small toggle and "All changes to this setting" beside it (it used to show only once opened).
  return (
    <div className={`border-t border-line-soft pt-3 text-xs ${className}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="cursor-pointer rounded-md bg-sunken px-2 py-1 font-bold text-primary-ink hover:bg-mint">
          Last changes <span aria-hidden>{open ? "▴" : "▾"}</span>
        </button>
        <Link href={`/settings/log?setting=${encodeURIComponent(setting)}`} className="font-bold text-primary-ink hover:underline">All changes to this setting ›</Link>
      </div>
      {!open ? null : q.isLoading ? <p className="mt-2 text-muted">Loading…</p> : q.error ? <p className="mt-2 text-danger-ink">Could not load the changes.</p> : (
        <div className="mt-2">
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
        </div>
      )}
    </div>
  );
}
