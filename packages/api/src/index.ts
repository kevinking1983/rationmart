export * from "./client";
export * from "./errors";
export * from "./humanCheck";
export * from "./catalog";
export * from "./catalogTree";
/** Explore from the default list before a location is set; the cart moving to the store (0098). */
export * from "./explore";
/** Ratings shown, sort and filter, recent searches, sharing, own ratings and the area waitlist (0084). */
export * from "./browse";
/** Sizes under one product and loose stock from a basin (Console > Sizes, Loose stock leeway). */
export * from "./sizes";
/** The weekly shelf guide per dark store (Console > Ops > Shelf guide; AI: an admin accepts, staff see the lists). */
export * from "./shelf";
/** Real prices and market-price recommendations per store (Inventory > Prices; 0078). */
export * from "./prices";
export * from "./stores";
export * from "./storeControl";
export * from "./addresses";
// checkout build (0176, point 127): the delivery note and tiles kept with the address.
export * from "./deliveryNotes";
export * from "./coupons";
export * from "./orders";
/** "Buy again": what the customer ordered before, at today's price and stock (0083). */
export * from "./buyAgain";
/** The bill for every order (0077): the server works out the numbers, these turn them into rows. */
export * from "./bill";
export * from "./profile";
export * from "./helpFaq";
export * from "./status";
export * from "./admin";
export * from "./tracking";
export * from "./mapStyle";
export * from "./rider";
export * from "./company";
export * from "./sections";
export * from "./b2b";
// b2border build (0151): business details, standing orders, delivery times, order again.
export * from "./b2bOrders";
export * from "./partner";
export * from "./support";
export * from "./adminTools";
export * from "./analytics";
export * from "./purchasing";
export * from "./preferences";
export * from "./reports";
export * from "./ai";
export * from "./supportAi";
/** The shopping assistant's conversation (pure functions): Assistant.heard(...), Assistant.received(...). */
export * as Assistant from "./assistant";
export type { Action as AssistantAction, Conversation, Draft, Offer, Stage as AssistantStage, Step as AssistantStep, Turn } from "./assistant";
export * from "./assistantLanguages";
export { answersFor, type Answers } from "./assistantAnswers";
/** The assistant's answers beyond adding items (pure functions): Intents.resolve(...), Intents.applyCard(...). */
export * as Intents from "./assistantIntents";
export type { AssistCard, AssistChange, AssistData, AssistEffects, AssistLink, AssistRoute, CardProduct, PayChoice, Resolution, TicketDraft } from "./assistantIntents";
export * from "./usp";
// search build (0191): Reports > Search quality and the AI's customer-word suggestions.
export * from "./searchQuality";
export * from "./defaultLists";
export * from "./productDetails";
export * from "./launch";
/** "Update" in the apps: a downloaded code update (restart now) and a newer build on the download page (appBuilds.ts). */
export * from "./appBuilds";
/** The packer's and the rider's assistants: picking list, voice commands, next stop, cash today (ops.ts, opsPhrases.ts, opsRules.ts). */
export * from "./ops";
export * from "./opsPhrases";
export * from "./forecast";
/** Rider tabs: pay per delivery (own bike or RATION's), what each rider has earned and been paid (riderTabs.ts). */
export * from "./riderTabs";
/** 2-day delivery: rider types, delivery rules, the roster, slot capacity, the nightly plan and the rider's schedule (twoDay.ts). */
export * from "./twoDay";
export * from "./door";
/** The delivery app (0085): the pool by distance, the accept timer, problems after pickup, ratings, history, fake GPS checks, re-trips (riderApp.ts). */
export * from "./riderApp";
/** Console controls (0087): low-stock levels and alerts, payment options and figures, wallet credit, login codes, missing-item rule. */
export * from "./controls";
/** "Get the app" on the website (0095): the setting, what visitors read, downloads counted, the visitor's device. */
export * from "./appDownload";
/** Deleting an account and reporting an AI answer (0112, what the app reviewers need). */
export * from "./account";
// opensoon build (0116): opening soon, the demo store and reviewer logins.
export * from "./openingSoon";
/** The Wallet switch (0114): Settings > Wallet, what customers see while it is Off, where refunds go. */
export * from "./wallet";
// discover build (0118): the data behind the home rows (bought together, combos, trending, deals,
// fresh, brands, recently viewed, top up), product requests, savings, notification choices, the one-tap rating.
export * from "./discover";
// forothers build (0120): orders for family or someone else, sharing an order, asking for a location, the rider's view.
export * from "./forOthers";
// familycart build (0122): the family cart (invites by link, the shared list, the payer orders, live updates).
export * from "./familyCart";
// photocall build (0121): handwritten list orders: always call, the AI's lines decided per line, fixed by the customer.
export * from "./photoCall";
// dishes build (0119): recipes from what customers buy, Cook tonight, a week of meals, the festival planner, and their Console pages.
export * from "./dishes";
// m-account build (wave 2): the words on the customer's Account screen, its settings and addresses by kind.
export * from "./accountScreen";
// m-shop build (wave 2): the search filter sheet's groups, counts, chips and sort (the app; the website can share them).
export * from "./searchFilters";
// waitlist build (0139): the waitlist without a login (the form's call and words, the Console's list and limits).
export * from "./waitlistOpen";
// pricing build (0141): Console > Pricing and margins, the stores' fees and minimums for the cart,
// "Use this value" for the What-if page, and true profit per order.
export * from "./pricing";
// notify build (0143): reminders that reach a closed phone (where a tap opens, the smart monthly list) and Console > Notifications.
export * from "./notifier";
// morning build (0144): morning deliveries (booking, the calendar, paying, the Console's bookings,
// settings and pick list, the delivery app's rounds and the photo at the door).
export * from "./morning";
// reports build (0142): the morning page, Reports > Store scorecard and Reports > What-if (their
// calls, words and the typed-change reader).
export * from "./reportsNext";
// home build (0148): Home in two prepared packages (the store's and the customer's), the day's hero,
// the arrangement the screens draw, and Console > Settings > Home rows' package status.
export * from "./home";
// firstlist build (0149): a first monthly list in one minute (the questions' words and choices, which list opens, the cart's line).
export * from "./firstList";
// heavy build (0150): the floor and the lift on an address, the order's weight and the rider's line.
export * from "./floors";
// speed build (0152): the speed targets, the screen timer and Reports > Speed.
export * from "./speed";
// b2bhome build (0154): the Business Home's two packages, its arrangement and words, Console > Settings > Business Home.
export * from "./b2bHome";
// checkout build (0156): the cart re-checks the busy rule every minute, and the payment page is made ready early.
export * from "./checkoutReady";
// b2bbill build (0155): the GST tax invoice of a B2B order (download, the shop's invoice details).
export * from "./taxInvoice";
// cash build (0171): rider cash confirmed at every hand (the rider's confirmation, the store's handing to the admin,
// the cash alerts' words, pausing a rider above the limit, Settings > Cash).
export * from "./cash";
// standing build (0173): standing orders seen ahead (the Console's and the partner's board) and the on/off switch.
export * from "./standingBoard";
// signals build (0181): estimates that hand over to real figures (Use the real figure, the guess marks, bag purchases).
export * from "./realFigures";
// opsreports build (0179): the 2-day plan's print sheets (pick list, bag labels, load sheets), the rider scorecard
// and the online log, and their settings (bag size, "reached the store" distance).
export * from "./opsReports";
// messages build (0186, point 150): Account > Messages (the customer's own messages, where a tap opens) and the
// Console's "didn't reach the phone" and how long messages are kept.
export * from "./messages";
// sources build (0190): where each customer came from (labelled links and QR codes, "How did you hear about us?",
// Reports > Where customers came from) and one welcome offer per home (kept Off; the refusals list).
export * from "./sources";
// statement build (0193, point 154): a monthly statement for each business (Account > Statements, the business's page
// in the Console): the statement PDF, the CSV for Excel, all the month's invoices in one PDF.
export * from "./statement";
// reports build (0192, points 153, 155 and 157): Reports > Monthly ration scorecard, Reports > Complaints (and the
// complaint line), Stores > Where people want us.
export * from "./rationReports";
// recall build (0195, points 221 and 216): Stock > Recall (a recall in one step, customers told) and small refunds
// in minutes (Settings, kept Off).
export * from "./recall";
// twoday build (0194, points 217 and 218): a 2-day order's window from the released plan, the slot change once and the
// redelivery after nobody was home (kept Off), and their Console rules.
export * from "./twoDayOrder";
