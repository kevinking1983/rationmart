"use client";

import { STATUS_LABEL, describeSupportError, itemWindowClosed, refundAnswer, refundChoices, refundToSourceText, type Order, type Playbook, type RefundChoice } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { ProductImage } from "@/components/catalog/ProductCard";
import { PhotoPicker, toUploads } from "@/components/support/Photos";
import { Button, Card, Empty, Spinner, formatDate } from "@/components/ui";
import { ordersApi, queryKeys, supportApi } from "@/lib/api";
import { isOpenTicket, itemIssueBlock, needsOrder, paidOnline } from "@/lib/support";
import { useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

const NO_ORDER = "none";

function NewRequest() {
  const router = useRouter();
  const qc = useQueryClient();
  const orderParam = useSearchParams().get("order");
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  useEffect(() => {
    if (status === "signed_out") router.replace(`/login?next=${encodeURIComponent(`/help/new${orderParam ? `?order=${orderParam}` : ""}`)}`);
  }, [status, router, orderParam]);

  const playbooks = useQuery({ queryKey: queryKeys.supportPlaybooks, queryFn: () => supportApi.playbooks(), staleTime: 10 * 60_000 });
  const settings = useQuery({ queryKey: queryKeys.supportSettings, queryFn: supportApi.settings, staleTime: 10 * 60_000 });
  const tickets = useQuery({ queryKey: queryKeys.myTickets(userId), queryFn: supportApi.mine, enabled: !!userId });
  // From an order page the order is fixed; from Help the customer picks one of their recent orders.
  const fixedOrder = useQuery({ queryKey: queryKeys.order(orderParam ?? ""), queryFn: () => ordersApi.get(orderParam!), enabled: !!orderParam && !!userId });
  const orders = useQuery({ queryKey: queryKeys.orders(userId), queryFn: ordersApi.list, enabled: !orderParam && !!userId });

  const [chosenOrder, setChosenOrder] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [items, setItems] = useState<Record<string, number>>({});
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  // Where the refund goes: asked every time while the wallet is On, nothing chosen for the customer;
  // while Off nothing is asked and it goes back to how they paid (0114).
  const walletOn = useWalletOn();
  const [preference, setPreference] = useState<RefundChoice | null>(null);
  const [now] = useState(() => Date.now());

  const orderId = orderParam ?? chosenOrder;
  const order: Order | null = orderParam ? fixedOrder.data ?? null : orders.data?.find((o) => o.id === chosenOrder) ?? null;
  const windowHours = settings.data?.complaint_window_hours ?? 48;
  // Each line's window: 24 hours after delivery for fresh items, 48 for the rest.
  const windows = useQuery({ queryKey: ["complaint-windows", order?.id], queryFn: () => supportApi.complaintWindows(order!.id), enabled: !!order && order.status === "delivered" });
  const lineClosed = (itemId: string) => itemWindowClosed(windows.data?.find((w) => w.order_item_id === itemId), now);

  // Why an issue cannot be chosen for the current order (null when it can).
  const blocked = (p: Playbook): string | null => {
    if (orderId === NO_ORDER && needsOrder(p.category)) return "Choose the order this is about.";
    if (p.item_issue) return itemIssueBlock(order, windowHours, now);
    return null;
  };
  // The B2B shop issue only applies to B2B orders.
  const issues = (playbooks.data ?? []).filter((p) => p.category !== "shop_issue" || order?.channel === "b2b");
  const playbook = issues.find((p) => p.category === category && !blocked(p));
  const itemIssue = !!playbook?.item_issue;
  const refundable = playbook?.remedy.kind === "refund" && !!order;
  const online = !!order && paidOnline(order);
  const lines = (order?.order_items ?? []).filter((i) => i.quantity > 0 && i.change !== "removed");
  // Every problem with items needs a photo, a missing item too (a photo of what arrived).
  const photoNeeded = !!playbook && (playbook.item_issue || playbook.photo_required);
  const existing = playbook && order ? (tickets.data ?? []).find((t) => t.order_id === order.id && t.category === playbook.category && isOpenTicket(t)) : undefined;

  const chooseOrder = (id: string) => {
    setChosenOrder(id);
    setItems({});
  };
  const toggleItem = (id: string, max: number) =>
    setItems((cur) => {
      const next = { ...cur };
      if (id in next) delete next[id];
      else next[id] = max;
      return next;
    });

  const submit = useMutation({
    mutationFn: async () => {
      if (!orderId) throw new Error("ORDER_REQUIRED");
      if (!playbook) throw new Error("Choose what went wrong.");
      const chosen = itemIssue ? Object.entries(items).map(([order_item_id, quantity]) => ({ order_item_id, quantity })) : [];
      if (itemIssue && !chosen.length) throw new Error("ITEMS_REQUIRED");
      if (photoNeeded && !files.length) throw new Error("PHOTO_REQUIRED");
      if (!body.trim()) throw new Error("Tell us what happened.");
      if (refundable && walletOn && !preference) throw new Error("Choose where the refund should go.");
      return supportApi.create(
        userId,
        { order_id: order?.id ?? null, category: playbook.category, body: body.trim(), items: chosen, refund_preference: refundable ? refundAnswer(walletOn, preference) : undefined },
        toUploads(files),
      );
    },
    onSuccess: (ticketId) => {
      void qc.invalidateQueries({ queryKey: queryKeys.myTickets(userId) });
      router.replace(`/help/${ticketId}`);
    },
  });

  if (status !== "signed_in" || playbooks.isLoading || settings.isLoading || fixedOrder.isLoading || orders.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  if (orderParam && !fixedOrder.data) return <Empty title={word("common.orderNotFound")} action={word("common.yourOrders")} href="/account/orders" />;

  const recent = (orders.data ?? []).filter((o) => o.status !== "pending_payment").slice(0, 10);

  return (
    // web build: centred in the frame like the other one-column forms (it sat against the left edge).
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <h1 className="text-display font-black">{word("help.getHelp")}</h1>
      <p className="-mt-2 text-body text-muted">{word("help.tellUsWhatWentWrong")}{settings.data?.first_response_minutes ?? 15}{word("help.minutes")}</p>

      {orderParam && order ? (
        <Card className="flex items-center justify-between text-body">
          <span><b>{word("common.order2")}{order.order_number}</b> · {STATUS_LABEL[order.status]} · {formatDate(order.created_at)}</span>
          <Link href={`/account/orders/${order.id}`} className="text-primary-ink underline">{word("help.viewOrder")}</Link>
        </Card>
      ) : (
        <Card>
          <h2 className="text-card-title font-extrabold">{word("help.whichOrderIsThis")}</h2>
          <div className="mt-2 space-y-2 text-body">
            {recent.map((o) => (
              <label key={o.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${chosenOrder === o.id ? "border-primary-ink bg-mint" : "border-line"}`}>
                <input type="radio" name="order" checked={chosenOrder === o.id} onChange={() => chooseOrder(o.id)} className="accent-primary" />
                <span className="flex-1">
                  <span className="block font-medium">#{o.order_number} · {STATUS_LABEL[o.status]}</span>
                  <span className="line-clamp-1 text-caption text-muted">{formatDate(o.created_at)} · {o.order_items.map((i) => i.name).join(", ")}</span>
                </span>
                <span className="font-semibold">{formatInr(o.total)}</span>
              </label>
            ))}
            <label className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${chosenOrder === NO_ORDER ? "border-primary-ink bg-mint" : "border-line"}`}>
              <input type="radio" name="order" checked={chosenOrder === NO_ORDER} onChange={() => chooseOrder(NO_ORDER)} className="accent-primary" />
              <span className="font-medium">{word("help.itIsNotAbout")}</span>
            </label>
          </div>
        </Card>
      )}

      {orderId ? (
        <Card>
          <h2 className="text-card-title font-extrabold">{word("help.whatWentWrong")}</h2>
          <div className="mt-2 space-y-2 text-body">
            {issues.map((p) => {
              const reason = blocked(p);
              return (
                <label key={p.category} className={`flex items-start gap-3 rounded-xl border px-3 py-2 ${reason ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${playbook?.category === p.category ? "border-primary-ink bg-mint" : "border-line"}`}>
                  <input type="radio" name="issue" disabled={!!reason} checked={playbook?.category === p.category} onChange={() => setCategory(p.category)} className="mt-1 accent-primary" />
                  <span>
                    <span className="block font-medium">{p.customer_label}</span>
                    {reason ? <span className="text-caption text-muted">{reason}</span> : null}
                  </span>
                </label>
              );
            })}
          </div>
          {issues.some((p) => p.item_issue && blocked(p)) && order ? (
            <p className="mt-3 text-caption text-muted">{word("help.forAnythingElseAbout")}</p>
          ) : null}
        </Card>
      ) : null}

      {existing ? (
        <Card tone="cream" className="text-body">
          {word("help.youAlreadyHaveHelp")}{existing.ticket_number}{word("help.openAboutThis")}{" "}
          <Link href={`/help/${existing.id}`} className="font-semibold text-primary-ink underline">{word("help.addAMessageThere")}</Link>
        </Card>
      ) : null}

      {playbook && !existing ? (
        <>
          {itemIssue ? (
            <Card>
              <h2 className="text-card-title font-extrabold">{word("help.whichItems")}</h2>
              <ul className="mt-2 divide-y divide-line-soft">
                {lines.map((i) => {
                  const qty = items[i.id];
                  const checked = qty !== undefined;
                  const closed = lineClosed(i.id);
                  return (
                    <li key={i.id} className="flex items-center gap-3 py-2">
                      <input type="checkbox" id={`item-${i.id}`} checked={checked} disabled={!!closed && !checked} onChange={() => toggleItem(i.id, i.quantity)} className="h-4 w-4 accent-primary" />
                      <ProductImage uri={i.image_url} alt={i.name} size={40} />
                      <label htmlFor={`item-${i.id}`} className="flex-1 cursor-pointer text-body">
                        <span className="block font-medium">{i.name}</span>
                        <span className="text-caption text-muted">{i.unit_label} × {i.quantity} · {formatInr(i.unit_price)}{word("common.each")}</span>
                        {closed ? <span className="block text-caption text-danger-ink">{closed}</span> : null}
                      </label>
                      {checked ? (
                        <span className="flex items-center rounded-xl border border-primary-ink text-primary-ink">
                          <button type="button" aria-label={word("help.fewer", { name: i.name })} disabled={qty <= 1} className="h-8 w-8 font-bold disabled:opacity-40" onClick={() => setItems((c) => ({ ...c, [i.id]: qty - 1 }))}>−</button>
                          <span className="w-6 text-center text-body font-semibold" aria-live="polite">{qty}</span>
                          <button type="button" aria-label={word("help.more", { name: i.name })} disabled={qty >= i.quantity} className="h-8 w-8 font-bold disabled:opacity-40" onClick={() => setItems((c) => ({ ...c, [i.id]: qty + 1 }))}>+</button>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}

          <Card className="space-y-4">
            <label className="block space-y-1">
              <span className="text-body font-semibold">{word("help.tellUsWhatHappened")}</span>
              <textarea name="body" rows={4} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)}
                placeholder={itemIssue ? word("help.forExampleTheMilk") : word("help.giveUsTheDetails")}
                className="w-full rounded-xl border border-line bg-card px-3 py-2 text-[15px] text-ink outline-none placeholder:text-muted focus:border-primary-ink focus:ring-1 focus:ring-primary-ink" />
            </label>
            <PhotoPicker id="photos" files={files} onChange={setFiles} label={photoNeeded ? word("help.photoOfTheProblem") : word("common.photos")} required={photoNeeded} />
          </Card>

          {refundable ? (
            <Card>
              <h2 className="text-card-title font-extrabold">{word("help.ifWeRefundYou")}</h2>
              {walletOn ? (
                <div className="mt-2 space-y-2 text-body">
                  <p className="text-muted">{word("help.toYourUpiCard")}</p>
                  {refundChoices(walletOn).map((v) => {
                    const [title, sub] = v === "original"
                      ? [order!.payment_method === "cod" ? "Bank or UPI transfer" : "Back to how I paid", `${refundToSourceText(order!.payment_method, settings.data?.refund_settlement_text)}${online && order?.wallet_paid ? " Anything more than you paid that way goes back to your RationMart wallet, where it came from." : ""}`]
                      : v === "wallet" ? ["RationMart wallet", "Instant. Use it on your next order."]
                        : ["A coupon", "A code worth the refund for one order in the next 90 days, at any store, with no minimum order."];
                    return (
                      <label key={v} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2 ${preference === v ? "border-primary-ink bg-mint" : "border-line"}`}>
                        <input type="radio" name="preference" checked={preference === v} onChange={() => setPreference(v)} className="mt-1 accent-primary" />
                        <span><span className="block font-medium">{title}</span><span className="text-caption text-muted">{sub}</span></span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 text-body text-muted">{refundToSourceText(order!.payment_method, settings.data?.refund_settlement_text)}</p>
              )}
            </Card>
          ) : null}

          {submit.error ? <p className="text-body text-danger-ink">{describeSupportError(submit.error)}</p> : null}
          <Button variant="accent" size="lg" full loading={submit.isPending} onClick={() => submit.mutate()}>{word("help.sendToRationmartSupport")}</Button>
        </>
      ) : null}
      <p className="text-center text-caption text-muted"><Link href="/help" className="underline">{word("common.yourHelpRequests")}</Link></p>
    </div>
  );
}

export default function NewHelpPage() {
  return <Suspense><NewRequest /></Suspense>;
}
