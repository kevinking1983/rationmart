"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionPeopleTools, hasPeopleTools, useExtension } from "@/extension";
import { ROLE_LABEL, admin, qk } from "@/lib/api";
import { formatInr } from "@ration/shared";

export default function PeoplePage() {
  const qc = useQueryClient();
  const people = useQuery({ queryKey: qk.customers, queryFn: () => admin.people.customers(300) });
  const [filter, setFilter] = useState("");
  // A built-in extension's tools get a column at the end of each row.
  const rowTools = useExtension().on && hasPeopleTools;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.customers });
    void qc.invalidateQueries({ queryKey: qk.riders });
  };
  const all = people.data ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">People</h1><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search name or phone" className="ml-auto h-9 rounded-lg border border-border bg-surface px-3 text-sm" /></div>
      <ExtensionPeopleTools people={all} refresh={refresh} />
      <p className="text-sm text-muted">Riders, store staff and support agents are regular accounts with a role, given and changed only by the company owner. Store staff work only at the locations they are added to (Stores → Staff shows who works where).</p>
      {people.isLoading ? <Spinner /> : (
        <Table head={rowTools ? ["Person", "Phone", "Role", "Wallet", "Joined", ""] : ["Person", "Phone", "Role", "Wallet", "Joined"]}>
          {all.filter((p) => `${p.full_name ?? ""} ${p.phone ?? ""}`.toLowerCase().includes(filter.toLowerCase())).map((p) => (
            <tr key={p.id}>
              <td className="px-3 py-2 font-medium">{p.full_name ?? "—"}</td>
              <td className="px-3 py-2 text-muted">{p.phone}</td>
              <td className="px-3 py-2">
                {p.role === "partner" ? <span>{ROLE_LABEL.partner} <span className="text-xs text-muted">· managed on Stores</span></span> : <span>{ROLE_LABEL[p.role] ?? p.role}</span>}
              </td>
              <td className="px-3 py-2">{formatInr(p.wallet_balance)}</td>
              <td className="px-3 py-2 text-muted">{fmtDate(p.created_at)}</td>
              {rowTools ? <td className="px-3 py-2 text-right"><ExtensionPeopleTools people={all} person={p} refresh={refresh} /></td> : null}
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
