"use client";

import type { AdminLogRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { LogEntry } from "@/components/order-admin";
import { Card, Select, Spinner } from "@/components/ui";
import { qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

const ACTIONS: [AdminLogRow["action"] | "", string][] = [
  ["", "Everything"],
  ["create", "Orders created"],
  ["edit", "Edits"],
  ["void", "Voids"],
  ["unvoid", "Brought back"],
  ["simulate", "Simulations"],
  ["simulate_stop", "Simulations stopped"],
  ["void_simulated", "Simulated orders removed"],
];

export default function AdminLogPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [action, setAction] = useState<AdminLogRow["action"] | "">("");
  const log = useQuery({ queryKey: [...qk.adminLog(), action], queryFn: () => tools.log.list({ action: action || undefined, limit: 300 }), enabled: adminUser });
  if (!adminUser) return <p className="text-muted">Only admins see the admin log.</p>;
  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-2xl font-bold">Admin log</h1>
          <p className="text-sm text-muted">Every admin intervention on orders, kept apart from the staff and customer records.</p>
        </div>
        <div className="ml-auto w-56"><Select label="Show" value={action} onChange={(e) => setAction(e.target.value as AdminLogRow["action"] | "")}>{ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></div>
      </div>
      <Card>
        {log.isLoading ? <Spinner /> : log.data?.length ? (
          <ul className="divide-y divide-divider">{log.data.map((r) => <LogEntry key={r.id} row={r} showOrder />)}</ul>
        ) : <p className="text-sm text-muted">Nothing yet.</p>}
      </Card>
    </div>
  );
}
