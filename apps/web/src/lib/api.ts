"use client";

import { createDiscoverApi, createDishesApi, createFamilyCartApi, createForOthersApi, createNotifierApi } from "@ration/api";
import { createPricingApi } from "@ration/api";
// b2border build (0151)
import { createB2bOrdersApi } from "@ration/api";
// b2bbill build (0155)
import { createStatementApi, createTaxInvoiceApi } from "@ration/api";
// messages build (0186).
import { createMessagesApi } from "@ration/api";
import { createAccountApi, createAddressesApi, createAiApi, createAiReportsApi, createB2bApi, createBillApi, createCatalogApi, createCompanyApi, createCouponsApi, createLaunchApi, createOrdersApi, createPreferencesApi, createPrivacyNoticeApi, createProfileApi, createSectionsApi, createSourcesApi, createStoresApi, createSupportApi, createUspApi } from "@ration/api";

import { supabase } from "./supabase";

export const catalogApi = createCatalogApi(supabase);
export const storesApi = createStoresApi(supabase);
export const addressesApi = createAddressesApi(supabase);
export const couponsApi = createCouponsApi(supabase);
export const ordersApi = createOrdersApi(supabase);
/** The bill for every order (0077). */
export const billApi = createBillApi(supabase);
export const profileApi = createProfileApi(supabase);
// sources build (0190): a link's label handed to the account, and "How did you hear about us?".
export const sourcesApi = createSourcesApi(supabase);
export const sectionsApi = createSectionsApi(supabase);
export const b2bApi = createB2bApi(supabase);
export const supportApi = createSupportApi(supabase);
export const preferencesApi = createPreferencesApi(supabase);
/** AI suggestions: shown labelled as AI; the customer decides what goes in the cart. */
export const aiApi = createAiApi(supabase);
/** Telugu/Hindi names, list matching, basket suggestions, the monthly plan and freshness (fixed rules, not AI). */
export const uspApi = createUspApi(supabase);
/** Adding a phone number later (accounts made without one) and "please update". */
export const launchApi = createLaunchApi(supabase);
/** Deleting the account (0112): asked here or in the app, emptied after the grace days. */
export const accountApi = createAccountApi(supabase);
/** Report on an AI answer (0112): goes to Console > AI features > AI reports. */
export const aiReportsApi = createAiReportsApi(supabase);
/** The privacy notice at first login (0113): whether the customer agreed, and "I agree". */
/** The company and brand (Console > Company): the bill's brand mark. */
export const companyApi = createCompanyApi(supabase);
export const privacyNoticeApi = createPrivacyNoticeApi(supabase);

// w-account build (wave 2): the redesign's data for checkout, Account and the family cart.
/** Orders for family or someone else, sharing an order, asking for a location (0120, docs/for-others.md). */
export const forOthersApi = createForOthersApi(supabase);
/** The family cart (0122, docs/family-cart.md). */
export const familyCartApi = createFamilyCartApi(supabase);
/** Account's savings, monthly list, rating card, notification choices and product requests (0118). */
export const discoverApi = createDiscoverApi(supabase);
/** "Making sambar? You're 2 items away" in the cart (0119). */
export const dishesApi = createDishesApi(supabase);
// pricing build (0141): each store's fees and minimum order (Console > Pricing and margins).
export const pricingApi = createPricingApi(supabase);
/** notify build (0143): a reminder's link opened (noted once), and the smart monthly list. */
export const notifierApi = createNotifierApi(supabase);
/** messages build (0186, point 150): Account > Messages (the customer's own messages; read from the server each time). */
export const messagesApi = createMessagesApi(supabase);
/** b2border build (0151): business details, delivery times, standing orders, order again. */
export const b2bOrdersApi = createB2bOrdersApi(supabase);
/** b2bbill build (0155): the GST tax invoice of a delivered B2B order ("Download tax invoice"). */
export const taxInvoiceApi = createTaxInvoiceApi(supabase);
// statement build (0193, point 154): Account > Statements (the statement PDF, the CSV for Excel, all the invoices).
export const statementApi = createStatementApi(supabase);

export const queryKeys = {
  profile: (userId: string) => ["profile", userId] as const,
  addresses: (userId: string) => ["addresses", userId] as const,
  /** Per location: a B2B shop arranges its own categories. */
  categories: (storeId: string | null) => ["categories", storeId ?? "ration"] as const,
  banners: ["banners"] as const,
  products: (storeId: string, scope = "all") => ["products", storeId, scope] as const,
  product: (storeId: string, slug: string) => ["product", storeId, slug] as const,
  search: (storeId: string, q: string) => ["search", storeId, q] as const,
  orders: (userId: string) => ["orders", userId] as const,
  order: (orderId: string) => ["order", orderId] as const,
  wallet: (userId: string) => ["wallet", userId] as const,
  coupons: ["coupons"] as const,
  sections: (userId: string) => ["sections", userId] as const,
  slots: (storeId: string) => ["slots", storeId] as const,
  retailers: (lat: number, lng: number) => ["retailers", lat.toFixed(4), lng.toFixed(4)] as const,
  business: (userId: string) => ["business", userId] as const,
  photoRequests: (userId: string) => ["photo-requests", userId] as const,
  supportPlaybooks: ["support-playbooks"] as const,
  supportSettings: ["support-settings"] as const,
  myTickets: (userId: string) => ["support-tickets", userId] as const,
  ticket: (ticketId: string) => ["support-ticket", ticketId] as const,
  supportPhoto: (path: string) => ["support-photo", path] as const,
  preferences: (userId: string) => ["preferences", userId] as const,
  memory: (userId: string) => ["memory", userId] as const,
  neverSubstitute: (userId: string, productId: string) => ["never-substitute", userId, productId] as const,
};
