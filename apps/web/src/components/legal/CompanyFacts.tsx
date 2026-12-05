import { companyFactsOf, companyLineOf, trademarkNoteOf, type Company } from "@ration/shared";
import { word } from "@ration/shared/src/words";

/**
 * The company details every page shows (point 5 of the reviewers' item): the brand line, registered
 * office, CIN, GSTIN, FSSAI, support phone and email, grievance officer, from Console > Company.
 * missing: "hide" leaves out what is not given yet (the footer); "say" writes "To be added" (About).
 */
export function CompanyFacts({ company, missing = "hide", className = "" }: { company: Company; missing?: "hide" | "say"; className?: string }) {
  const facts = companyFactsOf(company).filter((f) => f.value || missing === "say");
  return (
    <div className={className}>
      <p className="font-semibold">{companyLineOf(company)}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {facts.map((f) => (
          <div key={f.key} className="contents">
            <dt className="text-muted">{f.label}</dt>
            <dd className="break-words">
              {f.value ? (f.key === "email" ? <a href={`mailto:${f.value}`} className="hover:text-primary-ink">{f.value}</a> : f.value) : word("common.toBeAdded")}
            </dd>
          </div>
        ))}
      </dl>
      {trademarkNoteOf(company) ? <p className="mt-2 text-caption text-muted">{trademarkNoteOf(company)}</p> : null}
    </div>
  );
}
