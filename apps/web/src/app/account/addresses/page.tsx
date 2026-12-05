"use client";

import { PageHead } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { SavedAddresses } from "@/components/location/SavedAddresses";
import { word } from "@ration/shared/src/words";

/** Account > Addresses: yours, your family's and people you send to (0120). */
export default function AddressesPage() {
  const userId = useRequireLogin("/account/addresses");
  return (
    <div className="mx-auto max-w-2xl py-6">
      <PageHead title={word("account.addresses")} sub={word("account.yoursYourFamilySAnd")} back="/account" />
      {userId ? <SavedAddresses userId={userId} /> : null}
    </div>
  );
}
