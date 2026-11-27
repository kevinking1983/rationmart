/**
 * The legal entity behind the RationMart brand, shown on the website, in the apps and on invoices.
 * The live values come from the database (core.legal_entities, core.brands, core.registrations
 * through public.company_details); COMPANY is the fallback when it cannot be reached. Cashfree,
 * the DLT portal, Google and the app stores check these against the company's KYC documents, so
 * keep them exactly as registered. null = not provided yet; screens hide it or say "to be added".
 */

/** The brand (decided 26 Nov 2026): the website, both apps, bills and messages say this. */
export const BRAND = "RationMart";
/** The delivery app's name on the phone (the test builds add " Test"). */
export const DELIVERY_APP_NAME = `${BRAND} Delivery`;

/**
 * The trademark's state, set on Console > Company: "applied" shows RationMart™ (the application
 * was filed on 26 Nov 2026), "registered" shows RationMart® (only once the registration is granted).
 */
export type TrademarkStatus = "none" | "applied" | "registered";

export interface Company {
  brand: string;
  legalName: string;
  website: string;
  supportEmail: string;
  /** Support WhatsApp/phone in E.164 without "+", e.g. "919876543210". */
  supportPhone: string | null;
  registeredAddress: string | null;
  cin: string | null;
  gstin: string | null;
  fssai: string | null;
  /** The company's FSSAI licence is applied for and its number not issued yet ("Applied for" until it is). */
  fssaiApplied: boolean;
  trademark: TrademarkStatus;
  /** Grievance officer required by the Consumer Protection (E-Commerce) Rules, 2020 (name may be empty while only the address is set). */
  grievanceOfficer: { name: string; email: string; phone: string } | null;
}

export const COMPANY: Company = {
  brand: BRAND,
  legalName: "Z Rainbow Pride Private Limited",
  website: "https://rationmart.in",
  supportEmail: "support@rationmart.in",
  supportPhone: null,
  registeredAddress: null,
  cin: null,
  gstin: null,
  fssai: null,
  fssaiApplied: true,
  trademark: "applied",
  grievanceOfficer: { name: "", email: "grievance@rationmart.in", phone: "" },
};

interface CompanyDetails {
  brand?: string | null;
  legal_name?: string | null;
  website?: string | null;
  support_email?: string | null;
  support_phone?: string | null;
  registered_address?: string | null;
  cin?: string | null;
  gstin?: string | null;
  fssai?: string | null;
  fssai_applied?: boolean | null;
  trademark?: string | null;
  grievance_officer?: { name?: string | null; email?: string | null; phone?: string | null } | null;
}

const TRADEMARKS: TrademarkStatus[] = ["none", "applied", "registered"];

/** Maps public.company_details() to Company, keeping the fallback for anything not set yet. */
export const companyFromDetails = (raw: unknown, fallback: Company = COMPANY): Company => {
  const d = (raw && typeof raw === "object" ? raw : {}) as CompanyDetails;
  const g = d.grievance_officer;
  return {
    brand: d.brand ?? fallback.brand,
    legalName: d.legal_name ?? fallback.legalName,
    website: d.website ?? fallback.website,
    supportEmail: d.support_email ?? fallback.supportEmail,
    supportPhone: d.support_phone ?? fallback.supportPhone,
    registeredAddress: d.registered_address ?? fallback.registeredAddress,
    cin: d.cin ?? fallback.cin,
    gstin: d.gstin ?? fallback.gstin,
    fssai: d.fssai ?? fallback.fssai,
    fssaiApplied: typeof d.fssai_applied === "boolean" ? d.fssai_applied : fallback.fssaiApplied,
    trademark: TRADEMARKS.includes(d.trademark as TrademarkStatus) ? (d.trademark as TrademarkStatus) : fallback.trademark,
    grievanceOfficer: g && (g.name || g.email) ? { name: g.name ?? "", email: g.email ?? "", phone: g.phone ?? "" } : fallback.grievanceOfficer,
  };
};

/** The brand with its trademark sign: RationMart™ while applied for, RationMart® once registered. */
export const brandMark = (c: Pick<Company, "brand" | "trademark"> = COMPANY): string =>
  `${c.brand}${c.trademark === "registered" ? "®" : c.trademark === "applied" ? "™" : ""}`;

/** The one brand line, everywhere (Cashfree's name check, the SMS sender's brand proof). */
export const companyLineOf = (c: Pick<Company, "brand" | "legalName">): string => `${c.brand}, a brand of ${c.legalName}`;
export const companyLine = companyLineOf(COMPANY);

/** The trademark note under the brand line ("" when there is no trademark to mention). */
export const trademarkNoteOf = (c: Pick<Company, "brand" | "legalName" | "trademark">): string =>
  c.trademark === "registered"
    ? `${c.brand}® is a registered trademark of ${c.legalName}.`
    : c.trademark === "applied"
      ? `${c.brand}™ is a trademark of ${c.legalName} (registration applied for).`
      : "";

export const formatSupportPhone = (p: string) => `+${p.slice(0, 2)} ${p.slice(2, 7)} ${p.slice(7)}`;

/** A phone as stored (digits, 91 first) for reading: +91 98765 43210. */
const shownPhone = (p: string) => (/^91[0-9]{10}$/.test(p) ? formatSupportPhone(p) : `+${p}`);

/** The FSSAI line: the number once issued, "Applied for" while the application waits, else nothing. */
export const fssaiTextOf = (c: Pick<Company, "fssai" | "fssaiApplied">): string | null => c.fssai ?? (c.fssaiApplied ? "Applied for (number to follow)" : null);

/** The grievance officer as one line ("Name, email, phone"), or null when none is set. */
export const grievanceTextOf = (c: Pick<Company, "grievanceOfficer">): string | null => {
  const g = c.grievanceOfficer;
  if (!g) return null;
  const parts = [g.name, g.email, g.phone ? shownPhone(g.phone) : ""].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
};

export interface CompanyFact {
  key: "address" | "cin" | "gstin" | "fssai" | "phone" | "email" | "grievance";
  label: string;
  /** null: not given yet (the page decides whether to hide it or say "to be added"). */
  value: string | null;
}

/**
 * The company details every page shows (footer, About, Contact, both apps): registered office,
 * CIN, GSTIN, FSSAI, support phone and email, grievance officer. The owner fills them on Console >
 * Company; the screens show what is set.
 */
export const companyFactsOf = (c: Company): CompanyFact[] => [
  { key: "address", label: "Registered office", value: c.registeredAddress },
  { key: "cin", label: "CIN", value: c.cin },
  { key: "gstin", label: "GSTIN", value: c.gstin },
  { key: "fssai", label: "FSSAI licence", value: fssaiTextOf(c) },
  { key: "phone", label: "Support phone", value: c.supportPhone ? shownPhone(c.supportPhone) : null },
  { key: "email", label: "Support email", value: c.supportEmail || null },
  { key: "grievance", label: "Grievance officer", value: grievanceTextOf(c) },
];
