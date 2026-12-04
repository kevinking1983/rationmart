"use client";

import { hoursLabel, type PartnerStore, type ShopSettings } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { PageHead } from "@/components/page-head";
import { ShopTaxInvoiceCard } from "@/components/tax-invoice";
import { Button, Card, Checkbox, Field, Select, Spinner, rupees, toPaise } from "@/components/ui";
import { describeWorkError, partner, qk } from "@/lib/api";
import { useMyShops } from "@/lib/shop";
import { isAdmin, useAuth } from "@/stores/auth";

const showPhone = (phone: string | null) => (phone ? phone.replace(/^91(?=\d{10}$)/, "") : "");

function SettingsForm({ shop }: { shop: PartnerStore }) {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  // A shop RATION closed opens again only through an admin (Stores > Open now).
  const lockedByRation = !shop.is_open && shop.closed_by !== "shop" && !admin;
  const [f, setF] = useState({
    is_open: shop.is_open,
    min_order: rupees(shop.min_order_amount),
    phone: showPhone(shop.contact_phone),
    gstin: shop.gstin ?? "",
    order_mode: shop.order_mode,
    confirm_hours: String(Math.round((shop.confirm_minutes / 60) * 10) / 10),
    delivery_mode: shop.delivery_mode,
  });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const save = useMutation({
    mutationFn: () => {
      const min = toPaise(f.min_order);
      if (!(min >= 0) || Number.isNaN(min)) throw new Error("Enter the minimum order in rupees (0 for none)");
      if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(f.gstin.trim().toUpperCase())) throw new Error("Enter your shop's 15-character GSTIN (for example 29ABCDE1234F1Z5). B2B orders need it");
      const settings: ShopSettings = { ...(lockedByRation ? {} : { is_open: f.is_open }), min_order_amount: min, contact_phone: f.phone.trim() || null, gstin: f.gstin.trim().toUpperCase() };
      if (admin) {
        const minutes = Math.round(Number(f.confirm_hours) * 60);
        if (!(minutes >= 5 && minutes <= 1440)) throw new Error("Confirmation time must be between 5 minutes and 24 hours");
        Object.assign(settings, { order_mode: f.order_mode, confirm_minutes: minutes, delivery_mode: f.delivery_mode });
      }
      return partner.updateShop(shop.id, settings);
    },
    onSuccess: () => {
      setError(null);
      setDone(true);
      void qc.invalidateQueries({ predicate: (q) => ["admin-all-shops", "partner-shops", qk.stores[0]].includes(String(q.queryKey[0])) });
    },
    onError: (e) => { setDone(false); setError(describeWorkError(e)); },
  });
  const set = (patch: Partial<typeof f>) => { setDone(false); setF({ ...f, ...patch }); };

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Card title="Taking orders">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1">
            {lockedByRation ? (
              <>
                <p className="font-semibold text-danger-ink">Closed by RATION. Contact RATION to reopen.</p>
                <p className="text-xs text-muted">Customers see your shop as closed for now and cannot order.</p>
              </>
            ) : (
              <>
                <Checkbox label="Open for orders" checked={f.is_open} onChange={(e) => set({ is_open: e.target.checked })} />
                <p className="text-xs text-muted">While closed, customers see your shop but cannot order. Close it while you set up your listing, on holidays, or when you are too busy.{shop.opens_at && shop.closes_at && shop.opens_at.slice(0, 5) !== shop.closes_at.slice(0, 5) ? ` Open shops take orders ${hoursLabel(shop.opens_at, shop.closes_at)}.` : ""}</p>
              </>
            )}
          </div>
          <Field label="Minimum order (₹)" value={f.min_order} onChange={(e) => set({ min_order: e.target.value })} inputMode="decimal" />
          {/* pricing build (0141): orders RationMart delivers take RationMart's minimum and fee (Pricing and margins). */}
          {shop.delivery_mode === "ration" ? <p className="text-xs text-muted">RationMart riders deliver your orders, so RationMart&apos;s minimum order and delivery fee apply. Yours applies when you deliver yourself.</p> : null}
        </div>
      </Card>

      <Card title="Contact and billing">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Shop phone" value={f.phone} onChange={(e) => set({ phone: e.target.value.replace(/[^\d+ ]/g, "") })} inputMode="numeric" placeholder="10-digit mobile" />
          <div className="space-y-1">
            <Field label="GSTIN (required)" value={f.gstin} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} placeholder="29ABCDE1234F1Z5" maxLength={15} />
            {shop.gstin ? null : <p className="text-xs text-danger-ink">Buyers do not see your shop until you add your GSTIN.</p>}
          </div>
        </div>
      </Card>

      <Card title={admin ? "How the shop works (admins)" : "How the shop works"}>
        {admin ? (
          <div className="grid gap-4 md:grid-cols-3">
            <Select label="Orders" value={f.order_mode} onChange={(e) => set({ order_mode: e.target.value as PartnerStore["order_mode"] })}>
              <option value="review">Shop confirms each order</option>
              <option value="auto">Accepted at once (keeps stock)</option>
            </Select>
            <Field label="Time to confirm an order (hours)" value={f.confirm_hours} onChange={(e) => set({ confirm_hours: e.target.value })} inputMode="decimal" disabled={f.order_mode !== "review"} />
            <Select label="Who delivers" value={f.delivery_mode} onChange={(e) => set({ delivery_mode: e.target.value as PartnerStore["delivery_mode"] })}>
              <option value="self">The shop delivers</option>
              <option value="ration">RATION riders</option>
            </Select>
          </div>
        ) : (
          <ul className="space-y-1 text-sm">
            <li>{shop.order_mode === "auto" ? "Orders for in-stock items are accepted at once; keep your stock up to date." : `You confirm every order within ${f.confirm_hours} hours; customers see your products without quantities.`}</li>
            <li>{shop.delivery_mode === "self" ? "You deliver your orders with your own delivery partners." : "RATION riders deliver your orders."}</li>
            <li className="text-muted">To change these, contact RATION.</li>
          </ul>
        )}
      </Card>

      <div className="flex items-center gap-3">
        <Button type="submit" loading={save.isPending}>Save settings</Button>
        {done ? <span className="text-sm text-mint-ink">Saved.</span> : null}
        {error ? <span className="text-sm text-danger-ink">{error}</span> : null}
      </div>
    </form>
  );
}

export default function ShopSettingsPage() {
  const { shop } = useMyShops();
  if (!shop) return <Spinner />;
  return (
    <div className="max-w-4xl space-y-4">
      <PageHead crumbs={["Shop"]} title="Shop settings" sub={<>{shop.name} · {shop.code}</>} />
      <SettingsForm key={`${shop.id}:${shop.is_open}:${shop.closed_by ?? ""}:${shop.min_order_amount}:${shop.order_mode}:${shop.delivery_mode}:${shop.confirm_minutes}`} shop={shop} />
      {/* b2bbill build (0155): the legal name and the invoice number prefix on the shop's GST tax invoices. */}
      <ShopTaxInvoiceCard storeId={shop.id} />
    </div>
  );
}
