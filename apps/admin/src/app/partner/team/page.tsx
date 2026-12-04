"use client";

import { errorMessage } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead } from "@/components/page-head";
import { Badge, Button, Card, Field, Spinner, Table, fmtDate } from "@/components/ui";
import { describeWorkError, partner } from "@/lib/api";
import { useMyShops } from "@/lib/shop";
import { isAdmin, useAuth } from "@/stores/auth";
import { TEST_NUMBERS } from "@/lib/env";

const showPhone = (phone: string | null | undefined) => (phone ? `+${phone.slice(0, 2)} ${phone.slice(2)}` : "—");

/**
 * The shop's owners and staff. Owners add and remove staff; everyone on the team works the shop's
 * orders, listing and stock. Admins working in the shop can take people off it; a shop's owners are
 * added by the company owner.
 */
export default function ShopTeamPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const { shop } = useMyShops();
  const me = useAuth((s) => s.session?.user.id ?? "");
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const storeId = shop?.id ?? "";
  const key = ["shop-team", storeId];
  const team = useQuery({ queryKey: key, queryFn: () => partner.team(storeId), enabled: !!storeId });
  const owner = team.data?.some((m) => m.user_id === me && m.role === "owner") ?? false;
  const [f, setF] = useState({ phone: "", name: "" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => {
      const digits = f.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
      if (!(TEST_NUMBERS ? /^[5-9]\d{9}$/ : /^[6-9]\d{9}$/).test(digits)) throw new Error("INVALID_PHONE");
      if (!f.name.trim()) throw new Error("Enter their name");
      return partner.addTeamMember(storeId, digits, f.name.trim());
    },
    onSuccess: (r) => {
      setError(null);
      setDone(`${f.name.trim()} added. They log in to the RATION Business Console with their number${r.fixed_code ? " (RATION will give them their login code)" : r.sms_off ? ". Login codes by text are not on yet: ask RATION to set up a login code for them" : ""}.`);
      setF({ phone: "", name: "" });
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
      <PageHead crumbs={["Shop"]} title="Team" sub={<>People who run {shop.name} in this console. Everyone here can confirm and pack orders, change the listing, prices and stock, and add delivery partners;
          owners also add and remove staff. Delivery partners are on <Link href="/partner/delivery" className="font-bold text-primary-ink underline">Delivery partners</Link>.</>} />
      {owner ? (
        <Card title="Add a staff member">
          <form className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <Field label="Mobile number" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d+ ]/g, "") })} placeholder="10-digit mobile" inputMode="numeric" />
            <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <Button type="submit" loading={add.isPending}>Add</Button>
          </form>
          {done ? <p className="mt-3 rounded-btn bg-mint px-3 py-2 text-sm font-semibold text-mint-ink">{done}</p> : null}
          {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
        </Card>
      ) : (
        <p className="text-sm text-muted">
          {adminUser ? "The shop's owner adds its staff here; you can take people off the shop. A shop's owners are added by the company owner." : "Only the shop's owner can add or remove staff."}
        </p>
      )}
      {!owner && error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      <Card title="Your team">
        {team.isLoading ? <Spinner /> : team.error ? <p className="text-sm text-danger-ink">{describeWorkError(team.error)}</p> : !team.data?.length ? <EmptyState compact title="Nobody on the team yet" hint="The shop's owner adds staff with the form on this page." /> : (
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
                      <Button size="sm" variant="secondary" loading={remove.isPending && remove.variables === m.user_id} onClick={async () => { if (await ask.confirm({ title: `Remove ${m.profiles?.full_name ?? "this person"} from ${shop.name}?`, body: "They can no longer work in this shop's console.", confirmLabel: "Remove", danger: true })) remove.mutate(m.user_id); }}>Remove</Button>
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
