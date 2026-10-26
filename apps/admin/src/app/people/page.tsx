"use client";

import type { AddPersonInput, PersonRole } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ROLE_LABEL, admin, describeError, qk } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

// Roles that can be changed in the list; retailer staff are managed with their shop (Stores).
const ROLES = ["customer", "rider", "store_staff", "support", "admin"] as const;
const ADD_ROLES: PersonRole[] = ["rider", "store_staff", "partner", "support", "customer", "admin"];

const showPhone = (phone: string | null | undefined) => (phone ? `+${phone.slice(0, 2)} ${phone.slice(2)}` : "—");

/** Creates the person's account with a role; in the test environment their login code goes into testers.csv. */
function AddPerson() {
  const qc = useQueryClient();
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const retailers = (stores.data ?? []).filter((s) => s.kind === "retailer");
  const locations = (stores.data ?? []).filter((s) => s.kind !== "retailer");
  const [f, setF] = useState<AddPersonInput>({ phone: "", name: "", role: "rider", member_role: "staff" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async () => {
      const digits = f.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
      if (!/^[6-9]\d{9}$/.test(digits)) throw new Error("INVALID_PHONE");
      if (f.role === "partner" && !retailers.some((s) => s.id === f.store_id)) throw new Error("Choose the retailer this person works for");
      if (f.role === "store_staff" && !locations.some((s) => s.id === f.store_id)) throw new Error("LOCATION_REQUIRED");
      return admin.people.add({ ...f, phone: digits, store_id: f.role === "partner" || f.role === "store_staff" ? f.store_id : undefined });
    },
    onSuccess: (r) => {
      setError(null);
      setDone(
        `${f.name || showPhone(`91${f.phone.replace(/\D/g, "").slice(-10)}`)} added as ${ROLE_LABEL[f.role]}${r.existing ? " (they already had an account)" : ""}. ` +
          (r.fixed_code
            ? "Their login code goes into testers.csv and starts working after you run: npm run test-env -- start. If they are already in testers.csv, they keep their code."
            : "They log in with their number and the code they get by SMS."),
      );
      setF({ phone: "", name: "", role: f.role, member_role: "staff", store_id: f.store_id });
      void qc.invalidateQueries({ queryKey: qk.customers });
      void qc.invalidateQueries({ queryKey: qk.riders });
    },
    onError: (e) => { setDone(null); setError(describeError(e)); },
  });
  return (
    <Card title="Add person">
      <form className="grid gap-3 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <Field label="Mobile number" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d+ ]/g, "") })} placeholder="10-digit mobile" inputMode="numeric" required />
        <Field label="Name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="As they should appear" />
        <Select label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as PersonRole })}>
          {ADD_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
        {f.role === "partner" ? (
          <Select label="Retailer" value={f.store_id ?? ""} onChange={(e) => setF({ ...f, store_id: e.target.value || undefined })}>
            <option value="">Choose the shop…</option>
            {retailers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select>
        ) : f.role === "store_staff" ? (
          <Select label="Location" value={f.store_id ?? ""} onChange={(e) => setF({ ...f, store_id: e.target.value || undefined })}>
            <option value="">Choose the dark store or godown…</option>
            {locations.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select>
        ) : <div />}
        {f.role === "partner" ? (
          <Select label="At the shop" value={f.member_role} onChange={(e) => setF({ ...f, member_role: e.target.value as "owner" | "staff" })}>
            <option value="staff">Staff</option>
            <option value="owner">Owner</option>
          </Select>
        ) : null}
        <div className="flex items-end md:col-span-4"><Button type="submit" loading={add.isPending}>Add person</Button></div>
      </form>
      <p className="mt-3 text-xs text-muted">They log in to the RATION app, website or Business Console with this number and the code. Riders use the delivery app; store staff, support and retailer staff use the Business Console.</p>
      {done ? <p className="mt-2 text-sm text-success">{done}</p> : null}
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </Card>
  );
}

export default function PeoplePage() {
  const qc = useQueryClient();
  const me = useAuth((s) => s.profile);
  const isAdmin = me?.role === "admin";
  const people = useQuery({ queryKey: qk.customers, queryFn: () => admin.people.customers(300) });
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const setRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: (typeof ROLES)[number] }) => admin.people.setRole(id, role),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.customers }); void qc.invalidateQueries({ queryKey: qk.riders }); },
    onError: (e) => setError(describeError(e)),
  });
  const [notice, setNotice] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => admin.people.remove(id),
    onSuccess: (r) => {
      setError(null);
      setNotice(
        (r.deleted ? "Removed." : "Their access was removed; the account stays because orders or other records refer to it.") +
          " They are taken out of testers.csv the next time you run npm run test-env -- start or stop.",
      );
      void qc.invalidateQueries({ queryKey: qk.customers });
      void qc.invalidateQueries({ queryKey: qk.riders });
    },
    onError: (e) => { setNotice(null); setError(describeError(e)); },
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">People</h1><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search name or phone" className="ml-auto h-9 rounded-lg border border-border bg-surface px-3 text-sm" /></div>
      {isAdmin ? <AddPerson /> : null}
      <p className="text-sm text-muted">Riders, store staff and support agents are regular accounts with a role. Only admins can change roles. Store staff work only at the locations they are added to (Stores → Staff).</p>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {notice ? <p className="text-sm text-success">{notice}</p> : null}
      {people.isLoading ? <Spinner /> : (
        <Table head={isAdmin ? ["Person", "Phone", "Role", "Wallet", "Joined", ""] : ["Person", "Phone", "Role", "Wallet", "Joined"]}>
          {(people.data ?? []).filter((p) => `${p.full_name ?? ""} ${p.phone ?? ""}`.toLowerCase().includes(filter.toLowerCase())).map((p) => (
            <tr key={p.id}>
              <td className="px-3 py-2 font-medium">{p.full_name ?? "—"}</td>
              <td className="px-3 py-2 text-muted">{p.phone}</td>
              <td className="px-3 py-2">
                {p.role === "partner" ? <span>{ROLE_LABEL.partner} <span className="text-xs text-muted">· managed on Stores</span></span> : isAdmin ? (
                  <select value={p.role} onChange={(e) => setRole.mutate({ id: p.id, role: e.target.value as (typeof ROLES)[number] })} className="h-8 rounded border border-border bg-surface px-2 text-sm">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
                ) : <span>{ROLE_LABEL[p.role] ?? p.role}</span>}
              </td>
              <td className="px-3 py-2">{formatInr(p.wallet_balance)}</td>
              <td className="px-3 py-2 text-muted">{fmtDate(p.created_at)}</td>
              {isAdmin ? (
                <td className="px-3 py-2 text-right">
                  {p.id !== me?.id ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={remove.isPending && remove.variables === p.id}
                      onClick={() => confirm(`Remove ${p.full_name ?? showPhone(p.phone)}? They lose their role and access, and are taken out of testers.csv.`) && remove.mutate(p.id)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
