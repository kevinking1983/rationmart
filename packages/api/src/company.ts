import { companyFromDetails, PRIVACY_NOTICE_VERSION, type Company, type TrademarkStatus } from "@ration/shared";

import type { Client } from "./client";

export const createCompanyApi = (client: Client) => ({
  /** Company and brand details for legal, about and contact pages (falls back to the built-in values). */
  get: async (brand = "RATION"): Promise<Company> => {
    const { data, error } = await client.rpc("company_details", { p_brand: brand });
    if (error) throw error;
    return companyFromDetails(data);
  },
});

/** For database functions newer than the generated types. */
type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client) => (client as unknown as { rpc: UntypedRpc }).rpc.bind(client);

export type RegistrationKind = "gstin" | "fssai" | "tan" | "pan" | "cin" | "udyam" | "trade_licence" | "tcs_gstin";

export const REGISTRATION_LABEL: Record<RegistrationKind, string> = {
  gstin: "GSTIN",
  cin: "CIN",
  fssai: "FSSAI licence (company)",
  pan: "PAN",
  tan: "TAN",
  udyam: "Udyam",
  trade_licence: "Trade licence",
  tcs_gstin: "GSTIN for TCS (e-commerce)",
};

export interface CompanyRegistration {
  id: string;
  kind: RegistrationKind;
  number: string;
  state_code: string | null;
  valid_from: string;
  valid_to: string | null;
  notes: string | null;
  current: boolean;
}

export interface CompanyStore {
  id: string;
  name: string;
  code: string;
  kind: "dark_store" | "godown";
  fssai_number: string | null;
  fssai_valid_to: string | null;
  gstin: string | null;
}

/** A merchant account: identifiers only (never a key or secret). */
export interface PaymentAccount {
  id: string;
  provider: "cashfree" | "razorpay";
  label: string;
  merchant_id: string | null;
  mode: "test" | "live";
  valid_from: string;
  valid_to: string | null;
  current: boolean;
}

/** Everything the Company page shows (admin_company; the Books' copy has no log). */
export interface CompanyInfo {
  entity: { id: string; code: string; legal_name: string; entity_type: string; registered_address: string | null; state_code: string | null; email: string | null; phone: string | null; website: string | null; fssai_applied?: boolean };
  brand: {
    id: string;
    code: string;
    name: string;
    website: string | null;
    support_email: string | null;
    support_phone: string | null;
    support_whatsapp: string | null;
    grievance_officer_name: string | null;
    grievance_officer_email: string | null;
    grievance_officer_phone: string | null;
    /** RationMart™ while applied for, ® once registered (0113). */
    trademark?: TrademarkStatus;
  };
  registrations: CompanyRegistration[];
  stores: CompanyStore[];
  payment_accounts: PaymentAccount[];
  log?: { at: string; what: string; by_name: string | null }[];
}

export type CompanyField =
  | "legal_name"
  | "registered_address"
  | "state_code"
  | "email"
  | "phone"
  | "website"
  | "support_email"
  | "support_phone"
  | "support_whatsapp"
  | "grievance_officer_name"
  | "grievance_officer_email"
  | "grievance_officer_phone";

/** The Company page (admins): the company, its registrations, stores' FSSAI and payment accounts. */
export const createCompanyAdminApi = (client: Client) => ({
  get: async (): Promise<CompanyInfo> => {
    const { data, error } = await rpc(client)("admin_company");
    if (error) throw error;
    return data as CompanyInfo;
  },
  /** Saves the given fields; an empty string clears one. trademark and fssai_applied: the brand's mark and "FSSAI applied for" (0113). */
  save: async (fields: Partial<Record<CompanyField, string>> & { trademark?: TrademarkStatus; fssai_applied?: boolean }): Promise<CompanyInfo> => {
    const { data, error } = await rpc(client)("admin_company_save", { p: fields });
    if (error) throw error;
    return data as CompanyInfo;
  },
  /** A registration from a date (and to one, e.g. an FSSAI licence's expiry); the one before it ends the day before. */
  addRegistration: async (r: { kind: RegistrationKind; number: string; validFrom: string; validTo?: string | null; notes?: string | null }): Promise<string> => {
    const { data, error } = await rpc(client)("admin_registration_add", { p_kind: r.kind, p_number: r.number, p_valid_from: r.validFrom, p_valid_to: r.validTo || null, p_notes: r.notes || null });
    if (error) throw error;
    return data as string;
  },
  updateRegistration: async (r: { id: string; number: string; validFrom: string; validTo?: string | null; notes?: string | null }): Promise<void> => {
    const { error } = await rpc(client)("admin_registration_update", { p_id: r.id, p_number: r.number, p_valid_from: r.validFrom, p_valid_to: r.validTo || null, p_notes: r.notes || null });
    if (error) throw error;
  },
  /** A RATION location's FSSAI licence and expiry (empty number clears it). */
  setStoreFssai: async (storeId: string, number: string, validTo: string | null): Promise<void> => {
    const { error } = await rpc(client)("admin_store_fssai", { p_store_id: storeId, p_number: number, p_valid_to: validTo || null });
    if (error) throw error;
  },
  /** Records a merchant account (identifiers only). */
  addPaymentAccount: async (a: { provider: "cashfree" | "razorpay"; merchantId: string; mode: "test" | "live"; validFrom: string; label?: string | null }): Promise<string> => {
    const { data, error } = await rpc(client)("admin_payment_account_add", { p_provider: a.provider, p_merchant_id: a.merchantId, p_mode: a.mode, p_valid_from: a.validFrom, p_label: a.label || null });
    if (error) throw error;
    return data as string;
  },
  endPaymentAccount: async (id: string, validTo: string): Promise<void> => {
    const { error } = await rpc(client)("admin_payment_account_end", { p_id: id, p_valid_to: validTo });
    if (error) throw error;
  },
});

/** Readable messages for the Company page's refusals (null: not one of them). */
export const describeCompanyError = (code: string): string | null =>
  ({
    BAD_GSTIN: "A GSTIN is 15 characters, for example 36ABCDE1234F1Z5.",
    BAD_FSSAI: "An FSSAI licence number is 14 digits.",
    BAD_CIN: "A CIN is 21 characters, for example U12345TG2025PTC123456.",
    BAD_PAN: "A PAN is 10 characters, for example ABCDE1234F.",
    BAD_TAN: "A TAN is 10 characters, for example HYDA12345B.",
    BAD_NUMBER: "Check the number.",
    BAD_DATES: "The end date cannot be before the start date.",
    BAD_PHONE: "Enter a phone number of 10 to 13 digits.",
    BAD_EMAIL: "Check the email address.",
    BAD_WEBSITE: "A website starts with https://",
    BAD_STATE_CODE: "The state code is the GST state's two digits (36 is Telangana).",
    BAD_MERCHANT_ID: "Enter the merchant ID only (letters, digits, - _ .), never a key or secret.",
    LEGAL_NAME_REQUIRED: "The legal name is needed.",
    BAD_TRADEMARK: "Choose not applied, applied for or registered.",
    ALREADY_RECORDED: "That registration is already recorded from that date.",
    STORE_NOT_FOUND: "That location is no longer there.",
  })[code] ?? null;

/** One person's agreement to the privacy notice (0113). */
export interface PrivacyNoticeAck {
  version: string;
  agreed_at: string;
  via: "web" | "app" | "delivery_app";
}

/**
 * The privacy notice at first login (DPDP Act): whether the person agreed to the current version,
 * and "I agree" (the time is saved on the server, once per version).
 */
export const createPrivacyNoticeApi = (client: Client) => ({
  mine: async (): Promise<PrivacyNoticeAck | null> => {
    const { data, error } = await rpc(client)("my_privacy_notice");
    if (error) throw error;
    return (data as PrivacyNoticeAck | null) ?? null;
  },
  agree: async (via: PrivacyNoticeAck["via"], version: string = PRIVACY_NOTICE_VERSION): Promise<PrivacyNoticeAck> => {
    const { data, error } = await rpc(client)("privacy_notice_agree", { p_version: version, p_via: via });
    if (error) throw error;
    return data as PrivacyNoticeAck;
  },
  /** Admins and support: when a customer agreed to which notice. */
  forPerson: async (userId: string): Promise<PrivacyNoticeAck[]> => {
    const { data, error } = await rpc(client)("admin_privacy_notice_acks", { p_user_id: userId });
    if (error) throw error;
    return (data as PrivacyNoticeAck[] | null) ?? [];
  },
});

/** Whether a saved agreement covers the current notice (a new version asks again). */
export const privacyNoticeAgreed = (ack: PrivacyNoticeAck | null, version: string = PRIVACY_NOTICE_VERSION): boolean => !!ack && ack.version >= version;
