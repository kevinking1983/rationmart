import { brandMark, companyFactsOf, companyLineOf, trademarkNoteOf } from "@ration/shared";

import { Card, Typography } from "@/components/ui";
import { useCompany } from "@/lib/company";

/** The brand line and the company details (Console > Company) on the delivery app's Account tab; what is not set yet is left out. */
export function CompanyDetails() {
  const company = useCompany();
  const tm = trademarkNoteOf(company);
  return (
    <Card accessibilityLabel={`About ${brandMark(company)}`}>
      <Typography variant="label" weight="semibold">{companyLineOf(company)}</Typography>
      {companyFactsOf(company).filter((f) => f.value).map((f) => (
        <Typography key={f.key} variant="caption" tone="muted" selectable>{f.label}: {f.value}</Typography>
      ))}
      {tm ? <Typography variant="caption" tone="muted">{tm}</Typography> : null}
    </Card>
  );
}
