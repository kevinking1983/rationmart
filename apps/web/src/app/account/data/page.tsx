"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { Group, PageHead, Row } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button } from "@/components/ui";
import { addressesApi, discoverApi, familyCartApi, ordersApi, preferencesApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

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
      <PageHead title={word("account.yourData")} sub={word("account.whatRationmartKeepsAbout")} back="/account" />
      <Group label={word("account.whatWeKeep")}>
        <Row href="/account/profile" title={word("account.yourDetails")} sub={word("account.namePhoneNumberAnd")} />
        <Row href="/account/addresses" title={word("account.addresses")} sub={word("account.yoursYourFamilyS")} />
        <Row href="/account/orders" title={word("account.ordersAndBills")} sub={word("account.keptAsTaxLaw")} />
        <Row href="/account/memory" title={word("common.whatRationmartRemembers")} sub={word("account.yourChoicesSearchesAndWhat")} />
        <Row href="/family" title={word("common.familyCart")} sub={f?.household ? word("account.youReInA", { members: f.household.members, lines_added: f.lines_added.length, value: f.lines_added.length === 1 ? word("common.item3") : word("common.items2") }) : word("account.notInAFamily")} />
        <Row href="/account/notifications" title={word("account.notifications")} sub={word("account.whatWeMayTell")} />
      </Group>
      <div className="rounded-box border border-line bg-card p-4">
        <h2 className="text-card-title font-extrabold">{word("account.downloadACopy")}</h2>
        <p className="mt-1 text-caption text-muted">{word("account.yourDetailsAddressesOrders")}</p>
        <Button className="mt-3" variant="secondary" loading={download.isPending} onClick={() => download.mutate()}>{word("account.downloadMyData")}</Button>
        {download.isError ? <p className="mt-2 text-caption text-danger-ink" role="alert">{word("account.couldnTGatherIt")}</p> : null}
      </div>
      <div className="rounded-box bg-danger-tint p-4">
        <h2 className="text-card-title font-extrabold text-danger-ink">{word("account.deleteYourAccount")}</h2>
        <p className="mt-1 text-caption text-ink">{word("account.yourDetailsAddressesAnd")}</p>
        <Link href="/account/delete" className="mt-3 inline-flex h-9 items-center rounded-xl bg-danger px-3 text-label font-extrabold text-on-primary">{word("account.deleteMyAccount")}</Link>
      </div>
      <p className="px-1 text-caption text-muted">{word("account.the")}<Link href="/privacy" className="font-bold text-primary-ink underline">{word("account.privacyPolicy")}</Link>{word("account.saysWhatWeKeep")}</p>
    </div>
  );
}
