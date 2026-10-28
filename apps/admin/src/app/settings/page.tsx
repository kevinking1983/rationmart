"use client";

import { describeAdminToolsError, type AdminSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Card, Checkbox, Field, Select, Spinner } from "@/components/ui";
import { qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

type Key = Exclude<keyof AdminSettings, "simulator_online" | "sim_speed" | "sim_factor">;

const GROUPS: { title: string; hint: string; items: [Key, string, string][] }[] = [
  {
    title: "Creating orders",
    hint: "Orders an admin places for a customer (Admin > Create or simulate).",
    items: [["create_notify", "Send the usual alerts", "The shop or store is alerted to the new order, as for any order."]],
  },
  {
    title: "Editing orders",
    hint: "Changes an admin makes to an order, including delivered ones.",
    items: [
      ["edit_update_stock", "Update the stock register", "Changes to items of a delivered order put stock back or take it out, logged in the stock register. Reservations of open orders always follow."],
      ["edit_notify", "Notify the customer and rider", "A changed status or rider sends the usual push notification."],
    ],
  },
  {
    title: "Voiding orders",
    hint: "A voided order leaves every screen and report; it can be brought back from Voided orders.",
    items: [["void_update_stock", "Put a delivered order's items back in the stock register", "Off: the stock register is not touched (open orders always release their reservations)."]],
  },
  {
    title: "Ride simulations",
    hint: "Test environment only. Simulated orders are real orders; a copy of each is kept apart so they can be removed together.",
    items: [
      ["sim_notify", "Send real push notifications", "The chosen customer and rider get the alerts a real order sends."],
      ["sim_skip_stock", "Leave stock and the stock register untouched", "Off: the simulated sale reserves and takes out stock like a real one."],
      ["sim_hiccups", "Realistic hiccups", "Delays, traffic, a rider waiting at the store, a shop changing a B2B order. Every run is different either way."],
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
        <p className="text-sm text-muted">Defaults for the tick boxes on the admin&apos;s order forms. Every form still lets you change them for that one action.</p>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {GROUPS.map((g) => (
        <Card key={g.title} title={g.title}>
          <p className="mb-3 text-xs text-muted">{g.hint}</p>
          <div className="space-y-3">
            {g.items.map(([key, label, help]) => (
              <div key={key}>
                <Checkbox label={label} checked={!!s[key]} disabled={save.isPending} onChange={(e) => save.mutate({ [key]: e.target.checked })} />
                <p className="ml-6 text-xs text-muted">{help}</p>
              </div>
            ))}
          </div>
          {g.title === "Ride simulations" ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Select label="Default speed" value={s.sim_speed} onChange={(e) => save.mutate({ sim_speed: e.target.value as AdminSettings["sim_speed"] })}>
                <option value="instant">Instant: all at once</option>
                <option value="adjustable">Adjustable: faster than real life</option>
                <option value="realistic">Realistic: real time (10-minute orders)</option>
              </Select>
              <Field label="Adjustable speed (times faster)" type="number" min={1} max={500} defaultValue={s.sim_factor}
                onBlur={(e) => Number(e.target.value) !== s.sim_factor && save.mutate({ sim_factor: Math.min(500, Math.max(1, Number(e.target.value) || 10)) })} />
              <p className={`text-xs sm:col-span-2 ${s.simulator_online ? "text-success" : "text-muted"}`}>
                {s.simulator_online ? "The ride simulator is running on the test computer." : "The ride simulator is not running here. It starts with the test environment (npm run test-env -- start)."}
              </p>
            </div>
          ) : null}
        </Card>
      ))}
    </div>
  );
}
