"use client";

import { B2B_BUY_AGAIN_TITLE, buyAgainInStock, type BuyAgainItem } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { BackToTop, RequestIt } from "@/components/home/ending";
import { AddButton, ProductImage } from "@/components/catalog/ProductCard";
import { useLocationModal } from "@/components/location/LocationModal";
import { Button, Spinner, formatDate } from "@/components/ui";
import { buyAgainApi } from "@/lib/discover";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";


const history = (i: BuyAgainItem) =>
  `${i.times_ordered === 1 ? "Ordered once" : `Ordered ${i.times_ordered} times`} · last ${i.last_quantity} on ${formatDate(i.last_ordered_at)}`;

/** "Buy again": everything the customer ordered before, at today's price here, one click to add. */
export default function BuyAgainPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/account/buy-again");
  }, [status, router]);
  const store = useLocation((s) => s.store);
  const openLocation = useLocationModal((s) => s.open);
  // b2border (0151): on Business, the business's own Buy again (Business orders only, at this shop).
  const business = useLocation((s) => s.section) === "b2b";
  const items = useQuery({ queryKey: ["buy-again", userId, store?.id ?? "none", business], queryFn: () => buyAgainApi.list(store?.id ?? null, business), enabled: !!userId });

  if (status !== "signed_in" || items.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  const stocked = (items.data ?? []).filter(buyAgainInStock).length;

  return (
    <div className="py-6">
      <h1 className="text-display font-black leading-tight">Buy again</h1>
      <p className="text-caption text-muted">{business ? B2B_BUY_AGAIN_TITLE : "Your regulars, one tap away."}</p>
      {!store ? (
        <div className="mt-4 rounded-tile border border-line bg-card p-4 text-sm">
          <p className="text-muted">Set your delivery location to see today&apos;s prices for what you ordered before.</p>
          <Button className="mt-3" onClick={() => openLocation()}>Set delivery location</Button>
        </div>
      ) : null}
      {items.isError ? (
        <div className="mt-4 rounded-tile border border-line bg-card p-4 text-sm">
          <p className="text-danger-ink">Could not load what you ordered before. Check your internet connection.</p>
          <Button variant="secondary" className="mt-3" onClick={() => void items.refetch()}>Try again</Button>
        </div>
      ) : !items.data?.length ? (
        <div className="mt-8 text-center">
          <p className="text-section font-extrabold">Nothing to buy again yet</p>
          <p className="mt-1 text-muted">After your first order, everything you bought shows here, ready to add again.</p>
          <Link href="/" className="mt-4 inline-block rounded-xl bg-primary px-4 py-2 font-extrabold text-on-primary">Start shopping</Link>
        </div>
      ) : (
        <>
          {store ? (
            <p className="mt-2 text-caption text-muted">
              Everything you ordered before. {stocked ? `${stocked} ${stocked === 1 ? "is" : "are"} in stock at ${store.name} now.` : `None of it is in stock at ${store.name} right now.`}
            </p>
          ) : null}
          <ul className="mt-4 divide-y divide-line-soft rounded-tile border border-line bg-card">
            {items.data.map((i) => {
              const ok = !!i.product && buyAgainInStock(i);
              return (
                <li key={i.product_id} className={`flex items-center gap-3 p-3 ${ok ? "" : "opacity-70"}`}>
                  <ProductImage uri={i.image} alt={i.name} size={64} outOfStock={!!i.product && !ok} />
                  <div className="min-w-0 flex-1">
                    {i.product ? (
                      <Link href={`/product/${i.product.slug}`} className="line-clamp-2 text-body font-semibold hover:underline">{i.name}</Link>
                    ) : (
                      <p className="line-clamp-2 text-body font-semibold">{i.name}</p>
                    )}
                    <p className="text-caption text-muted">{i.unit_label}{i.product ? ok ? ` · ${formatInr(i.product.price)}` : " · out of stock right now" : store ? " · not sold here now" : ""}</p>
                    <p className="text-small text-muted">{history(i)}</p>
                  </div>
                  {ok && i.product ? <AddButton product={i.product} compact /> : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <BackToTop />
      <RequestIt />
    </div>
  );
}
