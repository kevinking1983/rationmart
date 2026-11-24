"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Card, Spinner, rupees } from "@/components/ui";
import { describeWorkError, partner } from "@/lib/api";
import { useReopenLabel } from "@/lib/reopen";
import { useMyShops } from "@/lib/shop";

function Stat({ label, value, href, tone }: { label: string; value: string | number; href?: string; tone?: "danger" | "accent" }) {
  const body = (
    <div className={`rounded-card border bg-surface p-4 ${tone === "danger" ? "border-danger" : tone === "accent" ? "border-accent" : "border-border"} ${href ? "hover:bg-primary-tint" : ""}`}>
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${tone === "danger" ? "text-danger" : ""}`}>{value}</p>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

/** The shop at a glance: today's orders and sales, what needs attention, and the state of its listing. */
export default function ShopDashboardPage() {
  const { shop } = useMyShops();
  const storeId = shop?.id ?? "";
  const d = useQuery({ queryKey: ["shop-dashboard", storeId], queryFn: () => partner.dashboard(storeId), enabled: !!storeId, refetchInterval: 30_000 });
  // A pause or holiday: what customers are told about when it is back (0095).
  const reopen = useReopenLabel(storeId, !!shop && !shop.is_open && shop.closed_by === "shop");

  if (!shop || d.isLoading) return <Spinner />;
  if (d.error || !d.data) return <p className="text-sm text-danger">{describeWorkError(d.error)}</p>;
  const s = d.data;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{shop.name}</h1>
        <p className="text-sm text-muted">
          {shop.is_open ? "Open for orders" : <span className="font-semibold text-danger">{shop.closed_by === "shop" ? (reopen ? `Closed: customers see "${reopen}"` : "Closed: customers cannot order") : "Closed by RATION. Contact RATION to reopen."}</span>}
          {" · "}
          {shop.order_mode === "auto" ? "Orders for in-stock items are accepted at once" : `You confirm each order within ${Math.round((shop.confirm_minutes / 60) * 10) / 10} hours`}
          {" · "}
          {shop.delivery_mode === "self" ? "You deliver" : "RATION riders deliver"}
          {" · "}
          <Link href="/partner/settings" className="text-primary">Shop settings</Link>
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="font-semibold">Needs attention</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="To confirm" value={s.to_confirm} href="/partner" tone={s.to_confirm ? "accent" : undefined} />
          <Stat label="Photo orders to bill" value={s.photo_orders} href="/partner/photo-orders" tone={s.photo_orders ? "accent" : undefined} />
          <Stat label="Waiting on the customer" value={s.waiting_on_customer} href="/partner" />
          <Stat label="Being packed or delivered" value={s.in_progress} href="/partner" />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Sales</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Orders today" value={s.orders_today} />
          <Stat label="Delivered today" value={`₹${rupees(s.sales_today)}`} />
          <Stat label="Delivered, last 7 days" value={`₹${rupees(s.sales_7_days)}`} />
          <Stat label="Orders delivered, 7 days" value={s.delivered_7_days} />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Listing and stock</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Products in your listing" value={s.products} href="/partner/listing" />
          <Stat label="Offered to customers" value={s.offered} href="/partner/listing" />
          <Stat label="Your own price" value={s.own_price} href="/partner/listing" />
          <Stat label="Your own items" value={s.own_items} href="/partner/listing" />
          {shop.order_mode === "auto" ? (
            <>
              <Stat label="Offered but out of stock" value={s.out_of_stock} href="/partner/stock" tone={s.out_of_stock ? "danger" : undefined} />
              <Stat label="Low stock (5 or fewer)" value={s.low_stock} href="/partner/stock" />
            </>
          ) : null}
        </div>
      </section>

      <Card title="Getting your shop ready">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Your listing starts with the whole RATION catalogue at RATION&apos;s prices. On <Link href="/partner/listing" className="text-primary">Listing</Link>, tick what you do not sell and <b>Remove</b> it, or <b>Stop offering</b> it for now.</li>
          <li>Set your prices: one by one, or select many and use <b>Price</b> (for example 5 % below MRP). You can also download the listing as a spreadsheet, edit it and upload it back.</li>
          <li>Add products RATION does not have with <b>Add your own item</b>.</li>
          <li>{shop.order_mode === "auto" ? "Enter your stock on Listing or Stock register: customers only see what is in stock." : "Stock is optional for your shop: you confirm every order."}</li>
          <li>Add your staff on <Link href="/partner/team" className="text-primary">Team</Link> and your delivery partners on <Link href="/partner/delivery" className="text-primary">Delivery partners</Link>.</li>
        </ol>
      </Card>
    </div>
  );
}
