"use client";

import { errorMessage } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead } from "@/components/page-head";
import { Button, Card, Field, Spinner, Table, fmtDate } from "@/components/ui";
import { describeError, partner } from "@/lib/api";
import { useMyShops } from "@/lib/shop";
import { isAdmin, useAuth } from "@/stores/auth";
import { TEST_NUMBERS } from "@/lib/env";

const showPhone = (phone: string | null | undefined) => (phone ? `+${phone.slice(0, 2)} ${phone.slice(2)}` : "—");

/**
 * A shop that delivers itself adds its delivery partners here. They install the RATION Delivery
 * app, log in with their number and take only this shop's orders; customers track them live.
 * Admins working in the shop see them and can take them off; the shop's own people add them.
 */
export default function DeliveryPartnersPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const { shop } = useMyShops();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const storeId = shop?.id ?? "";
  const key = ["shop-delivery-partners", storeId];
  const people = useQuery({ queryKey: key, queryFn: () => partner.deliveryPartners(storeId), enabled: !!storeId });
  const [f, setF] = useState({ phone: "", name: "" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => {
      const digits = f.phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
      if (!(TEST_NUMBERS ? /^[5-9]\d{9}$/ : /^[6-9]\d{9}$/).test(digits)) throw new Error("INVALID_PHONE");
      if (!f.name.trim()) throw new Error("Enter their name");
      return partner.addDeliveryPartner(storeId, digits, f.name.trim());
    },
    onSuccess: (r) => {
      setError(null);
      setDone(`${f.name.trim()} added. Ask them to install the RATION Delivery app and log in with their number${r.fixed_code ? " (RATION will give them their login code)" : r.sms_off ? ". Login codes by text are not on yet: ask RATION to set up a login code for them" : ""}.`);
      setF({ phone: "", name: "" });
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => {
      setDone(null);
      setError(/^ALREADY_HAS_ROLE/.test(errorMessage(e)) ? "That number is already used by a RATION rider or staff account, so it cannot be added to your shop." : describeError(e));
    },
  });
  const remove = useMutation({
    mutationFn: (userId: string) => partner.removeDeliveryPartner(storeId, userId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }),
    onError: (e) => setError(describeError(e)),
  });

  if (!shop) return <Spinner />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Shop"]} title="Delivery partners" sub={<>{shop.delivery_mode === "self"
            ? `People who deliver ${shop.name}'s orders. They use the RATION Delivery app, see only your shop's orders once they are ready, and customers can track them live.`
            : "RATION riders deliver your orders. Add your own delivery partners only if you also deliver some orders yourself."}</>} />
      {adminUser ? (
        <p className="text-sm text-muted">The shop&apos;s own people add its delivery partners here; you can take them off.</p>
      ) : (
        <Card title="Add a delivery partner">
          <form className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <Field label="Mobile number" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d+ ]/g, "") })} placeholder="10-digit mobile" inputMode="numeric" />
            <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <Button type="submit" loading={add.isPending}>Add</Button>
          </form>
          {done ? <p className="mt-3 rounded-btn bg-mint px-3 py-2 text-sm font-semibold text-mint-ink">{done}</p> : null}
        </Card>
      )}
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      <Card title="Your delivery partners">
        {people.isLoading ? <Spinner /> : !people.data?.length ? <EmptyState compact title="No delivery partners yet" hint="Add the people who deliver your orders with the form on this page." /> : (
          <Table head={["Name", "Phone", "Added", ""]}>
            {people.data.map((p) => (
              <tr key={p.user_id}>
                <td className="px-3 py-2 font-medium">{p.profiles?.full_name ?? "—"}</td>
                <td className="px-3 py-2 text-muted">{showPhone(p.profiles?.phone)}</td>
                <td className="px-3 py-2 text-muted">{fmtDate(p.created_at)}</td>
                <td className="px-3 py-2 text-right">
                  <Button size="sm" variant="secondary" loading={remove.isPending && remove.variables === p.user_id} onClick={async () => { if (await ask.confirm({ title: `Remove ${p.profiles?.full_name ?? "this delivery partner"}?`, body: "They will no longer get your shop's orders.", confirmLabel: "Remove", danger: true })) remove.mutate(p.user_id); }}>Remove</Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
