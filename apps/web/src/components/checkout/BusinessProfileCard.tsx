"use client";

import { businessDetailsComplete, businessTypeLabel, receivingWords, stateName } from "@ration/api";
import Link from "next/link";

import { BusinessDetailsForm } from "@/components/b2b/BusinessDetailsForm";
import { Card } from "@/components/ui";
import { useBusinessProfile } from "@/lib/b2b";
import { word } from "@ration/shared/src/words";

/**
 * B2B: the buyer's business, saved once and printed on every B2B order. B2B shows its shops only once
 * the business name, a GSTIN that passes its check character (0099) and the type of business (0151,
 * b2border build) are saved. Saved: one line with Change (Account › Business details); not yet: the
 * business form.
 */
export function BusinessProfileCard({ footer, intro }: { footer?: string; intro?: string }) {
  const business = useBusinessProfile();
  const saved = business.data;

  if (business.isError) {
    return (
      <Card>
        <h2 className="text-card-title font-extrabold">{word("common.yourBusiness")}</h2>
        <p className="mt-1 text-body text-muted">
          {word("common.couldNotLoadYour")}{" "}
          <button type="button" className="cursor-pointer text-primary-ink underline" onClick={() => void business.refetch()}>{word("common.tryAgain")}</button>
        </p>
      </Card>
    );
  }
  if (!business.isSuccess) return null;
  if (!saved || !businessDetailsComplete(saved)) {
    return (
      <div className="space-y-2">
        {intro ? <p className="text-body text-muted">{intro}</p> : null}
        <BusinessDetailsForm />
        {footer ? <p className="text-caption text-muted">{footer}</p> : null}
      </div>
    );
  }
  const billed = saved.billing_same === false ? [saved.billing_line, saved.billing_city, saved.billing_pincode].filter(Boolean).join(", ") : "the delivery address";
  const hours = receivingWords(saved.receiving_days, saved.receiving_times);
  return (
    <Card>
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-card-title font-extrabold">{word("common.yourBusiness")}</h2>
        <Link href="/account/business" className="text-label font-extrabold text-primary-ink hover:underline" aria-label={word("checkout.changeYourBusinessDetails")}>{word("common.change")}</Link>
      </div>
      <p className="mt-1 text-body">{saved.business_name}{word("checkout.gstin")}{saved.gstin}</p>
      <p className="text-caption text-muted">
        {word("checkout.billedTo")}{saved.legal_name || saved.business_name}, {billed}{saved.billing_state ? `, ${stateName(saved.billing_state)}` : ""} · {businessTypeLabel(saved.business_type)}
      </p>
      {hours ? <p className="text-caption text-muted">{word("checkout.receiving")}{hours}</p> : null}
      {footer ? <p className="mt-2 text-caption text-muted">{footer}</p> : null}
    </Card>
  );
}
