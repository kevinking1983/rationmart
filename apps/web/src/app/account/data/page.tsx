"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Group, PageHead, Row } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button } from "@/components/ui";
import { addressesApi, discoverApi, familyCartApi, ordersApi, preferencesApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/** Saves a JSON file in the browser (nothing is sent anywhere). */
const saveJson = (name: string, data: unknown) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/**
 * Account > Your data: what RationMart keeps about the customer, where to change it, a copy to
 * download, and deleting the account (DPDP Act). The copy is built here from what the account can
 * already read; the family cart part is my_family_cart_data (0122).
 */
export default function YourDataPage() {
  const userId = useRequireLogin("/account/data");
  const profile = useAuth((s) => s.profile);
  const family = useQuery({ queryKey: ["family-cart-data", userId], queryFn: familyCartApi.myData, enabled: !!userId });
  const download = useMutation({
    mutationFn: async () => {
      const [addresses, orders, preferences, memory, familyCart, notifications, requests] = await Promise.all([
        addressesApi.list(), ordersApi.list(), preferencesApi.get(), preferencesApi.memory(), familyCartApi.myData(), discoverApi.notifications.get(), discoverApi.myRequests(),
      ]);
      saveJson(`rationmart-my-data-${new Date().toISOString().slice(0, 10)}.json`, {
        exported_at: new Date().toISOString(),
        profile: profile ? { name: profile.full_name, phone: profile.phone, email: profile.email, referral_code: profile.referral_code } : null,
        addresses, orders, preferences, what_rationmart_remembers: memory, family_cart: familyCart, notifications, product_requests: requests,
      });
    },
  });
  const f = family.data;
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title="Your data" sub="What RationMart keeps about you, and how to change or delete it." back="/account" />
      <Group label="What we keep">
        <Row href="/account/profile" title="Your details" sub="Name, phone number and e-mail" />
        <Row href="/account/addresses" title="Addresses" sub="Yours, your family's and people you send to" />
        <Row href="/account/orders" title="Orders and bills" sub="Kept as tax law asks, even after you delete your account" />
        <Row href="/account/memory" title="What RationMart remembers" sub="Your choices, searches and what you looked at" />
        <Row href="/family" title="Family cart" sub={f?.household ? `You're in a family cart of ${f.household.members}; ${f.lines_added.length} ${f.lines_added.length === 1 ? "item" : "items"} you added` : "Not in a family cart"} />
        <Row href="/account/notifications" title="Notifications" sub="What we may tell you" />
      </Group>
      <div className="rounded-box border border-line bg-card p-4">
        <h2 className="text-card-title font-extrabold">Download a copy</h2>
        <p className="mt-1 text-caption text-muted">Your details, addresses, orders, saved choices, family cart and requests in one file, saved on this device.</p>
        <Button className="mt-3" variant="secondary" loading={download.isPending} onClick={() => download.mutate()}>Download my data</Button>
        {download.isError ? <p className="mt-2 text-caption text-danger-ink" role="alert">Couldn&apos;t gather it. Check your internet and try again.</p> : null}
      </div>
      <div className="rounded-box bg-danger-tint p-4">
        <h2 className="text-card-title font-extrabold text-danger-ink">Delete your account</h2>
        <p className="mt-1 text-caption text-ink">Your details, addresses and shopping history are deleted after a few days; orders and bills stay as the law asks.</p>
        <Link href="/account/delete" className="mt-3 inline-flex h-9 items-center rounded-xl bg-danger px-3 text-label font-extrabold text-on-primary">Delete my account</Link>
      </div>
      <p className="px-1 text-caption text-muted">The <Link href="/privacy" className="font-bold text-primary-ink underline">privacy policy</Link> says what we keep and why.</p>
    </div>
  );
}
