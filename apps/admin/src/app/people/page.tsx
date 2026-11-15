"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionPeopleTools, hasPeopleTools, useExtension } from "@/extension";
import { ROLE_LABEL, admin, describeError, qk, storeControl } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/** Admins' two-step login: who has an authenticator, and removing a lost one (admins only). */
function TwoStepAdmins() {
  const qc = useQueryClient();
  const me = useAuth((s) => s.session?.user.id);
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const people = useQuery({ queryKey: ["two-step-people"], queryFn: storeControl.twoStepPeople, enabled: adminUser });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (userId: string) => storeControl.removeTwoStep(userId),
    onSuccess: () => { setError(null); setDone("Removed. They set up a new authenticator at their next login."); void qc.invalidateQueries({ queryKey: ["two-step-people"] }); },
    onError: (e) => {
      setDone(null);
      const m = describeError(e);
      setError(m === "You cannot remove yourself." ? "Another admin has to remove your authenticator." : m === "That is the company owner's account: only the owner can change it." ? "The owner's authenticator is removed on the database (see the owner's steps)." : m);
    },
  });
  if (!adminUser) return null;
  return (
    <Card title="Two-step login (admins and the accountant)">
      <p className="mb-3 text-sm text-muted">Every admin logs in with the phone code and then a code from an authenticator app. If an admin loses their phone, remove their authenticator here; they set up a new one at their next login.</p>
      {people.isLoading ? <Spinner /> : people.error ? <p className="text-sm text-danger">{describeError(people.error)}</p> : (
        <Table head={["Admin", "Phone", "Authenticator", ""]}>
          {(people.data ?? []).map((p) => (
            <tr key={p.user_id}>
              <td className="px-3 py-2 font-medium">{p.full_name ?? "—"}{p.is_owner ? <span className="ml-1 text-xs text-muted">(owner)</span> : null}</td>
              <td className="px-3 py-2 text-muted">{p.phone}</td>
              <td className="px-3 py-2">{p.has_authenticator ? `Set up${p.since ? ` ${fmtDate(p.since)}` : ""}` : <span className="text-muted">Not set up yet (asked at next login)</span>}</td>
              <td className="px-3 py-2 text-right">
                {p.has_authenticator && p.user_id !== me && !p.is_owner ? (
                  <Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === p.user_id} onClick={() => confirm(`Remove ${p.full_name ?? p.phone}'s authenticator? Only do this if they lost their phone.`) && remove.mutate(p.user_id)}>Remove authenticator</Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
      {done ? <p className="mt-2 text-sm text-success">{done}</p> : null}
    </Card>
  );
}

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
      <TwoStepAdmins />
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
