"use client";

import { createAdminApi, createBillApi, createCompanyAdminApi, createPrivacyNoticeApi, createDoorApi, createStoreControlApi, createAiApi, createOwnerSettingsApi, createDefaultListsApi, createUspApi, createAdminToolsApi, createPartnerApi, createPurchasingApi, createReportsApi, createSubstitutionsApi, describePurchasingError, createProfileApi, createSupportApi, createSupportDeskApi, describePartnerError, describeSupportError, errorMessage, type StoreRow, type TicketStatus } from "@ration/api";
import { formatInr, type PaymentMethod } from "@ration/shared";
import { createOpsApi } from "@ration/api";
import { createAnalyticsApi } from "@ration/api";
import { createSizesApi, describeSizesError } from "@ration/api";
import { createShelfApi, describeShelfError } from "@ration/api";
import { createPricesApi, describePricesError } from "@ration/api";
import { createBrowseApi } from "@ration/api";
import { createControlsApi, describeControlsError, type WalletCreditSettings } from "@ration/api";
// reviewers build (0112): account deletions and reports on AI answers.
import { createAccountApi, createAiReportsApi } from "@ration/api";
import { createProductDetailsApi, describeDetailsError } from "@ration/api";
// discover build (0118): home rows settings, product requests, the customer's rating of an order.
import { createDiscoverApi, createHomeApi } from "@ration/api";
// photocall build (0121): handwritten list orders (always call, the AI's lines decided per line).
import { createPhotoCallApi, describePhotoCallError } from "@ration/api";
// dishes build (0119): the recipe book and the festival planner.
import { createDishesAdminApi, describeDishesError } from "@ration/api";

// pricing build (0141).
import { createPricingApi } from "@ration/api";
// reports build (0142).
import { createReportsNextApi } from "@ration/api";
// b2bbill build (0155)
import { createStatementApi, createTaxInvoiceApi } from "@ration/api";
// speed build (0152): Settings > Speed targets, Reports > Speed, the catalogue purge alert.
import { createSpeedApi } from "@ration/api";
// signals build (0181): real figures beside the estimates.
import { createRealFiguresApi } from "@ration/api";
// search build (0191): Reports > Search quality and the AI's words for searches that find nothing.
import { createSearchQualityApi, describeSearchWordError } from "@ration/api";

import { describeBannedGoodsError } from "./banned-goods";
import { supabase } from "./supabase";

export const admin = createAdminApi(supabase);
export const profileApi = createProfileApi(supabase);
/** Admins: Close now / Open now, the store open/close log, and lost authenticators (two-step login). */
export const storeControl = createStoreControlApi(supabase);
/** Admins: the Company page (registrations with their dates, stores' FSSAI, payment accounts). */
export const company = createCompanyAdminApi(supabase);
/** The privacy notice at first login (0113): when a person agreed to which version. */
export const privacyNotices = createPrivacyNoticeApi(supabase);
/** Order work at one location: the Partner area (retailers) and the Ops pages (RATION staff). */
export const partner = createPartnerApi(supabase);
/** The Support desk (support agents and admins), and the playbooks and settings it reads. */
export const desk = createSupportDeskApi(supabase);
export const supportApi = createSupportApi(supabase);
/** Admin-only: the Console's settings and the unmet-demand report. */
export const tools = createAdminToolsApi(supabase);
export const purchasing = createPurchasingApi(supabase);
export const subs = createSubstitutionsApi(supabase);
export const reports = createReportsApi(supabase);
/** AI suggestions: recommend only; a person accepts, edits or rejects (CLAUDE.md). */
export const ai = createAiApi(supabase);
/** Account deletion requests (People > Account deletions, 0112): waiting, erased, kept. */
export const accounts = createAccountApi(supabase);
/** Customers' reports of AI answers (AI features > AI reports, 0112). */
export const aiReports = createAiReportsApi(supabase);
/** Customer words (Telugu/Hindi), item names, ration plan staples and freshness rules. */
export const usp = createUspApi(supabase);
/** The starting listings per section (active and backup), and filling a location from them. */
export const defaultLists = createDefaultListsApi(supabase);
/** The company owner's switches (Settings > Owner settings): customer ordering and the app versions. */
export const ownerSettings = createOwnerSettingsApi(supabase);
/** The packer's assistant (order page while packing): picking list, commands, substitutes, stock checks. */
export const ops = createOpsApi(supabase);
/** Forecasts, delivery-time estimates, alerts and price sensitivity (AI features that run in the database; they serve, people decide). */
export const analytics = createAnalyticsApi(supabase);
/** At the door (0073): the rules, the record on each order, flags, dues and riders' SOS alerts. */
export const door = createDoorApi(supabase);
/** The bill for every order (0077). */
export const bills = createBillApi(supabase);
/** Sizes under one product and the loose basins' leeway (fixed settings the team controls, not AI). */
export const sizes = createSizesApi(supabase);
/** Real prices: the price review file, market prices, price suggestions (AI), price areas, guard limits. */
export const prices = createPricesApi(supabase);
/** Errors from price suggestions and the price settings. */
export const describePriceError = (e: unknown): string => describePricesError(errorMessage(e)) ?? describeError(e);
/** Errors from the Sizes and Loose stock leeway pages. */
export const describeSizeError = (e: unknown): string => describeSizesError(errorMessage(e)) ?? describeError(e);
/** The weekly shelf guide (AI: admins accept, change or reject; store staff see the accepted lists and tick Done). */
export const shelf = createShelfApi(supabase);
/** Errors from the Shelf guide page. */
export const describeShelfGuideError = (e: unknown): string => describeShelfError(errorMessage(e)) ?? describeError(e);

/** Ratings shown, product photos and the "deliver here" waitlist (0084): settings, the map, notifying an area. */
export const browse = createBrowseApi(supabase);
/** Console controls (0087): low-stock levels and alerts, payment options and figures, wallet credit, login codes, missing-item rule. */
export const controls = createControlsApi(supabase);
/**
 * hunt-console (0135): Settings > Wallet credit by admins reads its saved limits with a read of its
 * own (admins only). Here rather than in @ration/api's controls so this build stays on the shared
 * package as it is; it can move there at merge.
 */
export const walletCreditLimits = async (): Promise<WalletCreditSettings> => {
  const { data, error } = await (supabase as unknown as { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("admin_wallet_credit_settings");
  if (error) throw error;
  return data as WalletCreditSettings;
};
/** Errors from the Console controls. */
export const describeControlError = (e: unknown): string => describeControlsError(errorMessage(e)) ?? describeError(e);

/** Product details the law requires (0109): "Researched, to review" marks, To review, shelf life by kind. */
export const productDetails = createProductDetailsApi(supabase);
/** Errors from the product details screens. */
export const describeDetailError = (e: unknown): string => describeDetailsError(errorMessage(e)) ?? describeError(e);
// discover build (0118).
export const discover = createDiscoverApi(supabase);
// home build (0148): Settings > Home rows' hero words by the day, the prepared packages and Rebuild now.
export const homePackages = createHomeApi(supabase).admin;

/** Handwritten list orders (0121, photocall build): the call, the executive's lines, Settings > Handwritten lists. */
export const photoCalls = createPhotoCallApi(supabase);
/** Errors on Photo orders: the call's wording first, then the work errors. */
export const describePhotoError = (e: unknown): string => {
  const m = describePhotoCallError(e);
  return m === errorMessage(e) ? describeWorkError(e) : m;
};

/** The recipe book and festivals (0119, Console > Dishes and Festivals): fixed rules on customers' own purchases, not AI. */
export const dishesAdmin = createDishesAdminApi(supabase);
/** Errors from the Dishes and Festivals pages. */
export const describeDishError = (e: unknown): string => describeDishesError(errorMessage(e)) ?? describeError(e);

export const qk = {
  dashboard: (storeId: string | null) => ["dashboard", storeId ?? "all"] as const,
  orders: (storeId: string | null, active: boolean) => ["admin-orders", storeId ?? "all", active] as const,
  order: (id: string) => ["admin-order", id] as const,
  stores: ["admin-stores"] as const,
  products: ["admin-products"] as const,
  inventory: (storeId: string) => ["admin-inventory", storeId] as const,
  categories: ["admin-categories"] as const,
  coupons: ["admin-coupons"] as const,
  banners: ["admin-banners"] as const,
  riders: ["admin-riders"] as const,
  customers: ["admin-customers"] as const,
  sections: ["admin-sections"] as const,
  invites: ["admin-invites"] as const,
  waitlist: ["admin-waitlist"] as const,
  slotWindows: (storeId: string) => ["admin-slot-windows", storeId] as const,
  /** Without a product this is a prefix of every product's key, so invalidating it refreshes the whole location. */
  stockMovements: (storeId: string, productId?: string) => (productId ? ["admin-stock-movements", storeId, productId] : ["admin-stock-movements", storeId]) as readonly string[],
  retailerMembers: (storeId: string) => ["admin-retailer-members", storeId] as const,
  cash: (storeId: string | null, day: string) => ["admin-cash", storeId ?? "all", day] as const,
  myShops: (userId: string) => ["partner-shops", userId] as const,
  /** Without a group this is a prefix of every list at the location. */
  locationOrders: (storeId: string, group?: string) => (group ? ["location-orders", storeId, group] : ["location-orders", storeId]) as readonly string[],
  orderContact: (orderId: string) => ["order-contact", orderId] as const,
  listing: (storeId: string) => ["location-listing", storeId] as const,
  photoQueue: (storeId: string) => ["photo-queue", storeId] as const,
  photoUrl: (path: string) => ["photo-url", path] as const,
  photoRequest: (id: string) => ["photo-request", id] as const,
  /** Without arguments this is a prefix of every inbox list. */
  supportInbox: (statuses?: readonly TicketStatus[], assignee?: string | null, kind?: string | null) =>
    (statuses ? ["support-inbox", statuses.join(","), assignee ?? "all", kind ?? "all"] : ["support-inbox"]) as readonly string[],
  supportTicket: (id: string) => ["support-ticket", id] as const,
  /** A linked ticket's number, by id. */
  supportTicketNumber: (id: string | null) => ["support-ticket-number", id ?? ""] as const,
  /** Without a status this is a prefix of both lists (and the pending count in the menu). */
  supportApprovals: (status?: "pending" | "decided") => (status ? ["support-approvals", status] : ["support-approvals"]) as readonly string[],
  supportAgents: ["support-agents"] as const,
  supportPlaybooks: ["support-playbooks"] as const,
  supportSettings: ["support-settings"] as const,
  supportAgentSettings: ["support-agent-settings"] as const,
  supportHeartbeat: ["support-heartbeat"] as const,
  storeTickets: (storeId: string | null) => ["store-tickets", storeId ?? "all"] as const,
  storeTicket: (id: string) => ["store-ticket", id] as const,
  stockAt: (storeId: string, productId: string) => ["stock-at", storeId, productId] as const,
  adminSettings: ["admin-settings"] as const,
  isOwner: ["is-owner"] as const,
  ordering: ["ordering-settings"] as const,
  appStatuses: ["app-statuses"] as const,
};

export const KIND_LABEL: Record<StoreRow["kind"], string> = {
  dark_store: "Dark store · 10 min",
  godown: "Godown · 2 day",
  retailer: "Retailer · B2B",
};

export const ROLE_LABEL: Record<string, string> = {
  customer: "Customer",
  rider: "Rider",
  store_staff: "Store staff",
  support: "Support",
  partner: "Retailer staff",
  admin: "Admin",
  accountant: "Accountant (CA)",
};

export const CHANNEL_LABEL: Record<string, string> = { ten_min: "10-minute", two_day: "2-day slot", b2b: "B2B", morning: "Morning" };

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cod: "Pay on delivery (cash or UPI)",
  upi: "Online · UPI",
  card: "Online · card",
  netbanking: "Online · net banking",
  wallet: "Online · wallet",
  ration_wallet: "RATION wallet",
};

export const describeError = (e: unknown): string => {
  const m = errorMessage(e);
  // Banned goods (0110): refused names and medicines without the OTC mark.
  const banned = describeBannedGoodsError(m);
  if (banned) return banned;
  const map: Record<string, string> = {
    FORBIDDEN: "You do not have permission to do that.",
    INVALID_TRANSITION: "That status change is not allowed.",
    NOT_A_RIDER: "That user is not a rider.",
    LAST_ADMIN: "There must be at least one admin.",
    OWNER_PROTECTED: "That is the company owner's account: only the owner can change it.",
    ORDER_NOT_CANCELLABLE: "This order can no longer be cancelled.",
    PRICE_ABOVE_MRP: "The store price cannot be above the MRP.",
    NOT_A_RATION_LOCATION: "Stock can only be recorded at RATION dark stores and godowns.",
    BAD_REQUEST: "Check the details: quantities must be more than 0 and a transfer needs two different locations.",
    INVALID_QUANTITY: "Enter a whole number, 0 or more.",
    USER_NOT_FOUND: "No RATION account uses that number. Ask them to log in to the RATION app or website once first, then add them again.",
    ROLE_CONFLICT: "That number has a role that cannot work at this location (for example rider, support, admin, or staff of another kind). Their role has to change first.",
    LOCATION_REQUIRED: "Choose the dark store or godown this person works at.",
    NOT_A_RETAILER: "Staff can only be added to retailer stores.",
    INVALID_PHONE: "Enter a 10-digit Indian mobile number.",
    UNAUTHENTICATED: "Please log in again.",
    CANNOT_REMOVE_SELF: "You cannot remove yourself.",
    GSTIN_REQUIRED: "A B2B shop needs its GSTIN; it cannot be removed.",
    REASON_REQUIRED: "Enter the reason.",
    NOT_AN_OPTION: "That item is not a replacement in stock here.",
    SHOP_ITEM: "That item belongs to another shop.",
    INVALID_SETTING: "That setting is not allowed.",
    CLOSED_BY_RATION: "Closed by RATION. Contact RATION to reopen.",
    NOT_FOUND: "That is no longer there. Refresh the page.",
    // Store operations (0088).
    ITEMS_NOT_CHECKED: "Check items first: every line must be scanned or counted (cold lines packed in the insulated bag, short-life lines with their expiry typed) before the order leaves.",
    ARRIVED_COLD_ASK: "This is a cold item: say whether it arrived cold.",
    HAS_BARCODE: "This item has a barcode: scan it, or type the barcode if it is damaged.",
    ROAD_MAP_OFF: "Road map engine is off: plan not released.",
    LAST_ITEM: "That is the order's last item. Cancel the order instead.",
    BAD_HOURS: "Enter the opening and closing times as hours and minutes, for example 08:00 and 21:30.",
    ALREADY_CLOSED: "The shop is closed already. Open it first, or keep it closed.",
    // riders build (0163): giving a rider by hand; correcting a handover.
    ORDER_PICKED_UP: "The order has left the store with its rider: the rider can no longer be changed.",
    RIDER_NOT_FOR_STORE: "That rider does not deliver for this store.",
    NO_CHANGE: "That is the amount already recorded.",
    // cash build (0171): a rider paused by an admin (cash above the limit) gets no new orders.
    RIDER_PAUSED: "This rider is paused by an admin (cash above the limit) and cannot get new orders.",
  };
  if (/^ARRIVED_COLD_ASK:/.test(m)) return `${m.slice("ARRIVED_COLD_ASK:".length)} is a cold item: say whether it arrived cold.`;
  const hasRole = /^ALREADY_HAS_ROLE:(\w+)$/.exec(m);
  if (hasRole) return `That number already has the ${ROLE_LABEL[hasRole[1]] ?? hasRole[1]} role.`;
  const choice = /^CUSTOMER_CHOICE:(.+)$/.exec(m);
  // checkout build (0176): no swap without a call; the call is recorded under "The customer said".
  if (choice) return `${choice[1]}, then record what they said.`;
  // riders build (0163, R12): a handover never more than the cash the rider holds.
  const held = /^MORE_THAN_HELD:(\d+)$/.exec(m);
  if (held) return `That is more than the cash this rider holds (${formatInr(Number(held[1]))}). Check the amount.`;
  const reserved = /^STOCK_BELOW_RESERVED:(\d+)$/.exec(m);
  if (reserved) return `Stock cannot go below ${reserved[1]}, the quantity held for open orders.`;
  if (/delivery_slot_windows_store_id_start_time_key/.test(m)) return "This godown already has a slot starting at that time.";
  if (/products_barcode_idx/.test(m)) return "Another product already has this barcode.";
  if (/products_barcode_check/.test(m)) return "A barcode is 8 to 14 digits.";
  if (/stores_gstin_check/.test(m)) return "Enter a valid 15-character GSTIN (for example 29ABCDE1234F1Z5).";
  if (/stores_confirm_minutes_check/.test(m)) return "Time to confirm must be 5 to 1440 minutes.";
  if (/row-level security|permission denied/i.test(m)) return "Only an admin can change this.";
  return map[m] ?? m;
};

/** Errors on the Support desk: the support codes first, then the console's general ones. */
export const describeDeskError = (e: unknown): string => {
  const m = errorMessage(e);
  const described = describeSupportError(e);
  if (described !== m) return described;
  if (m === "BAD_REQUEST") return "Check the details and try again.";
  if (m === "NOT_FOUND") return "This ticket is no longer available. Go back to the inbox and refresh.";
  if (/mime type|Payload too large|exceeded the maximum/i.test(m)) return "Attach JPG, PNG or WebP photos under 8 MB.";
  return describeError(e);
};

/** Errors from order work, listings and photo bills (Partner area and Ops pages). */
export const describeWorkError = (e: unknown): string => {
  const m = errorMessage(e);
  const map: Record<string, string> = {
    INVALID_QUANTITY: "Enter a whole number, 0 or more.",
    EMPTY_CART: "Add at least one item to the bill.",
    NOT_FOUND: "This request is no longer available. Refresh the queue.",
    ORDER_NOT_FOUND: "This order is no longer available. Refresh the list.",
    ADDRESS_NOT_FOUND: "The customer has deleted the delivery address for this request.",
    NEEDS_SUB_CATEGORY: "Choose a sub category (the last level) for the product, or add a new one.",
    TOO_DEEP: "Categories go three levels deep: department › category › sub category.",
    PRICE_ABOVE_MRP: "The selling price must be above zero and not more than the MRP.",
    LIST_EMPTY: "The default list is empty. Fill it in Inventory › Default lists first.",
  };
  const banned = describeBannedGoodsError(m);
  if (banned) return banned;
  const code = m.split(":")[0];
  const reserved = /^STOCK_BELOW_RESERVED:(\d+)$/.exec(m);
  if (reserved) return `Stock cannot go below ${reserved[1]}, the quantity held for open orders.`;
  if (code === "PRODUCT_UNAVAILABLE") return "One of the products is not available any more. Remove it and try again.";
  if (/mime type|Payload too large|exceeded the maximum/i.test(m)) return "Upload a JPG, PNG or WebP photo under 8 MB.";
  return map[code] ?? describePartnerError(e);
};

/** Errors on the Buying pages: purchase-order wording first, then the console's general ones. */
export const describeBuyingError = (e: unknown): string => describePurchasingError(errorMessage(e)) ?? describeError(e);

// pricing build (0141): Console > Pricing and margins (admins), "Use this value" for the What-if
// page (pricing.useThisValue, after the Console's confirmation box) and true profit per order.
export const pricing = createPricingApi(supabase);

// reports build (0142): the morning page, Reports > Store scorecard and Reports > What-if (with
// pricing.useThisValue after the confirmation box), and their levels and targets in Settings.
export const reportsNext = createReportsNextApi(supabase);

// speed build (0152): Settings > Speed targets, Reports > Speed (the slowest 5% this week against the
// targets, the report pages' times, the slow-question list) and the catalogue purge alert.
export const speed = createSpeedApi(supabase);

// b2bbill build (0155): the GST tax invoice of a B2B order (download on the order page) and the shop's invoice details.
export const taxInvoices = createTaxInvoiceApi(supabase);
// statement build (0193, point 154): a business's monthly statements on its page (admins and support).
export const statements = createStatementApi(supabase);

// signals build (0181, point 215): real figures beside the estimates ("Use the real figure", logged under the
// person), the reports' guess marks and the bag purchases.
export const realFigures = createRealFiguresApi(supabase);

// search build (0191, point 148): Reports > Search quality (plain counts, no AI) and the AI's customer-word
// suggestions for searches that find nothing (Accept / Edit / Reject in Rules > Words, through admin_save_word).
export const searchQuality = createSearchQualityApi(supabase);
/** Errors from the AI's word suggestions and their settings. */
export const describeSearchQualityError = (e: unknown): string => describeSearchWordError(errorMessage(e)) ?? describeError(e);
