"use client";

import type { StockLevelItem } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { AiBadge, Button, Card, Checkbox, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { admin, controls, describeControlError, qk } from "@/lib/api";
import { useUrlFilters } from "@/lib/url-filters";
import { isAdmin, useAuth } from "@/stores/auth";

const BASIS: Record<StockLevelItem["basis"], string> = {
  forecast: "Forecast (AI)",
  average: "Last 28 days' sales",
  default: "No sales yet",
};

/** One item's own level: blank goes back to the worked-out level. */
function OwnLevel({ storeId, item }: { storeId: string; item: StockLevelItem }) {
  const qc = useQueryClient();
  const [v, setV] = useState(item.override === null ? "" : String(item.override));
  const save = useMutation({
    mutationFn: () => controls.stockLevels.setOwn(storeId, item.product_id, v.trim() === "" ? null : Number(v)),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["stock-levels"] }); void qc.invalidateQueries({ queryKey: ["console-alerts"] }); },
  });
  const changed = (v.trim() === "" ? null : Number(v)) !== item.override;
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} placeholder="auto" className="h-8 w-20 rounded border border-line px-2 text-sm" inputMode="numeric" aria-label={`Own level for ${item.name}`} />
      {changed ? <Button size="sm" variant="secondary" type="submit" loading={save.isPending}>Save</Button> : null}
      {save.error ? <span className="text-xs text-danger-ink">{describeControlError(save.error)}</span> : null}
    </form>
  );
}

/**
 * Inventory > Low-stock levels (0087): each item's level at a dark store or godown, from the
 * forecast (N days of sales plus the supplier's lead time), with an admin's own level per item.
 * Loose items are shown once, as their basin, in base units. The forecast serves; nothing is ordered.
 */
export default function StockLevelsPage() {
  const qc = useQueryClient();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });
  const locations = useMemo(() => (stores.data ?? []).filter((s) => s.kind === "dark_store" || s.kind === "godown"), [stores.data]);
  const [picked, setPicked] = useState("");
  // needs build (0178): "Needs you today" opens the store with the most items low (the list shows only those by default).
  useUrlFilters({ store: setPicked });
  const storeId = locations.some((l) => l.id === picked) ? picked : locations[0]?.id ?? "";
  const [query, setQuery] = useState("");
  const [lowOnly, setLowOnly] = useState(true);
  const levels = useQuery({
    queryKey: ["stock-levels", storeId, query, lowOnly],
    queryFn: () => controls.stockLevels.list(storeId, { query, lowOnly }),
    enabled: adminUser && !!storeId,
  });
  const refresh = useMutation({
    mutationFn: () => controls.stockLevels.refresh(storeId),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["stock-levels"] }); void qc.invalidateQueries({ queryKey: ["console-alerts"] }); },
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Low-stock levels" />;
  const d = levels.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main", { label: "Inventory", href: "/inventory" }]} title="Low-stock levels" sub={<p>
        When an item&apos;s stock falls to its level, the store and admins get an alert on the Dashboard. The level is the sales expected over {d ? d.settings.cover_days : "N"} days plus the supplier&apos;s lead time
        ({d?.forecast_on ? "from the demand forecast" : "the demand forecast is off: from the last 28 days' sales"}). Loose items work from their basin, in grams, millilitres or pieces, with its leeway on top.
        N and the alerts are in <Link href="/settings#low-stock-levels" className="font-semibold text-primary-ink">Settings</Link>. Type your own level to replace an item&apos;s; clear it to go back.
      </p>} />
      <Toolbar className="justify-end">
        <div className="w-56"><Select label="Location" value={storeId} onChange={(e) => setPicked(e.target.value)}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}</Select></div>
        <div className="w-48"><Field label="Find an item" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name" /></div>
        <div className="flex h-10 items-center"><Checkbox label="Only at or below the level" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /></div>
        <Button variant="secondary" loading={refresh.isPending} onClick={() => refresh.mutate()}>Work out now</Button>
      </Toolbar>
      {levels.error ? <p className="text-sm text-danger-ink">{describeControlError(levels.error)}</p> : null}
      {refresh.error ? <p className="text-sm text-danger-ink">{describeControlError(refresh.error)}</p> : null}
      {levels.isLoading ? <Spinner /> : d ? (
        <Card title={`${d.items.length} items${d.computed_at ? ` · worked out ${fmtDate(d.computed_at)}` : ""}`}>
          {d.items.length ? (
            <Table head={["Item", "Stock now", "Level", "Worked out", "From", "Your own level"]}>
              {d.items.map((i) => (
                <tr key={i.product_id} className={i.low ? "bg-danger-tint" : ""}>
                  <td className="px-3 py-2">{i.name} <span className="text-muted">{i.unit_label}</span>{i.item_code ? <span className="block text-xs text-muted">{i.item_code}</span> : null}</td>
                  <td className="px-3 py-2 font-semibold">{i.free}</td>
                  <td className="px-3 py-2">{i.effective}{i.override !== null ? <span className="block text-xs text-muted">your own</span> : null}</td>
                  <td className="px-3 py-2 text-xs">
                    {i.level}{i.daily !== null ? ` (about ${i.daily} a day × ${i.cover_days} + ${i.lead_days} days${i.leeway ? ` + ${i.leeway} leeway` : ""})` : i.leeway ? ` (incl. ${i.leeway} leeway)` : ""}
                  </td>
                  <td className="px-3 py-2 text-xs">{i.basis === "forecast" ? <span className="inline-flex items-center gap-1"><AiBadge />{BASIS[i.basis]}</span> : BASIS[i.basis]}</td>
                  <td className="px-3 py-2"><OwnLevel key={`${i.product_id}:${i.override}`} storeId={storeId} item={i} /></td>
                </tr>
              ))}
            </Table>
          ) : lowOnly ? <EmptyState title="Nothing is at or below its level here" hint={<>Untick &ldquo;Only at or below the level&rdquo; to see every item.</>} /> : <EmptyState title="No items yet" hint={<>Press Work out now to work out the levels for this location.</>} />}
        </Card>
      ) : null}
    </div>
  );
}
