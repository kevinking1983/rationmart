"use client";

import { describeAdminToolsError, type AdminSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { OptionRow, type OptionScope } from "@/components/option-row";
import { Card, Field, Select, Spinner } from "@/components/ui";
import { qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

type Flag = { [K in keyof AdminSettings]: AdminSettings[K] extends boolean ? K : never }[keyof AdminSettings];
type Option = { key: Exclude<Flag, "simulator_online">; label: string; scope: OptionScope; hint: string };

// Sub-settings, one card each. Every option is a statement answered by a "Yes" tick; the hint says
// what happens ticked and unticked.
const GROUPS: { title: string; hint: string; options: Option[] }[] = [
  {
    title: "Creating orders",
    hint: "Orders you place for a customer (Admin > Create or simulate > Create). A real rider or the shop delivers them; their stock moves like any order.",
    options: [
      { key: "create_notify", label: "Send alerts to the customer, rider and shop", scope: "Every section", hint: "Ticked: they get the usual push alerts for the new order. Unticked: nobody is alerted." },
      { key: "create_skip_confirmation", label: "Skip the shop's stock check", scope: "B2B", hint: "Ticked: the order goes straight to the shop as confirmed. Unticked: the shop checks stock first, as for a buyer's order." },
    ],
  },
  {
    title: "Editing orders",
    hint: "Changes you make to an existing order (Edit on the order's page). The stock register changes only when you say the change comes from a customer service ticket on that order (e.g. a missing item goes back into stock); the form asks each time.",
    options: [
      { key: "edit_notify", label: "Tell the customer and rider when I change the status or rider", scope: "Orders in progress", hint: "For orders not yet delivered. Ticked: they get the usual phone alert (e.g. a new rider is told the order is theirs). Unticked: the change is silent. Edits after delivery or cancellation never alert anyone." },
    ],
  },
  {
    title: "Voiding orders",
    hint: "Voiding removes an order from every screen and report; it can be brought back from Voided orders. Nothing to set: a real delivered order's stock register stays the same (its items were really delivered), and a simulated order's stock lines are removed with it, as if it never happened.",
    options: [],
  },
  {
    title: "Freshness promise",
    hint: "Items in categories with a freshness promise (Admin > Words, plan and freshness) reach customers with at least that many days before expiry, or they get a full refund through support (issue: Close to its expiry date or not fresh). Picking skips batches that would break the promise; if nothing else is left the order still goes and shows in the control room.",
    options: [
      { key: "freshness_promise", label: "Keep the freshness promise", scope: "10 min, 2 day (B2C)", hint: "Ticked: product pages show the promise and picking keeps it. Unticked: the promise is hidden and picking takes the first to expire as usual." },
    ],
  },
  {
    title: "Simulations",
    hint: "Test environment only. Simulated orders look like real orders everywhere. Stock: the sale shows in the stock register and the same quantity is added to the item's latest stock-in line, so the count never changes.",
    options: [
      { key: "sim_notify", label: "Send alerts to the chosen customer and rider", scope: "Every section", hint: "Ticked: their phones get the alerts a real order sends. Unticked: no alerts." },
      { key: "sim_hiccups", label: "Add realistic delays and surprises", scope: "Every section", hint: "Ticked: traffic, a rider waiting at the store, a shop changing a B2B order. Unticked: every step goes smoothly. Times always look real either way." },
    ],
  },
];

export default function SettingsPage() {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  const settings = useQuery({ queryKey: qk.adminSettings, queryFn: tools.settings.get, enabled: admin });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: tools.settings.set,
    onSuccess: (s) => {
      setError(null);
      qc.setQueryData(qk.adminSettings, s);
    },
    onError: (e) => setError(describeAdminToolsError(e)),
  });

  if (!admin) return <p className="text-muted">Only admins can change these settings.</p>;
  const s = settings.data;
  if (!s) return <Spinner />;

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted">
          Where the ticks start on the admin&apos;s order forms. Every form shows the same options, so you can change them for that one action.
          Brackets say which sections an option is for: 10 min, 2 day, B2B, or 10 min and 2 day (B2C).
        </p>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {GROUPS.map((g) => (
        <Card key={g.title} title={g.title}>
          <p className="mb-4 text-xs text-muted">{g.hint}</p>
          <div className={g.options.length ? "space-y-4" : "hidden"}>
            {g.options.map((o, i) => (
              <OptionRow key={o.key} n={i + 1} label={o.label} scope={o.scope} hint={o.hint} checked={!!s[o.key]} disabled={save.isPending} onChange={(v) => save.mutate({ [o.key]: v })} />
            ))}
          </div>
          {g.title === "Simulations" ? (
            <div className="mt-5 space-y-3 border-t border-divider pt-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <Select label={`${g.options.length + 1}) Speed for 10-minute orders (10 min)`} value={s.sim_speed} onChange={(e) => save.mutate({ sim_speed: e.target.value as AdminSettings["sim_speed"] })}>
                  <option value="instant">Instant: finished at once</option>
                  <option value="adjustable">Adjustable: faster than real life</option>
                  <option value="realistic">Realistic: real time</option>
                </Select>
                <Select label={`${g.options.length + 2}) Speed for 2-day and B2B orders (2 day, B2B)`} value={s.sim_speed_scheduled} onChange={(e) => save.mutate({ sim_speed_scheduled: e.target.value as AdminSettings["sim_speed_scheduled"] })}>
                  <option value="instant">Instant: finished at once</option>
                  <option value="adjustable">Adjustable: faster than real life</option>
                </Select>
                <Field label={`${g.options.length + 3}) How many times faster is "Adjustable" (Every section)`} type="number" min={1} max={500} defaultValue={s.sim_factor}
                  onBlur={(e) => Number(e.target.value) !== s.sim_factor && save.mutate({ sim_factor: Math.min(500, Math.max(1, Number(e.target.value) || 10)) })} />
              </div>
              <p className="text-xs text-muted">2-day and B2B orders take hours or days in real life, so they have no real-time option.</p>
              <p className={`text-xs ${s.simulator_online ? "text-success" : "text-muted"}`}>
                {s.simulator_online ? "The ride simulator is running on the test computer." : "The ride simulator is not running here. It starts with the test environment (npm run test-env -- start)."}
              </p>
            </div>
          ) : null}
        </Card>
      ))}
    </div>
  );
}
