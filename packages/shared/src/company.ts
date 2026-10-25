/**
 * The legal entity behind the RATION brand, shown on the website, in the apps and on invoices.
 * The live values come from the database (core.legal_entities, core.brands, core.registrations
 * through public.company_details); COMPANY is the fallback when it cannot be reached. Razorpay,
 * Meta and the app stores check these against the company's KYC documents, so keep them exactly
 * as registered. null = not provided yet; screens show "to be added".
 */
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
  /** Grievance officer required by the Consumer Protection (E-Commerce) Rules, 2020. */
  grievanceOfficer: { name: string; email: string; phone: string } | null;
}

export const COMPANY: Company = {
  brand: "RATION",
  legalName: "Z Rainbow Pride Private Limited",
  website: "https://ration.zrainbowpride.com",
  supportEmail: "ration.support@zrainbowpride.com",
  supportPhone: null,
  registeredAddress: null,
  cin: null,
  gstin: null,
  fssai: null,
  grievanceOfficer: null,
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
  grievance_officer?: { name?: string | null; email?: string | null; phone?: string | null } | null;
}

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
    grievanceOfficer: g?.name ? { name: g.name, email: g.email ?? "", phone: g.phone ?? "" } : fallback.grievanceOfficer,
  };
};

export const companyLineOf = (c: Company) => `${c.brand} is a brand of ${c.legalName}.`;
export const companyLine = companyLineOf(COMPANY);
export const formatSupportPhone = (p: string) => `+${p.slice(0, 2)} ${p.slice(2, 7)} ${p.slice(7)}`;
