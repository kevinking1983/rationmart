# Screen inventory (28 Nov 2026, with the builds to 6 Dec 2026)

Every control on every Console, shop partner, Console 2 and delivery app screen today, taken from the code. The mockups (Design canvas, rows under the customer screens) are drawn from these lists; the layout build is checked against them so no button disappears.

## Group a
Group a: 28 screens, 28 boards. Totals 173 buttons, 84 links, 218 inputs, 14 tabs.
Problems found: All orders (/orders/history) has no menu item (only via board button); "Live board" sends support agents to /orders which they can't open; store staff/support can type addresses of pages then see "Only admins"; language selects/translation box coded but hidden (English only, fine); /x/ page is for Console 2 only; "Bill by total" only in Partner; reasons asked in browser prompt/confirm dialogs (waive dues, record cash, fake location, reject re-trip, cancel, can't find, short pick).
Questions: 1 split the 33-item first menu group into titled groups (Orders, Stock, Catalogue, Stores and people, Riders)? 2 menu item for All orders; hide Live board for support? 3 browser dialogs -> Console dialogs? 4 agree with layout changes (Order page actions top-right; Photo orders call/bill under photo; Support ticket forms under conversation; Riders table first; At the door dues first; Delivery rules second column)?

## Group b
Group b: 26 screens, 27 boards. Totals 254 buttons, 26 links, 328 inputs, 34 tabs. All admin-only.
Problems found: products/review rows (AI-researched) carry no AI badge (company rule); silent failures (no error handler) on rules word Remove, staple Pause/Use/Remove, freshness Set/Remove, Dishes/Festivals switch & Reviewed, Banners Delete; no confirm on Product links Unlink and supplier item Remove; Batches page lists B2B shops unlike registers/checks; crumbs name groups the menu lacks; /products/import only from Products (fine); ConsoleGoods mockup shows a page that doesn't exist (receiving is in Purchase orders > Receive).
Questions: 1 group the 33-item first menu group under Stock/Products/Catalogue/Marketing? 2 Inventory Prices as its own tab? 3 To review rows marked AI? 4 dishes waiting for review marked AI if AI researched? 5 move "Words, plan and freshness" next to Categories?

## Group c
Group c: 22 screens, 27 boards (Settings in 6). Totals 161 buttons, 98 links, 230 inputs, 0 tabs.
Questions: 1 folded menu (only current group listed) OK? 2 lists before forms on Stores and People? 3 AI features: 2 cards in full + list of 24 enough? 4 "All changes to this setting" shown beside "Last changes" without opening?
Problems found (fix in the later build?): login-codes caption says Blue but bars are green; Settings > Wallet credit by admins fields open empty (saved limits not shown); wallet credit page links to /settings not the card; Company page has no breadcrumb; Stores and People pages don't check admin themselves (menu + DB do); Low-stock levels and Login codes Save always on.

## Group d
Group d: 46 boards (14 Partner, 17 Owner/Console 2, 15 Rider). Totals 280 buttons, 51 links, 201 inputs, 38 tabs.
Problems found: Partner dashboard tiles open /partner on the New tab, not the matching tab; /x/books: accountant sees "Mark filed" (check the service refuses it); Books "Mark filed"/"Open again" share one loading state (all rows spin); Simulations earlier table links voided orders ("Order not found"); Rider tabs stats grid 3 columns for 2 stats.
Questions: owner's menu (82 links) folded like the mockups? browser dialogs -> in-page confirmations? AI price suggestions on Listing for shop owners too? rider "Customer not answering" exists twice with different rules: merge? delivery screen card order (door, payment, assistant) right? Partner Done tab latest 50, no search: enough?


## 3 Dec 2026 set (mock31)
28 new boards (incl. "What changed"), 16 updated boards (only the changed parts). New screens and the 8 new menu links: `next-pause-3dec.md`; small additions marked "3 Dec 2026 set" in `console-operations.md` (menu) and `console-reports-settings.md` (Profit by location, Settings › 2).

## 3 Dec 2026, the intelligent Home (mock32home)
Home's places in their new order (app light and dark, website light and the new website dark board), which are ours and which are arranged per customer, the new controls and where every old Home control went: `home-3dec.md` (first board `WhatChanged-Home.dc.html`).

## 3 Dec 2026, household and Console (mock32a)
A first monthly list in one minute (app light and dark, website), the address forms' floor and lift (app, website) and the Console's left menu folded as a title and "Show N ›": `household-3dec.md` (first board `WhatChanged-Household.dc.html`).

## 3 Dec 2026, B2B to the highest level (mock32b)
The business details with a must-fill type of business, the intelligent Business Home (app light and dark, website light and dark), standing orders, the B2B checkout (never credit), the GST tax invoice and "Download tax invoice", "No business delivery here yet"; Rider-Order, What-if and Store scorecard updated in place: `b2b-3dec.md` (first board `WhatChanged-B2B.dc.html`).

## 4 Dec 2026, what the builds added (as built)
The screens and controls the builds of 3-4 Dec 2026 added (0148 to 0156, phone safety, 0159), taken from the builders'
before/after tables, with where they differ from the boards: `built-4dec.md`. Not drawn on any board, so it goes into
the next mockups: **Console › Settings › Business Home** (the starting profiles per type of business). Also not drawn
(no mockups were planned): Reports › Speed and the other speed and checkout additions listed there. Small additions
are marked "4 Dec 2026 build" in `console-operations.md` (menu) and `console-reports-settings.md` (Settings).

## 5 Dec 2026, the evening pause's builds in the existing lists (0171, 0172, 0175, 0176)
No board of their own; each build changed the lists in place:
- **Rider cash (cash, 0171):** Ops › Cash and UPI (the rider's answers, Needs a look, Cash at the stores, Riders' cash
  now), Dashboard › Alerts (cash alerts), Settings › Prices and money › Rider cash and Delivery rules › Rider cash in
  `console-operations.md` and `console-reports-settings.md`; the delivery app's cash card and paused notice in
  `partner-owner-rider.md`.
- **Stock transfers (transfer, 0172):** Stock › Transfers (section 6a) and the Stock register's "Send to another
  location" in `console-stock-catalogue.md`.
- **"We're now open" by location (waitlist, 0175):** Area waitlist in `console-stock-catalogue.md`; the app's map spot
  and the website's list words in `opening-and-login.md`.
- **Out of stock while packing (checkout, 0176):** the packing panel's call and the recount list in
  `console-operations.md` and `console-stock-catalogue.md`. The delivery notes and Pay with any UPI app are customer
  screens (no list here).
- **The review (rv-ops):** the Support inbox's overdue view, in `needs-5dec.md`.
- **Screen words (point 141):** no change on any screen; the words now come from one list
  (`packages/shared/src/words/en.ts`, `docs/design-system.md`).

## 5 Dec 2026, What-if (build whatif, 0177)
Reports › What-if in place (the morning prices, carry-bag price and van minimum tried; "how sure" beside each
assumption; "What moves this answer most"): `built-5dec-whatif.md`.
## 5 Dec 2026, automatic B2B prices (build b2bprice, 0174)
The new Inventory › B2B prices page and the Settings card Automatic B2B prices: `b2bprice-5dec.md`.
## 5 Dec 2026, standing orders seen ahead (as built, standing build)
Ops › Standing orders, the partner's Standing orders, Settings › Standing orders (on or off), the estimate words on
the business's standing order screens and Pay now for a billed prepaid standing order: `standing-5dec.md`.
<!-- recall build (0195) -->
## 6 Dec 2026, a recall in one step and small refunds in minutes (build recall, 0195)
Stock › Recall (pick a delivery or dates, block it everywhere, tell the customers, open help requests), the Safety
notice in Account › Messages, the Settings card Small refunds in minutes (Off), the order page's "in minutes" line
and the instant refund fees in Reports › Margin: `recall-6dec.md`.
<!-- closeday build (0187) -->
## 6 Dec 2026, Close the day and Goods arrived without batch and expiry (build closeday, 0187)
The store's Close the day card on the morning page (and its page for store staff), yesterday's for every store, the
quiet alert on the Dashboard, Settings › Close the day, and the two boxes gone from Goods arrived: `closeday-6dec.md`.
<!-- veg build (0180) -->
## 5 Dec 2026, Vegetarian home (build veg, 0180)
"My home is vegetarian" in What RationMart remembers (app, website), how Home, categories and the rest follow it, and
the Settings card Vegetarian home: `veg-5dec.md`.
<!-- signals build (0181) -->
## 5 Dec 2026, signals and real figures (as built, signals build)
Reports › Speed's Signals card, the signals' lines in Speed targets, the speed-signal alerts on the Dashboard, the
real figures beside the four estimates ("Use the real figure"), Bag purchases, Settings › Real figures and the
"Uses a guess" marks on the reports: `signals-5dec.md`.
<!-- needs build (0178) -->
## 5 Dec 2026, Needs you today grouped and Built, waiting for you (build needs, 0178)
The morning page's grouped Needs you today, the Home card Built, waiting for you, and the lists it opens already
filtered: `needs-5dec.md`.
## 5 Dec 2026, 2-day sheets and the rider scorecard (as built, opsreports build, 0179)
Ops › 2-day plan's three print buttons and the new print page (pick list, bag labels, load sheets), Reports › Rider
scorecard (per rider and the online log) and the Settings card "2-day bags and the rider report": `opsreports-5dec.md`.
<!-- messages build (0186) -->
## 6 Dec 2026, Account > Messages (as built, messages build, 0186)
Account › Messages in the app and on the website (and their Account rows), Console › Notifications' tab Messages in
Account (didn't reach the phone), the Settings card Messages in Account and its Needs you today line: `messages-6dec.md`.
<!-- statement build (0193) -->
## 6 Dec 2026, Account > Statements (as built, statement build, 0193)
Account › Statements in the app and on the website (and their Account rows), the Statements card on a business's page in
the Console and the message kind Statement: `statement-6dec.md`.
<!-- leftovers build (0185) -->
## 6 Dec 2026, unfinished parts of approved points (leftovers build, 0185)
Floor and lift on "Who is this for?" and the location page, the pool's heavy orders, the CSV's standing and delivery
time columns, Repeat it, the Business messages switch, See a sample (the PDF), the referral text and the late
catalogue refresh as a Dashboard alert: `leftovers-6dec.md`.
<!-- sources build (0190) -->
## 6 Dec 2026, where customers came from and one welcome offer per home (as built, sources build, 0190)
Reports › Where customers came from (labelled links with QR codes, new customers by source and week, coupons, the
answers), the one-tap "How did you hear about us?" on the first order's page (app, website), Settings › One welcome
offer per home (Off) and Coupons' refusals: `sources-6dec.md`.

## 6 Dec 2026, search measured (search build, 0191)
Reports › Search quality (new page), the AI's words for searches that find nothing on Words, plan and freshness
(marked AI, Accept / Edit / Reject) and its card in Settings › Reports: `search-6dec.md`. Not drawn on any board yet.
<!-- forecast build (0188) -->
## 6 Dec 2026, the forecast's month start and festivals, booked mornings (as built, forecast build, 0188)
Reports › Forecast (the boosts per item, the month-start and festival lifts), Buying › What to buy (the Booked
column, "N short", Only what falls short), the falling-short line in Needs you today and the Settings card
Forecast: month start and festivals: `forecast-6dec.md`.
<!-- rideroffer build (0197) -->
## 6 Dec 2026, the rider's offer shows the distance and the pay (rideroffer build, 0197)
Delivery app › "New order for you" (the offer): under the store, the items and the cash, the drop's area and km, the
expected pay and a tip already given: `rideroffer-6dec.md`. No new buttons; the Console's rider pages unchanged.
<!-- aiwait build (0196) -->
## 6 Dec 2026, AI suggestions waiting for you, What-if in pieces (aiwait build, 0196)
Admin › AI waiting for you (new page: every AI suggestion waiting for a staff decision, by feature, the oldest first,
Open to the deciding page), its line in Needs you today, Settings › AI suggestions nobody decides (Expired after 14
days), the scorecard's Expired column, and What-if run in parts of 100 weeks: `aiwait-6dec.md`. Not drawn on any board yet.
<!-- reports build (0192) -->
## 6 Dec 2026, the monthly ration scorecard, complaints per 100 sold, where people want us (as built, reports build, 0192)
Reports › Monthly ration scorecard (cohorts month by month, the three staple bands with their trend), Reports ›
Complaints per 100 sold (per product, supplier and store, by type), the supplier scorecard's new column, Settings ›
Complaint line and its Needs you today line, Stores › Where people want us (the heat map): `reports-6dec.md`.
<!-- twoday build (0194) -->
## 6 Dec 2026, 2-day: change the slot, deliver again, the delivery window (as built, twoday build, 0194)
The 2-day order page in the app and on the website (the window, Change delivery slot, We couldn't reach you), the
messages at plan release, Console › Order's card 2-day delivery and the Delivery rules card 2-day customers: `twoday-6dec.md`.

## 6 Dec 2026, the pause's other changes in the existing lists (0189, the reviews 0198 to 0203)
No board of their own:
- **Your rider cash values (money build, 0189):** the Rider cash card now also on Ops › Cash and UPI (three numbers:
  rider limit, rider hands cash to a store within, store alert amount; the store-hours box gone, "Late" gone from the
  stores) in `console-operations.md`. The automatic B2B prices card's "At what time (India time)" (4 pm to start) is a
  change to the card in `b2bprice-5dec.md`. Console 2's price edits on a standing order and Delivered with its bill are
  owner screens (ration-owner).
- **The reviews (0198 to 0203):** no new screen. Account › Messages shows every message of one moment and pages
  without losing any (`messages-6dec.md`); Reorder suggestions makes drafts only from the lines on screen.
