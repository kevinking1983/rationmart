"use client";

import { STATUS_LABEL, TICKET_STATUS_LABEL, type TicketStatus } from "@ration/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { BusinessStatementCard } from "@/components/business-statement";
import { LinkButton, NotForRole, PageHead, Tag } from "@/components/page-head";
import { Badge, Button, Card, Spinner, Table, fmtDate } from "@/components/ui";
import { CHANNEL_LABEL, ROLE_LABEL, describeError, privacyNotices } from "@/lib/api";
import { customerPage, searchOrders } from "@/lib/console-a";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, type OrderStatus } from "@ration/shared";

const PAGE = 20;
const words = (s: string) => s.replace(/_/g, " ");

/** One person (admins): profile, addresses and wallet, their orders page by page, and their tickets. */
export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const person = useQuery({ queryKey: ["customer-page", id], queryFn: () => customerPage(id), enabled: adminUser });
  const [page, setPage] = useState(0);
  // The privacy notice's agreed time (proof of consent, DPDP Act; brandlegal build).
  const consent = useQuery({ queryKey: ["privacy-notice-acks", id], queryFn: () => privacyNotices.forPerson(id), enabled: adminUser });
  const orders = useQuery({ queryKey: ["customer-orders", id, page], queryFn: () => searchOrders({ customer_id: id }, PAGE, page * PAGE), enabled: adminUser, placeholderData: keepPreviousData });

  if (!adminUser) return <NotForRole crumbs={[{ label: "People", href: "/people" }]} title="A person's page" />;
  if (person.isLoading) return <Spinner />;
  if (person.error || !person.data) return <p className="text-sm text-danger-ink">{person.error ? describeError(person.error) : "Not found."}</p>;
  const { profile: p, stats, addresses, wallet, tickets } = person.data;
  const total = orders.data?.[0]?.total_count ?? 0;

  return (
    <div className="space-y-4">
      <PageHead
        crumbs={[{ label: "People", href: "/people" }]}
        title={p.full_name ?? "No name"}
        tags={<Tag tone="mint">{ROLE_LABEL[p.role] ?? p.role}</Tag>}
        actions={<LinkButton href="/people" variant="secondary">All people</LinkButton>}
      />
      {/* console3 build (p30): the three short cards top-aligned, each as tall as it needs. */}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card title="Profile">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">Phone</dt><dd>{p.phone ?? "—"}</dd>
            <dt className="text-muted">Email</dt><dd>{p.email ?? "—"}</dd>
            <dt className="text-muted">Joined</dt><dd>{fmtDate(p.created_at)}</dd>
            <dt className="text-muted">Wallet</dt><dd className="font-semibold">{formatInr(p.wallet_balance)}</dd>
            {p.referral_code ? <><dt className="text-muted">Referral code</dt><dd>{p.referral_code}</dd></> : null}
            {p.referred_by ? <><dt className="text-muted">Referred by</dt><dd>{p.referred_by}</dd></> : null}
            <dt className="text-muted">Privacy notice</dt>
            <dd>{consent.data?.[0] ? `Agreed ${new Date(consent.data[0].agreed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} (version ${consent.data[0].version}, ${consent.data[0].via === "web" ? "website" : "app"})` : consent.isLoading ? "…" : "Not agreed yet"}</dd>
          </dl>
        </Card>
        <Card title="Orders">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">Orders</dt><dd>{stats.orders}</dd>
            <dt className="text-muted">Delivered</dt><dd>{stats.delivered}</dd>
            <dt className="text-muted">Cancelled</dt><dd>{stats.cancelled}</dd>
            <dt className="text-muted">Spent (delivered)</dt><dd className="font-semibold">{formatInr(stats.spent)}</dd>
            <dt className="text-muted">First order</dt><dd>{stats.first_at ? fmtDate(stats.first_at) : "—"}</dd>
            <dt className="text-muted">Last order</dt><dd>{stats.last_at ? fmtDate(stats.last_at) : "—"}</dd>
          </dl>
        </Card>
        <Card title={`Addresses (${addresses.length})`}>
          {addresses.length ? (
            <ul className="space-y-2 text-sm">
              {addresses.map((a) => (
                <li key={a.id}>
                  <span className="font-medium capitalize">{a.label}</span>{a.is_default ? <span className="ml-1 text-xs text-muted">(default)</span> : null}
                  <span className="block text-muted">{[a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(", ")}</span>
                  {a.recipient_name || a.recipient_phone ? <span className="block text-xs text-muted">For {[a.recipient_name, a.recipient_phone].filter(Boolean).join(", ")}</span> : null}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No saved addresses.</p>}
        </Card>
      </div>

      <Card title={`Orders (${total || stats.orders})`} actions={<Link href="/orders/history" className="text-xs font-bold text-primary-ink">Search all orders ›</Link>}>
        {orders.isLoading ? <Spinner /> : orders.error ? <p className="text-sm text-danger-ink">{describeError(orders.error)}</p> : (orders.data ?? []).length ? (
          <>
            <Table head={["Order", "Placed", "Location", "Status", "Items", "Total"]}>
              {(orders.data ?? []).map((o) => (
                <tr key={o.id}>
                  <td className="px-3 py-2"><Link href={`/orders/${o.id}`} className="font-bold text-primary-ink">#{o.order_number}</Link><span className="block text-xs text-muted">{CHANNEL_LABEL[o.channel] ?? o.channel}</span></td>
                  <td className="px-3 py-2 text-muted">{fmtDate(o.created_at)}</td>
                  <td className="px-3 py-2">{o.store_name}</td>
                  <td className="px-3 py-2"><Badge value={o.status} label={STATUS_LABEL[o.status as OrderStatus] ?? o.status} />{o.failed ? <span className="ml-1"><Badge value="rejected" label="Failed delivery" /></span> : null}</td>
                  <td className="px-3 py-2">{o.units}</td>
                  <td className="px-3 py-2 font-semibold">{formatInr(o.total)}</td>
                </tr>
              ))}
            </Table>
            {total > PAGE ? (
              <div className="mt-2 flex items-center gap-3 text-sm">
                <Button size="sm" variant="ghost" disabled={page === 0 || orders.isFetching} onClick={() => setPage(page - 1)}>Newer</Button>
                <span className="text-muted">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}</span>
                <Button size="sm" variant="ghost" disabled={(page + 1) * PAGE >= total || orders.isFetching} onClick={() => setPage(page + 1)}>Older</Button>
              </div>
            ) : null}
          </>
        ) : <p className="text-sm text-muted">No orders yet.</p>}
      </Card>

      {/* statement build (0193, point 154): a business's monthly statements (not shown for other people). */}
      <BusinessStatementCard userId={id} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title={`Tickets (${tickets.length})`}>
          {tickets.length ? (
            <ul className="divide-y divide-line-soft text-sm">
              {tickets.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                  <Link href={`/support/${t.id}`} className="font-bold text-primary-ink">{t.ticket_number}</Link>
                  <Badge value={t.status} label={TICKET_STATUS_LABEL[t.status as TicketStatus] ?? t.status} />
                  {t.priority !== "normal" ? <Badge value={t.priority} /> : null}
                  <span className="capitalize text-muted">{words(t.category)}</span>
                  {t.order_number && t.order_id ? <Link href={`/orders/${t.order_id}`} className="text-xs text-primary-ink">#{t.order_number}</Link> : null}
                  <span className="ml-auto text-xs text-muted">{fmtDate(t.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No tickets.</p>}
        </Card>
        <Card title="Wallet (latest 20)">
          {wallet.length ? (
            <ul className="divide-y divide-line-soft text-sm">
              {wallet.map((w, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 py-2">
                  <span className={`font-semibold ${w.amount < 0 ? "text-danger-ink" : "text-mint-ink"}`}>{w.amount < 0 ? "−" : "+"}{formatInr(Math.abs(w.amount))}</span>
                  <span className="capitalize">{words(w.kind)}</span>
                  {w.note ? <span className="text-muted">{w.note}</span> : null}
                  {w.order_number && w.order_id ? <Link href={`/orders/${w.order_id}`} className="text-xs text-primary-ink">#{w.order_number}</Link> : null}
                  <span className="ml-auto text-xs text-muted">{fmtDate(w.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No wallet activity.</p>}
        </Card>
      </div>
    </div>
  );
}
