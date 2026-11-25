"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Field, Select, Spinner, Table } from "@/components/ui";
import { describeError } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { useUrlFilters } from "@/lib/url-filters";
import { SETTING_LABEL, changedBy, describeChange, settingChanges, settingLabel, type SettingChange } from "@/lib/settings-log";
import { isAdmin, useAuth } from "@/stores/auth";

const PAGE = 50;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Settings > Settings changes (0101): every change to every setting, newest first, under the admin who
 * made it, with the values before and after. For disputes and for the CA ("who turned cash on
 * delivery off, and when?"). Each settings card shows its own last changes too.
 */
export default function SettingsLogPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [setting, setSetting] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // A card's "All changes to this setting" opens the page on that setting.
  useUrlFilters({ from: setFrom, to: setTo, setting: setSetting });
  const badDates = !!from && !!to && from > to;
  const log = useInfiniteQuery({
    queryKey: ["settings-log", setting, from, to],
    queryFn: ({ pageParam }) => settingChanges({ setting: setting || null, from: from || null, to: to || null, beforeId: pageParam, limit: PAGE }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last[last.length - 1].id),
    enabled: adminUser && !badDates,
  });
  if (!adminUser) return <p className="text-muted">Only admins see the settings changes.</p>;
  const rows: SettingChange[] = log.data?.pages.flat() ?? [];
  const download = () =>
    downloadCsv(`settings-changes${setting ? `-${setting}` : ""}${from ? `-from-${from}` : ""}${to ? `-to-${to}` : ""}.csv`, [
      ["Time (India)", "Setting", "Who", "Phone", "What changed", "Before", "After"],
      ...rows.map((c) => [when(c.at), settingLabel(c.setting), changedBy(c), c.admin_phone ?? "", describeChange(c).join("; "), JSON.stringify(c.before), JSON.stringify(c.after)]),
    ]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Settings changes</h1>
          <p className="text-sm text-muted">Every change to a setting: which, who, the values before and after, and when (India time). &ldquo;System&rdquo; means no one logged in made it, such as an update to the Console.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-end gap-3">
          <div className="w-64">
            <Select label="Setting" value={setting} onChange={(e) => setSetting(e.target.value)}>
              <option value="">All settings</option>
              {Object.entries(SETTING_LABEL).sort((a, b) => a[1].localeCompare(b[1])).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </Select>
          </div>
          <div className="w-40"><Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} error={badDates ? "After From" : null} /></div>
          <Button variant="secondary" disabled={!rows.length} onClick={download}>Download CSV</Button>
        </div>
      </div>
      {log.error ? <p className="text-sm text-danger">{describeError(log.error)}</p> : null}
      {log.isLoading ? <Spinner /> : !rows.length ? <p className="text-sm text-muted">No settings changes{from || to ? " in these days" : " yet"}.</p> : (
        <Table head={["Time", "Setting", "Who", "What changed"]}>
          {rows.map((c) => (
            <tr key={c.id} className="align-top">
              <td className="whitespace-nowrap px-3 py-2">{when(c.at)}</td>
              <td className="px-3 py-2 font-medium">{settingLabel(c.setting)}</td>
              <td className="px-3 py-2">{changedBy(c)}{c.admin_name && c.admin_phone ? <span className="block text-xs text-muted">{c.admin_phone}</span> : null}</td>
              <td className="px-3 py-2">{describeChange(c).map((line, i) => <span key={i} className="block">{line}</span>)}</td>
            </tr>
          ))}
        </Table>
      )}
      {log.hasNextPage ? <Button variant="secondary" loading={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>Show older changes</Button> : null}
    </div>
  );
}
