/**
 * The customer legal pages (website and customer app) and the one-screen privacy notice at first
 * login: full DRAFTS written for what RationMart really does, for the company's lawyer to correct
 * and approve (docs/TODO.md, "Legal page drafts for the lawyer", 26 Nov 2026). Not legal advice.
 * One text for the website and the app, so they never drift apart.
 *
 * - B2B (business orders from the shops on RationMart): the terms and the privacy policy have a part for it
 *   (GSTIN and business data, standing orders, the shop's tax invoice), drafted 4 Dec 2026 (b2bbill build)
 *   and marked `review`: new text the lawyer has not read yet. Whether RationMart also appears on the
 *   invoice as the marketplace waits on the marketplace decision; the part changes with it.
 * - Sections marked `wallet` are about the RationMart wallet: the wallet build shows them only while
 *   Console > Settings > Wallet is On (pass `wallet: false` to leave them out).
 * - The company's details (registered office, CIN, GSTIN, grievance officer) come from Console >
 *   Company through `Company`; anything not set yet reads "to be added".
 */
import { brandMark, companyLineOf, fssaiTextOf, grievanceTextOf, type Company } from "./company";

export interface LegalSection {
  heading?: string;
  /** An anchor for links straight to it (/privacy#waitlist). */
  id?: string;
  body: string[];
  /** About the wallet: shown only while the Wallet switch is On. */
  wallet?: boolean;
  /** b2bbill build (0155): new text marked for the lawyer's review (it says so in its first line too). */
  review?: boolean;
}

export type LegalPageKey = "terms" | "privacy" | "refunds" | "shipping";

export interface LegalPage {
  key: LegalPageKey;
  title: string;
  /** Short title for menus. */
  short: string;
  updated: string;
  sections: LegalSection[];
}

export const LEGAL_PAGE_KEYS: LegalPageKey[] = ["terms", "privacy", "refunds", "shipping"];
export const LEGAL_UPDATED = "5 December 2026"; // customer build: Delivery fees (the fee model of 0141)
/** Shown on every page until the lawyer approves the text. */
export const LEGAL_DRAFT_NOTE = "Draft for review by our lawyer before launch. The final text may change.";

const toBeAdded = (v: string | null | undefined, what: string) => v || `${what} to be added`;

/** "the grievance officer (name, email, phone)", or the support address while none is set. */
const grievance = (c: Company): string => {
  const g = grievanceTextOf(c);
  return g ? `Grievance officer: ${g}.` : `Grievance officer: to be added. Until then, write to ${c.supportEmail}.`;
};

/** Who we are: the same opening on every page. */
const whoWeAre = (c: Company): LegalSection => ({
  heading: "Who we are",
  body: [
    `${companyLineOf(c)}. ${brandMark(c)} runs the website ${c.website.replace(/^https?:\/\//, "")} and the ${c.brand} app ("${c.brand}", "we", "us").`,
    `Registered office: ${toBeAdded(c.registeredAddress, "address")}. CIN: ${toBeAdded(c.cin, "number")}. GSTIN: ${toBeAdded(c.gstin, "number")}. FSSAI licence: ${fssaiTextOf(c) ?? "to be added"}.`,
    `Support: ${c.supportEmail}${c.supportPhone ? `, +${c.supportPhone}` : ""}, or Help in the app and on the website. ${grievance(c)}`,
  ],
});

const terms = (c: Company): LegalSection[] => [
  whoWeAre(c),
  {
    heading: "These terms",
    body: [
      `These terms apply when you use the ${c.brand} website or app or place an order with us. By creating an account or placing an order you agree to them. If you do not agree, please do not use ${c.brand}.`,
      "We may change these terms. The date at the top shows the latest version; the terms in force when you place an order apply to that order.",
    ],
  },
  {
    heading: "What we do",
    body: [
      `${c.brand} sells groceries and household essentials and delivers them to your door. We sell from our own stores (dark stores and godowns), and the bill names the seller.`,
      "10-minute delivery: from the store nearest to your address, while it is open. The time we expect is shown before you order.",
      "2-day delivery: a larger range, delivered on a day and in a time window you choose at checkout.",
      "We deliver only to areas the website and app show as served. Set your delivery location to check.",
    ],
  },
  {
    heading: "Your account",
    body: [
      "You log in with your mobile number and a one-time code sent by SMS. Keep the code to yourself: anyone with it can use your account.",
      "You must be 18 or older to create an account and order. Give a correct name, phone number and delivery address.",
      "You can delete your account at any time (see Deleting your account below).",
    ],
  },
  {
    heading: "Prices and MRP",
    body: [
      "Prices are in Indian rupees and include GST. Each item shows its MRP (maximum retail price, inclusive of all taxes) and our price, which is never above the MRP.",
      "Prices and stock can differ between stores and can change. The price you pay is the one shown at checkout when you place the order.",
      "Delivery and handling fees, if any, are shown in the cart before you pay and on your bill. A coupon or offer applies only as its own terms say.",
      "If an item is shown at a clearly wrong price by mistake, we may decline that item and refund anything you paid for it.",
    ],
  },
  {
    heading: "Placing and paying for an order",
    body: [
      "An order is placed when you confirm it at checkout and, for online payment, when the payment goes through. An order whose online payment did not go through is not placed and nothing is charged.",
      "You can pay online (UPI, cards, netbanking) through our payment partner Cashfree Payments, or with cash or UPI at the door where the store offers it.",
      "We may refuse or cancel an order if the address cannot be reached, the items are not available, or we see misuse (for example fake orders or repeated refused deliveries). Anything you paid for a cancelled order is refunded.",
    ],
  },
  {
    heading: "Changes, cancellations and out-of-stock items",
    body: [
      "Orders are packed straight away, so a placed order cannot be cancelled from the app or website. If something is wrong with it, open the order and choose Get help: our support team puts it right.",
      "If an item runs out after you order, we follow the choice you set (for example call me, replace with a similar item within your price limit, or leave it out). An item that is left out is not charged, or is refunded if you paid for it.",
      "If we cannot deliver the whole order, we cancel it and refund what you paid.",
      "See the Refunds and cancellation policy for the details.",
    ],
  },
  {
    heading: "The wallet",
    wallet: true,
    body: [
      `The ${c.brand} wallet holds store credit you can use for ${c.brand} orders. It is not a bank account or a prepaid payment instrument: it cannot be cashed out, transferred to another person or topped up with money, and it earns no interest.`,
      "Refunds go to the wallet only when you choose the wallet for that refund; otherwise they go back to how you paid. Credit from offers and rewards may have an expiry date, shown with it.",
      "If you delete your account, wallet credit you have not used cannot be paid out. Use it first, or ask support before you delete.",
    ],
  },
  {
    heading: "The shopping assistant (AI)",
    body: [
      `The shopping assistant, "Shopping list to cart" and AI search use AI to understand what you type, say or photograph and to suggest matching items. Everything AI suggests is marked AI on screen.`,
      "The AI only suggests. Prices, stock, your orders and your wallet always come from our own records, and nothing goes into your cart, is ordered or is changed until you confirm it. Please check each suggestion before you add it.",
      "Use Report on an answer that is wrong or not right for you: our team reads every report.",
    ],
  },
  {
    heading: "At the door",
    body: [
      "Please be at the address you gave, or tell us how to reach you. For some orders the rider asks for the 4-digit delivery code shown on your order page.",
      "If the rider cannot reach you after waiting and calling, or the order is refused at the door, the delivery may be marked failed. The costs of a failed delivery may be kept from a refund or owed before your next cash order, as the Shipping and delivery policy explains.",
    ],
  },
  {
    heading: "Fair use",
    body: [
      "Use RationMart only for your own household shopping. Do not misuse offers, give false information, harass our riders or staff, or try to break or copy the website or app.",
      "We may limit quantities, pause cash on delivery, or close an account that breaks these terms, and we tell you why.",
    ],
  },
  // b2bbill build (0155): business orders, drafted for the lawyer's review.
  {
    id: "b2b",
    heading: "Business orders (B2B)",
    review: true,
    body: [
      "This part is a new draft for review by our lawyer.",
      "A business (for example a kirana, restaurant, tiffin centre, bakery, caterer, hostel or office pantry) can buy from the shops listed under Business on RationMart. To order, the business gives its GSTIN, its business and legal name, its billing address and state, its type of business and the hours it can receive deliveries. We check that the GSTIN is well formed and that its state matches the billing state.",
      `The shop is the seller of what a business orders. ${c.brand} provides the app and website the order is made on and, for shops that use our riders, the delivery. The shop sets its prices and its stock; for orders our riders deliver, our minimum order and delivery fee apply, and a shop that delivers itself sets its own.`,
      "A shop may accept an order, or change it (fewer, removed or replaced items) and send the change to the business to accept. An order the shop does not answer in time is cancelled. You choose a delivery time inside your receiving hours.",
      "Standing orders: a business can set orders that repeat on chosen days. We message the amount the evening before; the order is made at the cut-off time that evening, and until then you can change or skip that day. You can also pause or stop a standing order.",
      "Tax invoice: when an order is delivered, the shop issues a GST tax invoice in its own name, made on RationMart, with your GSTIN, legal name and billing address. Download it from the order in the app or on the website. The business is responsible for its GSTIN and details being correct: we cannot change an invoice once issued.",
    ],
  },
  {
    heading: "Deleting your account",
    body: [
      "You can delete your account from Account > Delete my account in the app, or on the Delete my account page of our website. Your profile, addresses and preferences are removed. Bills, payment and wallet records are kept as the law requires (see the Privacy policy).",
    ],
  },
  {
    heading: "Our responsibility",
    body: [
      "We take care to deliver the right items, fresh and on time. If we fall short, we put it right as our Refunds and cancellation policy says. Nothing in these terms takes away your rights under the Consumer Protection Act, 2019.",
      "We are not responsible for delays or failures caused by events outside our control, such as extreme weather, strikes or a breakdown of the internet or payment networks.",
    ],
  },
  {
    heading: "Complaints and law",
    body: [
      `Tell us first through Help or ${c.supportEmail}; we reply within 48 hours and aim to resolve complaints within one month. ${grievance(c)}`,
      `These terms follow the laws of India. Disputes are subject to the courts of the city of our registered office, without affecting your right to approach a consumer commission.`,
    ],
  },
];

const privacy = (c: Company): LegalSection[] => [
  whoWeAre(c),
  {
    heading: "This policy",
    body: [
      `This policy explains what personal data ${c.brand} collects, why, who it is shared with, how long it is kept and your rights under the Digital Personal Data Protection Act, 2023 (DPDP Act). ${c.legalName} is the Data Fiduciary for your data.`,
      "When you first log in we show you a short notice and ask you to agree; we save the time you agreed. When this policy changes in a way that matters, we show you the new notice again.",
    ],
  },
  {
    heading: "What we collect and why",
    body: [
      "Your mobile number: to log you in with a one-time code and to send you messages about your orders.",
      "Your name, delivery addresses and the location pin you set: to find your nearest store, deliver your order and check that a delivery reached your door.",
      "Your orders, bills, payments, refunds and help requests (with any photos you add): to deliver, bill you as the law requires, refund you and answer you.",
      "How you use the website and app (pages and products you view, searches, cart changes, whether checkout went through, app version): to improve what we stock and how the app works. Kept for up to 13 months.",
      // home build (0148): new line, for the lawyer's review (no switch: it uses the same records as the line above).
      "We arrange your Home once a day from what you buy, view and search on RationMart, so the things you use come first.",
      "Your choices: what to do when an item is out of stock, items you buy often and suggestions you turned off (Account > What RationMart remembers, where you can change or delete them).",
      "Your phone's notification token: to send order updates, if you allow notifications.",
      "If you use the shopping assistant: the words you type or say, and photos of a list or product you choose to send. Your phone turns your voice into text; we receive only the words.",
      // sources build (0190, review points 151 and 152): new lines, for the lawyer's review.
      "Where you came from: if you open RationMart through one of our poster, leaflet or message links, the link's short label (for example poster-kukatpally), and which app you use. If you choose to answer \"How did you hear about us?\" after your first order, your answer. We use them only to count which posters, offers and invites bring new customers. The website keeps the label only in the open tab (no cookie) until you log in; we use no trackers and send it to no one.",
      "To give each home one welcome offer, we may compare the delivery address and pin of a new account's order with earlier orders' (only when that rule is on).",
      "We do not collect your card number, UPI PIN or bank login: Cashfree handles payments.",
    ],
  },
  // waitlist build (0139): the waitlist without a login (decided 30 Nov 2026).
  {
    id: "waitlist",
    heading: "The waitlist (before we deliver to you)",
    body: [
      "Before we deliver in your area you can join our waitlist on the website or in the app without an account: you give your name, your mobile number and your area, and tick the box. In the app you also choose your spot on the map and, if you allow notifications, the app gives us your phone's notification token.",
      // waitlist build (0175, review point 132): told by location in the app; the website's list sends nothing.
      "In the app, we use them only to tell you once when a store opens near your spot: an app notification and an SMS. On the website, the list sends no messages: we use it only to plan where to open next. We do not use them for anything else, and we do not share them except with our SMS provider and the app notification service to send that message.",
      "We delete your name, number, spot and notification token when you ask us to (write to us from Help or by e-mail), once we have sent you that message, and in any case within 12 months. To stop people adding numbers that are not theirs, we also keep a scrambled record of which phone, computer or internet connection added a number, for 2 days.",
    ],
  },
  // b2bbill build (0155): business data, drafted for the lawyer's review.
  {
    id: "b2b",
    heading: "Business orders (B2B): GSTIN and business data",
    review: true,
    body: [
      "This part is a new draft for review by our lawyer.",
      "What we collect when a business orders: its business and legal name, GSTIN, billing address and state, type of business, receiving hours, delivery address, the standing orders it sets, and its orders and tax invoices. Business details can identify a person (for example the owner of a one-person business), so we protect them as personal data.",
      "Why: to check that the business can order, to let the shop deliver inside the receiving hours, to make the GST tax invoice in the shop's name, and to keep the tax records the law requires.",
      "Who sees it: the shop the business orders from (its business details, GSTIN, billing and delivery address and the order, to accept, deliver and invoice it); our riders when we deliver (as for any order); tax authorities when the law requires.",
      "On your phone: the app keeps none of it. Business details, standing orders and invoices are read from our servers each time; a tax invoice opens through a link that works for 5 minutes.",
      "Our planning reports count businesses by type and add up order totals; they do not use a business's name, GSTIN or address.",
      "How long: tax invoices and the orders behind them for 8 years, as Indian tax and accounts law requires, also after the account is deleted. Business details while the account is open.",
    ],
  },
  {
    heading: "AI and your data",
    body: [
      "The shopping assistant, Shopping list to cart and AI search run on AI models on our own computers. Phone numbers, e-mail addresses and PIN codes are removed from your words before the AI reads them, and your name and address are never sent to it.",
      "When our own computers cannot answer, the same words (never your name, phone number or address) may be read by our AI provider, Google Gemini, only to suggest items. The AI only suggests; people and your own confirmation decide.",
      "We keep a record of each AI suggestion and whether it was used, to check the AI is helpful. A photo of a shopping list is read and not kept, unless you send it to the store as a photo order.",
    ],
  },
  {
    heading: "Who we share it with",
    body: [
      "Our riders: your first name, delivery address, location pin and phone number (calls go through the app) while they carry your order.",
      "People you share an order's link with: its status and, while it is on its way, a map with your delivery pin, the store and the rider's live location; never prices or phone numbers.",
      "Cashfree Payments: the amount and order number, and your phone number for the payment page, to take payments and make refunds.",
      "Our SMS provider: your phone number and the message, to send login codes and order messages.",
      "Companies that host our servers, maps and notifications, only to run RationMart for us and only on our instructions.",
      "Government authorities when the law requires it (for example tax records).",
      "We do not sell your personal data and do not share it for advertising.",
    ],
  },
  {
    heading: "How long we keep it",
    body: [
      "Your account, addresses and choices: while you have an account. Deleting the account removes them.",
      // sources build (0190): new line, for the lawyer's review.
      "Where you came from and your answer to \"How did you hear about us?\": while you have an account. Deleting the account removes them.",
      "Bills, payments, refunds and wallet records: 8 years, as Indian tax and accounts law requires, even after you delete your account.",
      "Help requests: kept with the order they are about.",
      "Usage records: up to 13 months. An address you asked us to tell you about (when we start delivering there): up to 12 months.",
      "The waitlist: your name, number, spot and notification token until we tell you we are open near you, until you ask us to delete them, or at most 12 months.",
      "Rider positions and door records of a delivery: kept with the order.",
    ],
  },
  {
    heading: "Keeping it safe",
    body: [
      "Your data is protected by access controls: our staff see only what their work needs, and every change of money or orders is logged with who made it.",
      "If a breach affects your data, we tell you and the Data Protection Board of India as the DPDP Act requires.",
    ],
  },
  {
    heading: "Your rights",
    body: [
      "You can ask to see the data we hold about you, have it corrected or completed, have it erased where the law does not require us to keep it, withdraw a consent you gave, and name someone to act for you if you cannot.",
      "Delete your account from Account > Delete my account in the app, or on the Delete my account page of our website. To use your other rights, write to us from Help or by e-mail.",
      grievance(c),
      "We reply within 30 days. If you are not satisfied with our answer, you can complain to the Data Protection Board of India.",
    ],
  },
  {
    heading: "Children",
    body: ["RationMart is for adults (18 or older). We do not knowingly collect data from children."],
  },
];

const refunds = (c: Company): LegalSection[] => [
  whoWeAre(c),
  {
    heading: "Cancelling an order",
    body: [
      "Orders are packed as soon as they are placed, so a placed order cannot be cancelled. If something is wrong with it, open the order and choose Get help: our support team puts it right.",
      "One exception: if the store has not accepted your order within the time shown on the order page, you can cancel it there with a full refund.",
      "An order whose online payment did not go through is not placed, and nothing is charged. If money left your account anyway, it comes back automatically, usually within 5 to 7 working days.",
      "We may cancel an order ourselves (for example the store cannot fill it). We tell you why and refund everything you paid.",
    ],
  },
  {
    heading: "Missing, damaged or wrong items",
    body: [
      "Open the order and choose Get help within 24 hours of delivery for fresh items (fruit, vegetables, dairy, bread, meat and similar) and within 48 hours for everything else. Choose the items and add a photo where you can.",
      "Our support team checks the order and refunds the item, sends it again, or replaces it. We do not ask you to return fresh items.",
      "Packed items cannot be returned once accepted at the door unless they are damaged, past their best before, or not what you ordered.",
    ],
  },
  {
    heading: "Out-of-stock items",
    body: [
      "If an item runs out after you order, we follow your choice: call you, replace it with a similar item within your price limit, or leave it out. You are never charged for an item you did not get.",
    ],
  },
  {
    heading: "The freshness promise",
    body: [
      "Items in categories with a freshness promise (such as milk, curd, paneer, bread and eggs) reach you with at least the number of days before their expiry shown on the product page. If one does not, tell us from Help and we refund it.",
    ],
  },
  {
    heading: "Late deliveries",
    body: [
      "If an order reaches you well after the time we promised, tell us from Help. We check the delivery time against the promise and, where it qualifies, make it up to you as the help request explains.",
    ],
  },
  {
    heading: "Where refunds go and how long they take",
    body: [
      "A refund goes back to how you paid: to your UPI, card or bank account through Cashfree, usually within 5 to 7 working days depending on your bank.",
      "For an order paid with cash or UPI at the door, support agrees with you how the refund reaches you.",
    ],
  },
  {
    heading: "Refunds to the wallet",
    wallet: true,
    body: [
      `Instead, you can choose the ${c.brand} wallet for a refund: it is there at once. We ask you each time ("to your UPI or card, or to your wallet?") and record your choice; we never move a refund to the wallet without it.`,
      `Wallet money is store credit for ${c.brand} orders: it cannot be cashed out or transferred. Money you paid from the wallet goes back to the wallet.`,
    ],
  },
  {
    heading: "Failed deliveries",
    body: [
      "If the rider cannot reach you after waiting and calling, or the order is refused at the door without a fault of ours, the delivery is marked failed after our support team checks the rider's record.",
      "We then refund what you paid minus the costs of the failed trip (delivery and handling fees, the rider's trip, packing, and the payment fee for online payments), shown to you item by item. For a cash order, these costs are owed as dues, and cash on delivery is paused until they are paid or waived.",
    ],
  },
  {
    heading: "Questions",
    body: [`Write to us from Help or at ${c.supportEmail}. ${grievance(c)}`],
  },
];

const shipping = (c: Company): LegalSection[] => [
  whoWeAre(c),
  {
    heading: "Where we deliver",
    body: [
      "We deliver within the service area of each of our stores. Set your delivery location on the website or in the app: it tells you whether we deliver there, from which store, and when.",
      "If we do not deliver to you yet, you can ask us to tell you once we do.",
    ],
  },
  {
    heading: "10-minute delivery",
    body: [
      "From the store nearest to your address, during its opening hours. The time we expect is shown before you order and on the order page while it is on its way, with the rider's live position.",
      "Times are our best estimate and can be longer in heavy traffic or bad weather.",
    ],
  },
  {
    heading: "2-day delivery",
    body: ["A larger range, delivered on the day and in the time window you choose at checkout. The order page shows when it is packed and on its way."],
  },
  {
    heading: "Delivery fees",
    // customer build (r1): the fee model of Pricing and margins (0141), for the lawyer to read.
    review: true,
    body: [
      "This part is a new draft for review by our lawyer.",
      "The minimum order and the fees are set for each kind of delivery (10-minute, 2-day and business orders) and can differ from store to store. Every amount is shown in the cart before you pay, and only the fees that apply to your cart are charged.",
      "Minimum order: an order below it cannot be placed; the cart says how much more is needed. For 2-day delivery the minimum can be lower in a time slot when our van already passes near your address; the slot shows it.",
      "Delivery fee: charged on carts below the free-delivery value, where the kind of delivery has one. For business orders, this is for orders our riders deliver; a shop that delivers itself sets its own minimum and fee.",
      "Small cart fee: charged on carts below a set value, where the kind of delivery has one. It is not the same as the minimum order.",
      "Carry bags: your choice at checkout, at the price shown there. A coupon may make delivery free.",
      "Tips for the rider are optional and go to the rider in full.",
    ],
  },
  {
    heading: "At the door",
    body: [
      "Please be at the address you gave and keep your phone on. For cash orders over ₹1,000, orders over ₹2,000 and deliveries away from your pin, the rider asks for the 4-digit delivery code shown on your order page.",
      "Check your items at the door. Anything missing, damaged or wrong: open the order and choose Get help (see the Refunds and cancellation policy).",
    ],
  },
  {
    heading: "When a delivery fails",
    body: [
      "If the rider cannot reach you after waiting and calling from the app, or the order is refused, the delivery is marked failed once our support team has checked the rider's record of calls and position. What happens to your payment is in the Refunds and cancellation policy.",
    ],
  },
  {
    heading: "Questions",
    body: [`Write to us from Help or at ${c.supportEmail}. ${grievance(c)}`],
  },
];

const PAGES: Record<LegalPageKey, { title: string; short: string; sections: (c: Company) => LegalSection[] }> = {
  terms: { title: "Terms of service", short: "Terms", sections: terms },
  privacy: { title: "Privacy policy", short: "Privacy", sections: privacy },
  refunds: { title: "Refunds and cancellation policy", short: "Refunds", sections: refunds },
  shipping: { title: "Shipping and delivery policy", short: "Delivery", sections: shipping },
};

/**
 * A legal page for the company. wallet: false leaves out the wallet's sections (the Wallet switch
 * is Off); the default keeps them.
 */
export const legalPage = (key: LegalPageKey, c: Company, opts: { wallet?: boolean } = {}): LegalPage => {
  const p = PAGES[key] ?? PAGES.terms;
  const sections = p.sections(c).filter((s) => opts.wallet !== false || !s.wallet)
    .map((s) => (opts.wallet === false ? { ...s, body: s.body.map(withoutWallet) } : s));
  return { key, title: p.title, short: p.short, updated: LEGAL_UPDATED, sections };
};

// Wallet build (0114): while the Wallet switch is Off nothing on a page mentions the wallet, so the few
// sentences outside the wallet's own sections lose their wallet words (the records are still kept).
const WITHOUT_WALLET: [RegExp, string][] = [
  [/your orders and your wallet/g, "your orders"],
  [/Bills, payment and wallet records/g, "Bills and payment records"],
  [/Bills, payments, refunds and wallet records/g, "Bills, payments and refunds"],
];
export const withoutWallet = (text: string): string => WITHOUT_WALLET.reduce((t, [re, to]) => t.replace(re, to), text);

export const isLegalPageKey = (k: unknown): k is LegalPageKey => typeof k === "string" && (LEGAL_PAGE_KEYS as string[]).includes(k);

// ---------------------------------------------------------------------------------------------
// The privacy notice at first login (DPDP Act, section 5): one screen, plain words, "I agree".
// ---------------------------------------------------------------------------------------------

/** Changing the notice's wording: give it a new version, and everyone is asked again. */
export const PRIVACY_NOTICE_VERSION = "2026-11-27";

export interface PrivacyNotice {
  version: string;
  title: string;
  intro: string;
  points: { icon: "phone" | "location" | "orders" | "usage" | "ai" | "share" | "rights"; text: string }[];
  footer: string;
  agree: string;
}

export const privacyNotice = (c: Company): PrivacyNotice => ({
  version: PRIVACY_NOTICE_VERSION,
  title: `How ${c.brand} uses your data`,
  intro: `${companyLineOf(c)}. Before you start, here is what we collect and why, in short.`,
  points: [
    { icon: "phone", text: "Your phone number: to log you in and send you messages about your orders." },
    { icon: "location", text: "Your addresses and location pin: to find your store and deliver to your door." },
    { icon: "orders", text: "Your orders, payments and help requests: to deliver, bill you, refund you and answer you. Bills are kept 8 years, as the law requires." },
    { icon: "usage", text: "What you search for and view: to improve what we stock. Kept up to 13 months." },
    { icon: "ai", text: "What you tell the shopping assistant: read by AI (on our own computers, or our AI provider when they cannot answer), without your name, phone or address, only to suggest items." },
    { icon: "share", text: "Shared only with your rider, Cashfree (payments) and our SMS provider, to serve your order. We never sell your data." },
    { icon: "rights", text: "You can see, correct or delete your data, or delete your account, any time from Account." },
  ],
  footer: `Questions or complaints: ${grievanceTextOf(c) ?? c.supportEmail}.`,
  agree: "I agree",
});
