"use client";

import { PageHead } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { BusinessDetailsForm } from "@/components/b2b/BusinessDetailsForm";

/** Account › Business details (b2border build, 0151): the business form, as the Business gate and the checkout open it. */
export default function BusinessDetailsPage() {
  const userId = useRequireLogin("/account/business");
  return (
    <div className="mx-auto max-w-2xl py-6">
      <PageHead title="Business details" sub="Your GSTIN, billing address, type of business and receiving hours." back="/account" />
      {userId ? <BusinessDetailsForm /> : null}
    </div>
  );
}
