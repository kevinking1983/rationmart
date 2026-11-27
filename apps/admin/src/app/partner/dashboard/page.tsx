"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { PageHead } from "@/components/page-head";
import { Card, Spinner, Stat, rupees } from "@/components/ui";
import { describeWorkError, partner } from "@/lib/api";
import { useReopenLabel } from "@/lib/reopen";
import { useMyShops } from "@/lib/shop";

/** The Console's Stat card; a link when the number has a page behind it. */
function ShopStat({ label, value, href, tone }: { label: string; value: string | number; href?: string; tone?: "danger" | "cream" }) {
  const body = <Stat label={label} value={value} tone={tone ?? "card"} className={href ? "h-full transition hover:border-primary-ink" : "h-full"} />;
  return href ? <Link href={href} className="block rounded-box">{body}</Link> : body;
}

/** The shop at a glance: today's orders and sales, what needs attention, and the state of its listing. */
export default function ShopDashboardPage() {
  const { shop } = useMyShops();
  const storeId = shop?.id ?? "";
  const d = useQuery({ queryKey: ["shop-dashboard", storeId], queryFn: () => partner.dashboard(storeId), enabled: !!storeId, refetchInterval: 30_000 });
  // A pause or holiday: what customers are told about when it is back (0095).
  const reopen = useReopenLabel(storeId, !!shop && !shop.is_open && shop.closed_by === "shop");

  if (!shop || d.isLoading) return <Spinner />;
  if (d.error || !d.data) return <p className="text-sm text-danger-ink">{describeWorkError(d.error)}</p>;
  const s = d.data;
  return (
    <div className="space-y-5">
      <PageHead crumbs={["Shop"]} title={shop.name} sub={<>{shop.is_open ? "Open for orders" : <span className="font-semibold text-danger-ink">{shop.closed_by === "shop" ? (reopen ? `Closed: customers see "${reopen}"` : "Closed: customers cannot order") : "Closed by RATION. Contact RATION to reopen."}</span>}
          {" · "}
          {shop.order_mode === "auto" ? "Orders for in-stock items are accepted at once" : `You confirm each order within ${Math.round((shop.confirm_minutes / 60) * 10) / 10} hours`}
          {" · "}
          {shop.delivery_mode === "self" ? "You deliver" : "RATION riders deliver"}
          {" · "}
          <Link href="/partner/settings" className="text-primary-ink">Shop settings</Link></>} />

      <section className="space-y-2">
        <h2 className="text-sm font-extrabold">Needs attention</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <ShopStat label="To confirm" value={s.to_confirm} href="/partner" tone={s.to_confirm ? "cream" : undefined} />
          <ShopStat label="Photo orders to bill" value={s.photo_orders} href="/partner/photo-orders" tone={s.photo_orders ? "cream" : undefined} />
          <ShopStat label="Waiting on the customer" value={s.waiting_on_customer} href="/partner" />
          <ShopStat label="Being packed or delivered" value={s.in_progress} href="/partner" />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-extrabold">Sales</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <ShopStat label="Orders today" value={s.orders_today} />
          <ShopStat label="Delivered today" value={`₹${rupees(s.sales_today)}`} />
          <ShopStat label="Delivered, last 7 days" value={`₹${rupees(s.sales_7_days)}`} />
          <ShopStat label="Orders delivered, 7 days" value={s.delivered_7_days} />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-extrabold">Listing and stock</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <ShopStat label="Products in your listing" value={s.products} href="/partner/listing" />
          <ShopStat label="Offered to customers" value={s.offered} href="/partner/listing" />
          <ShopStat label="Your own price" value={s.own_price} href="/partner/listing" />
          <ShopStat label="Your own items" value={s.own_items} href="/partner/listing" />
          {shop.order_mode === "auto" ? (
            <>
              <ShopStat label="Offered but out of stock" value={s.out_of_stock} href="/partner/stock" tone={s.out_of_stock ? "danger" : undefined} />
              <ShopStat label="Low stock (5 or fewer)" value={s.low_stock} href="/partner/stock" />
            </>
          ) : null}
        </div>
      </section>

      <Card title="Getting your shop ready">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Your listing starts with the whole RATION catalogue at RATION&apos;s prices. On <Link href="/partner/listing" className="text-primary-ink">Listing</Link>, tick what you do not sell and <b>Remove</b> it, or <b>Stop offering</b> it for now.</li>
          <li>Set your prices: one by one, or select many and use <b>Price</b> (for example 5 % below MRP). You can also download the listing as a spreadsheet, edit it and upload it back.</li>
          <li>Add products RATION does not have with <b>Add your own item</b>.</li>
          <li>{shop.order_mode === "auto" ? "Enter your stock on Listing or Stock register: customers only see what is in stock." : "Stock is optional for your shop: you confirm every order."}</li>
          <li>Add your staff on <Link href="/partner/team" className="text-primary-ink">Team</Link> and your delivery partners on <Link href="/partner/delivery" className="text-primary-ink">Delivery partners</Link>.</li>
        </ol>
      </Card>
    </div>
  );
}
