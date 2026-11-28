"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, Toolbar } from "@/components/page-head";
import { Button, Card, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { ExtensionPeopleTools, hasPeopleTools, useExtension } from "@/extension";
import { ROLE_LABEL, describeError, qk, storeControl } from "@/lib/api";
import { searchPeople } from "@/lib/console-a";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

/** Admins' two-step login: who has an authenticator, and removing a lost one (admins only). */
function TwoStepAdmins() {
  const qc = useQueryClient();
  const ask = useDialog();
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
      {people.isLoading ? <Spinner /> : people.error ? <p className="text-sm text-danger-ink">{describeError(people.error)}</p> : (
        <Table head={["Admin", "Phone", "Authenticator", ""]}>
          {(people.data ?? []).map((p) => (
            <tr key={p.user_id}>
              <td className="px-3 py-2 font-bold">{p.full_name ?? "—"}{p.is_owner ? <span className="ml-1 text-xs text-muted">(owner)</span> : null}</td>
              <td className="px-3 py-2 text-muted">{p.phone}</td>
              <td className="px-3 py-2">{p.has_authenticator ? `Set up${p.since ? ` ${fmtDate(p.since)}` : ""}` : <span className="text-muted">Not set up yet (asked at next login)</span>}</td>
              <td className="px-3 py-2 text-right">
                {p.has_authenticator && p.user_id !== me && !p.is_owner ? (
                  <Button size="sm" variant="secondary" loading={remove.isPending && remove.variables === p.user_id} onClick={() => void ask.confirm({ title: `Remove ${p.full_name ?? p.phone}'s authenticator?`, body: "Only do this if they lost their phone.", confirmLabel: "Remove authenticator", danger: true }).then((yes) => yes && remove.mutate(p.user_id))}>Remove authenticator</Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
      {done ? <p className="mt-2 text-sm text-mint-ink">{done}</p> : null}
    </Card>
  );
}

const PAGE = 50;

/** Everyone with an account, searched in the database; each person opens their page. */
export default function PeoplePage() {
  const qc = useQueryClient();
  // console3 build (p30): the page checks the role itself too (the menu and the database already did).
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(0);
  const people = useQuery({ queryKey: [...qk.customers, applied, role, page], queryFn: () => searchPeople(applied, role || null, PAGE, page * PAGE), placeholderData: keepPreviousData, enabled: adminUser });
  // A built-in extension's tools get a column at the end of each row.
  const rowTools = useExtension().on && hasPeopleTools;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.customers });
    void qc.invalidateQueries({ queryKey: qk.riders });
  };
  const all = people.data ?? [];
  const total = all[0]?.total_count ?? 0;
  if (!adminUser) return <NotForRole crumbs={["People"]} title="People" />;
  // console3 build (p30): the search in its card, the people table first (what the page is for), the
  // two-step card under it.
  return (
    <div className="space-y-4">
      <PageHead crumbs={["People"]} title="People" />
      <form onSubmit={(e) => { e.preventDefault(); setApplied(q.trim()); setPage(0); }}>
        <Toolbar card className="items-center">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or email" aria-label="Search people by name, phone or email" className="h-10 w-full max-w-xs rounded-lg border border-line bg-card px-3 text-sm text-ink outline-none focus:border-primary-ink" />
          <div className="w-44">
            <Select aria-label="Role" value={role} onChange={(e) => { setRole(e.target.value); setPage(0); }}>
              <option value="">Every role</option>
              {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </div>
          <Button size="sm" type="submit">Search</Button>
        </Toolbar>
      </form>
      <ExtensionPeopleTools people={all} refresh={refresh} />
      <p className="text-sm text-muted">Riders, store staff and support agents are regular accounts with a role, given and changed only by the company owner. Store staff work only at the locations they are added to (Stores → Staff shows who works where). Open a person for their profile, orders and tickets.</p>
      {people.error ? <p className="text-sm text-danger-ink">{describeError(people.error)}</p> : null}
      {people.isLoading ? <Spinner /> : !all.length ? <EmptyState title="Nobody matches." hint="Try part of the phone number or name." /> : (
        <Card><Table head={rowTools ? ["Person", "Phone", "Role", "Orders", "Wallet", "Joined", ""] : ["Person", "Phone", "Role", "Orders", "Wallet", "Joined"]}>
          {all.map((p) => (
            <tr key={p.id}>
              <td className="px-3 py-2"><Link href={`/people/${p.id}`} className="font-bold text-primary-ink hover:underline">{p.full_name ?? "No name"}</Link>{p.email ? <span className="block text-xs text-muted">{p.email}</span> : null}</td>
              <td className="px-3 py-2 text-muted">{p.phone}</td>
              <td className="px-3 py-2">
                {p.role === "partner" ? <span>{ROLE_LABEL.partner} <span className="text-xs text-muted">· managed on Stores</span></span> : <span>{ROLE_LABEL[p.role] ?? p.role}</span>}
              </td>
              <td className="px-3 py-2">{p.orders}{p.last_order_at ? <span className="block text-xs text-muted">last {fmtDate(p.last_order_at)}</span> : null}</td>
              <td className="px-3 py-2">{formatInr(p.wallet_balance)}</td>
              <td className="px-3 py-2 text-muted">{fmtDate(p.created_at)}</td>
              {rowTools ? <td className="px-3 py-2 text-right"><ExtensionPeopleTools people={all} person={p} refresh={refresh} /></td> : null}
            </tr>
          ))}
        </Table></Card>
      )}
      {total > PAGE ? (
        <div className="flex items-center gap-3 text-sm">
          <Button size="sm" variant="ghost" disabled={page === 0 || people.isFetching} onClick={() => setPage(page - 1)}>Newer</Button>
          <span className="text-muted">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}</span>
          <Button size="sm" variant="ghost" disabled={(page + 1) * PAGE >= total || people.isFetching} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      ) : null}
      <TwoStepAdmins />
    </div>
  );
}
