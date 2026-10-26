"use client";

import { errorMessage } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Badge, Button, Card, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { describeWorkError, partner } from "@/lib/api";
import { useMyShops } from "@/lib/shop";
import { isAdmin, useAuth } from "@/stores/auth";

const showPhone = (phone: string | null | undefined) => (phone ? `+${phone.slice(0, 2)} ${phone.slice(2)}` : "—");

/**
 * The shop's owners and staff. Owners add and remove staff; everyone on the team works the shop's
 * orders, listing and stock. Admins can add owners too.
 */
export default function ShopTeamPage() {
  const qc = useQueryClient();
  const { shop } = useMyShops();
  const me = useAuth((s) => s.session?.user.id ?? "");
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const storeId = shop?.id ?? "";
  const key = ["shop-team", storeId];
  const team = useQuery({ queryKey: key, queryFn: () => partner.team(storeId), enabled: !!storeId });
  const owner = adminUser || team.data?.some((m) => m.user_id === me && m.role === "owner");
  const [f, setF] = useState({ phone: "", name: "", role: "staff" as "owner" | "staff" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => {
      const digits = f.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
      if (!/^[6-9]\d{9}$/.test(digits)) throw new Error("INVALID_PHONE");
      if (!f.name.trim()) throw new Error("Enter their name");
      return partner.addTeamMember(storeId, digits, f.name.trim(), adminUser ? f.role : "staff");
    },
    onSuccess: (r) => {
      setError(null);
      setDone(`${f.name.trim()} added. They log in to the RATION Business Console with their number${r.fixed_code ? " (RATION will give them their login code)" : ""}.`);
      setF({ phone: "", name: "", role: "staff" });
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => {
      setDone(null);
      setError(/ALREADY_HAS_ROLE/.test(errorMessage(e)) ? "That number is already used by a RATION rider, staff or support account, so it cannot be added to your shop." : describeWorkError(e));
    },
  });
  const remove = useMutation({
    mutationFn: (userId: string) => partner.removeTeamMember(storeId, userId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }),
    onError: (e) => setError(describeWorkError(e)),
  });

  if (!shop) return <Spinner />;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Team</h1>
        <p className="text-sm text-muted">
          People who run {shop.name} in this console. Everyone here can confirm and pack orders, change the listing, prices and stock, and add delivery partners;
          owners also add and remove staff. Delivery partners are on <Link href="/partner/delivery" className="text-primary">Delivery partners</Link>.
        </p>
      </div>
      {owner ? (
        <Card title={adminUser ? "Add an owner or staff member" : "Add a staff member"}>
          <form className={`grid gap-3 md:items-end ${adminUser ? "md:grid-cols-[1fr_1fr_12rem_auto]" : "md:grid-cols-[1fr_1fr_auto]"}`} onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <Field label="Mobile number" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d+ ]/g, "") })} placeholder="10-digit mobile" inputMode="numeric" />
            <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            {adminUser ? (
              <Select label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as "owner" | "staff" })}>
                <option value="staff">Staff</option>
                <option value="owner">Owner</option>
              </Select>
            ) : null}
            <Button type="submit" loading={add.isPending}>Add</Button>
          </form>
          {done ? <p className="mt-2 text-sm text-success">{done}</p> : null}
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
        </Card>
      ) : (
        <p className="text-sm text-muted">Only the shop&apos;s owner can add or remove staff.</p>
      )}
      <Card title="Your team">
        {team.isLoading ? <Spinner /> : team.error ? <p className="text-sm text-danger">{describeWorkError(team.error)}</p> : !team.data?.length ? <p className="text-sm text-muted">Nobody yet.</p> : (
          <Table head={["Name", "Phone", "Role", "Added", ""]}>
            {team.data.map((m) => {
              const canRemove = adminUser || (owner && m.role === "staff" && m.user_id !== me);
              return (
                <tr key={m.user_id}>
                  <td className="px-3 py-2 font-medium">{m.profiles?.full_name ?? "—"}{m.user_id === me ? <span className="text-xs text-muted"> · you</span> : null}</td>
                  <td className="px-3 py-2 text-muted">{showPhone(m.profiles?.phone)}</td>
                  <td className="px-3 py-2"><Badge value={m.role === "owner" ? "approved" : "pending"} label={m.role === "owner" ? "Owner" : "Staff"} /></td>
                  <td className="px-3 py-2 text-muted">{fmtDate(m.created_at)}</td>
                  <td className="px-3 py-2 text-right">
                    {canRemove ? (
                      <Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === m.user_id} onClick={() => confirm(`Remove ${m.profiles?.full_name ?? "this person"} from ${shop.name}?`) && remove.mutate(m.user_id)}>Remove</Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </div>
  );
}
