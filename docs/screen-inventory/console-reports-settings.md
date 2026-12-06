# Screen inventory, group c: Reports, Settings, People, Company, AI, Stores (Console 1)

Read from the code of 28 Nov 2026 (`/home/user/sunproj/apps/admin/src`). Every screen here is in the **admin**
menu only (`ADMIN_NAV` in `components/shell.tsx`); store staff, support agents and shop partners have no menu entry
for any of them, and most pages also say "Only admins …" to anyone else. Console 2 (the owner's build) shows the
same pages; where it adds something it is marked **Console 2 adds** (not counted, not in Console 1).

**How controls are counted** (the footer line of each mockup is counted from what is drawn, and matches these):
- *buttons*: every button, including disclosure toggles ("Last changes", "How these figures are worked out", "Last
  tries"), ↑/↓, "more". A browser confirm/prompt box is not counted (noted as "asks first").
- *links*: every link, including breadcrumb links and buttons that are links (`LinkButton`).
- *inputs*: text/number/date fields, textareas, selects, checkboxes and Yes ticks.
- *tabs*: none of these screens uses tabs today (filters are selects).
- A control repeated on every row of data from the database (table rows, list items, one card per record) counts
  **once**; fixed fields written in the code (each threshold, each tick) count **each**.
- "Last changes" under a settings card (`SettingChanges`) = 1 button (the disclosure) + 1 link ("All changes to this
  setting", to Settings changes filtered on that setting). In the code the link shows once the disclosure is open;
  the mockups show it beside the button.
- Conditional controls are drawn in their "on" state or described in a grey line "Shown when …".

Sample data in the mockups (stores, people, numbers) is made up.

---

## Stores

### Stores · `/stores` · `app/stores/page.tsx` · mockup `Stores-Stores.dc.html`
Who: admins (the page has no admin check of its own; the menu and the database keep others out).
Head: crumb "Stores", title, sub. Action **+ New store** (button: opens the store form at the top).
Sections, in the code's order: the store form (when open), the godown's delivery slots (when editing a godown), the
staff box and the shop's own items (when editing or "Staff"), "Close staff", then the stores table. The mockup puts
the table first (the everyday view) and the boxes that open below it.
1. **Store form** (card "New store" / "Edit store"):
   - Name, Code (upper-cased), Type (select: Dark store · 10 min / Godown · 2 day / Retailer · B2B), Address.
   - Location from Google Maps (paste coordinates or a maps link; error when it has none), Latitude, Longitude.
   - **Pick on map / Change on map** (button) → map dialog: **Close**, search field ("Search an area, street or
     landmark"), suggestion rows (buttons), the map, **Use my current location**, **Confirm this location** (off
     until zoomed in close).
   - Service radius (m), Opens at, Closes at (time).
   - Dark store only: Promise from (minutes), Promise to (minutes), Rider assignment radius (m), tick "Assign riders
     automatically when packing starts (nearest free online rider)".
   - Godown only: First slot (days after today), Days of slots offered; a new godown: "Save the godown, then edit it
     again to add its delivery slot windows."
   - Retailer only: Delivery (select: Shop delivers / RATION delivers), Orders (select: the shop checks every order /
     accepted at once when in stock), Minutes to confirm an order (only while the shop checks), Contact phone,
     GSTIN (required); a new retailer: "Save the retailer, then edit it again to add its staff."
   - FSSAI licence number (optional), Minimum order (₹), Delivery fee (₹), Free delivery above (₹).
   - Tick "Open for orders once saved" (new store only); tick "Demo for reviewers…" (not for a retailer).
   - **Save store**, **Cancel**.
2. **Delivery slots · <godown>** (editing a godown): rows of Start, End (time), Capacity, Active tick, **Save** (on
   when changed), **Delete** (asks first); a new row Start, End, Capacity, **+ Add slot**.
3. **Staff · <store>**: table Name, Phone, Role; a retailer's rows have **Remove** (asks first); RATION stores none.
4. **Shop's own items · <shop>** (retailers): Item, MRP, Price, GST, Status; **Hide** / **Show again** per row.
5. **Close staff** (button; when the boxes were opened with a row's Staff).
6. **Stores table**: Store (name, code, "Demo for reviewers"), Type tag, Address, Radius, Hours, Delivery (promise,
   slots or shop's mode), State (Open / Closed by hours "Opens at …" / Closed by RationMart / Closed by the shop with
   reason, note, since, "Customers see: …"; a retailer without GSTIN "Hidden: GSTIN missing"):
   - State column: **Close now** (opens: Reason select [Rain or flood, No riders, Power cut, Stock count, Staff
     shortage, Other], Note field (required for Other), **Close now** (red), **Cancel**) or **Open now**.
   - Row actions: **Open shop** (retailers: work in the shop's own console as its owner), **Staff**, **Edit**.
Counts: **21 buttons · 0 links · 37 inputs · 0 tabs.**

### Store open/close and busy log · `/stores/log` · `app/stores/log/page.tsx` · mockup `Stores-Log.dc.html`
Who: admins. Head: crumb link **Stores**, title "Store open/close log", sub.
Filters: From (date), To (date), Store (select: All stores / each), **Download CSV** (off when empty).
1. Table: Time, Store, From, To (green/red), Who, Reason. Empty: "No changes in these days …". Over 5,000 rows: a line.
2. **Busy log** section: text; **Download CSV**; a card per dark store now (state, open orders, riders, promise,
   since); table Time, Store, From, To, Why. Empty: "No busy changes in these days."
Counts: **2 buttons · 1 link · 3 inputs · 0 tabs.**

### Shop clawbacks · `/stores/clawbacks` · `app/stores/clawbacks/page.tsx` · mockup `Stores-Clawbacks.dc.html`
Who: admins. Head: crumb link **Stores**, title, sub. Filter: Show (select: To settle / Settled / Waived / All).
Table: When, Shop, Order (link to the order), Ticket (link to the ticket), Items, Amount, Status (+ note, by whom);
row actions while open: **Settled**, **Waive** (a box asks for the reason; nothing without one); otherwise **Reopen**.
Empty: "Nothing here …".
Counts: **3 buttons · 3 links · 1 input · 0 tabs.**

## People

### People · `/people` · `app/people/page.tsx` · mockup `People-People.dc.html`
Who: admins. Head: crumb "People", title. Search form: field "Name, phone or email", Role (select: Every role,
Customer, Rider, Store staff, Support, Retailer staff, Admin, Accountant (CA)), **Search**.
**Console 2 adds** its people tools (`ExtensionPeopleTools`: above the table and a column at the end of each row).
1. Line on roles (given only by the company owner).
2. **Two-step login (admins and the accountant)**: table Admin, Phone, Authenticator; **Remove authenticator** (asks
   first; not for yourself or the owner).
3. People table: Person (link to their page, email), Phone, Role (retailer staff "managed on Stores"), Orders (last),
   Wallet, Joined. Empty: "Nobody matches …". Pager when over 50: **Newer**, **Older**.
The mockup puts the people table before the two-step card (the list is what the page is for).
Counts: **4 buttons · 1 link · 2 inputs · 0 tabs.**

### One person · `/people/[id]` · `app/people/[id]/page.tsx` · mockup `People-Person.dc.html`
Who: admins (reached from People; no menu entry of its own, by design). Head: crumb link **People**, name, role tag,
**All people** (link button).
1. Profile (phone, email, joined, wallet, referral code, referred by, privacy notice agreed: time, version, app/web).
2. Orders (counts, spent, first, last). 3. Addresses (label, default, address, "For <name, phone>").
4. Orders table, link **Search all orders**; Order (link), Placed, Location, Status (+ Failed delivery), Items, Total;
   pager **Newer**, **Older** (over 20).
5. Tickets: ticket (link), status, priority, category, its order (link), date.
6. Wallet (latest 20): amount, kind, note, order (link), date.
Counts: **2 buttons · 7 links · 0 inputs · 0 tabs.**

### Wallet credit · `/people/wallet` · `app/people/wallet/page.tsx` · mockup `People-Wallet.dc.html`
Who: admins. Head: crumb link **People**, title, sub with link **Settings › Wallet credit** (goes to `/settings`,
not to the card's anchor).
1. Customer: Mobile number, **Find**; result line and their recent wallet lines; "No one with that number."
2. "The wallet is Off" card (when Settings › Wallet is Off) with link **Settings › Wallet**.
3. Credit (a customer found and the wallet On): Amount (₹, at most …), Reason, **Credit the wallet** (asks first above
   the confirm amount).
Counts: **2 buttons · 3 links · 3 inputs · 0 tabs.**

### Account deletions · `/people/deletions` · `app/people/deletions/page.tsx` · mockup `People-Deletions.dc.html`
Who: admins. Head: crumb link **People**, title, long sub (what is deleted and kept).
1. Grace days: field (1-30), **Save**, Last changes (button + link).
2. File a request for someone: Their phone number, How they asked (optional), **File the request**.
3. Requests: Status select (Waiting / Deleted / Kept (cancelled) / All, with counts); table Asked, Who, From,
   Status, Deleted on, Notes; while waiting **Delete now** (red, asks first, off while an order or refund is open),
   **Cancel request**. Empty: "No requests here".
Counts: **5 buttons · 2 links · 4 inputs · 0 tabs.**

## Reports

All report pages: admins only. **Console 2 adds** its Real figures filter (`ExtensionStatsFilter`) on Profit by
location, Payments, Usage and Forecast.

### Profit by location · `/reports/margin` · mockup `Reports-Margin.dc.html`
Filters: From, To (dates), Location (All locations / each). Stats: Delivered orders, Item sales, Gross margin,
Refunds and credits, Written off, Served no income. Table per location (13 columns: Location, Orders, Avg. order,
Item sales, Cost, Margin, Margin %, Cost known for (gold under 80%), Fees, Discounts, Refunds, Written off, Served no
income with failed count). Cards Most margin / Least margin (code, item, units, margin). Disclosure **How these
figures are worked out**.
True profit per order (3 Dec 2026 set, mock31): card with **sort** select (lowest profit first), **Download CSV**, an order link per row, **Show 50 more**.
Counts: **3 buttons · 5 links · 4 inputs · 0 tabs** (were 1 · 0 · 3 · 0).

### Stock health · `/reports/stock-health` · mockup `Reports-StockHealth.dc.html`
Filters: Period (7/30/90 days), Location. Stats: each location "available now" (red under 90%). Longest out of stock
table (Item, Location, Hours out, Now). Waste by reason, Most-wasted items. Disclosure **How these figures …**.
Counts: **1 button · 0 links · 2 inputs · 0 tabs.**

### Unmet customer demand · `/reports/unmet-demand` · mockup `Reports-UnmetDemand.dc.html`
Filters: Period (24 h / 7 / 30 / 90 days), Location. Six stats; the last has link **See them on the map** (Sections).
Searches that found nothing in stock (table), Items wanted while out of stock (table), Why checkouts failed (list).
Counts: **0 buttons · 1 link · 2 inputs · 0 tabs.**

### Search quality · `/reports/search-quality` · no mockup yet (6 Dec 2026 build, search, 0191)
Filters: Period (24 h / 7 / 30 / 90 days), Location, tabs Customers / Business shops. Five stats (searches, found
nothing, found only out of stock, typed again, led to an add). Adds by where they came from, Adds from search by
position, Searches that found nothing (link **Customer words ›**, and the AI's waiting suggestions), Adds from Home by
place, Searches typed again. Details in `search-6dec.md`.
Counts: **0 buttons · 2 links · 2 inputs · 2 tabs.**

### Usage and returning customers · `/reports/usage` · mockup `Reports-Usage.dc.html`
Filters: From, To, Location, Channel (All / App / Website / B2B); red line when From is after To. Stats: Visits,
Visits that ordered, Carts left, Checkouts that failed, App downloads from the website. The way to an order (funnel),
Why checkouts failed, By channel (table), By day (scrolling table), Returning customers by week (3 mint stats, cohort
table). Disclosure **How these figures …**.
Counts: **1 button · 0 links · 4 inputs · 0 tabs.**

### Payments · `/reports/payments` · mockup `Reports-Payments.dc.html`
Sub link **Settings › Payment options**. Filters: From, To, Location. Stats (6). How customers paid (table + COD
line), Online payments by method (table), Online attempts per day (bars), Why payments failed, Latest failures
(order number links).
Counts: **0 buttons · 2 links · 3 inputs · 0 tabs.**

### Login codes · `/reports/login-codes` · mockup `Reports-LoginCodes.dc.html`
Sub link **Settings › Login codes**. Filter: Show (Last day / 2 / 7 / 30 days).
**AI** card (Login-code advice, labelled AI): "Raise the ceiling to N an hour" with **Accept**, **Edit** (→ ceiling
field + **Save**), **Reject**; or "This looks like an attack, not growth" with Accept (keep the ceiling) and Reject.
Accept/Edit change the ceiling through the admin's Settings path and record the decision under the admin. When the
advice is off: a line with link **AI features**. Stats (5). Codes per hour chart with the ceiling line.
Counts: **4 buttons · 2 links · 2 inputs · 0 tabs.**

### Ask your data (AI) · `/reports/ask` · mockup `Reports-Ask.dc.html`
Sub link **Assistant**. When off: line with link **AI features**. Question textarea; three example questions
(buttons that fill it); **Ask**. **AI** answer frame (provider named): answer, figures table (long values have a
**more/less** toggle), "every figure found" or a red "Not matched" box, caveats, **Open <report>** links (one per
report used), **This is right** / **This is wrong** (then "Marked right/wrong. Thank you.").
Counts: **7 buttons · 3 links · 1 input · 0 tabs.**

### Forecast (AI) · `/reports/forecast` · mockup `Reports-Forecast.dc.html`
Filters: Location (dark stores and godowns), **Refresh now**. When off: line with link **AI features**. **AI**
information frame (method, as of). Item card (when an item is picked): figures, chart (ordered, forecast AI,
out-of-stock days), **All items**, **Show the figures as a table / Hide the figures** + table. Items table: item name
(button: opens that item), next 7/14 days, a day, error (red over 50%), bias, days out, looked for while out.
Counts: **4 buttons · 1 link · 1 input · 0 tabs.**

### Alerts (AI) · `/reports/alerts` · mockup `Reports-Alerts.dc.html`
When off: line with link **AI features**. **AI** information frame. A card per kind with alerts (Refund and
missing-item claims, Stock lost, Failed deliveries by rider, by area, Sudden demand): severity, title, **Open** link,
detail, customer name and phone (claims only, admins only, never sent to AI); unseen: Note field + **Mark as seen**;
seen: "Seen by … on …". None: "Nothing unusual." Thresholds card: 12 number fields (days looked at, at least, times
usual, share of orders, recent days, compared with, stock lost ×, stock lost at least, failed ×, failed at least,
demand ×, demand units), **Save thresholds**, Last changes. The mockup adds a row of five counts per kind (data only).
Counts: **3 buttons · 3 links · 13 inputs · 0 tabs.**

## Company

### Company · `/company` · `app/company/page.tsx`, `components/company.tsx` · mockup `Company-Company.dc.html`
Who: admins (Console 2's Books show it read-only to the accountant). Head: title only (no breadcrumb, unlike the
other Admin pages), sub.
1. Company and contacts: 12 details (legal name, registered address, state GST code, company email, phone, website,
   support email, phone, WhatsApp, grievance officer, email, phone); **Edit** → the same 12 as fields, **Save**,
   **Cancel**.
2. Brand and licences: Trademark (select: Not applied for / Applied for ™ / Registered ®), tick "The company's FSSAI
   licence is applied for".
3. Registrations: **Add** → Kind (GSTIN, CIN, FSSAI, PAN, TAN, TCS GSTIN, Udyam, Trade licence), Number, From, Until
   (Expires on for FSSAI), Note, **Add/Save**, **Cancel**; table rows with **Correct or end**.
4. FSSAI licence of each location: rows with **Edit** → number field, expiry date, **Save**, **Cancel**.
5. Payment accounts: **Add** → Gateway (Cashfree/Razorpay), Merchant ID, Mode (Test/Live), From, **Add**, **Cancel**;
   rows with **End today** (current only, asks first).
6. Changes (latest 15).
Counts: **14 buttons · 0 links · 25 inputs · 0 tabs.**

## AI

### AI features · `/ai` · `app/ai/page.tsx` · mockup `AI-Features.dc.html`
Who: admins. Head: crumb "Admin", sub (company rule, AI badge), **AI scorecard** and **AI reports** (link buttons;
the latter with "N new"). A line explaining both. Last changes (ai_features).
1. Providers on the server (local model, Gemini, Claude, vision service; no controls).
2. One card per AI feature (26 in the database): purpose, success measure, fallback, by provider, last 30 days,
   last reviewed; **Mode** (Off / Admins only (testing) / On for everyone it serves), Owner, Monthly budget (US$),
   Uses per person a day; for features that call a model: provider order with **↑**, **↓**, **Remove** per provider and
   **+ <provider>** for the others, Local model and Gemini model pickers (select ending in "Another name…" which turns
   into a text box); the route hint; Notes; **Save**, **Mark reviewed today**.
   The mockup draws two cards in full (one with a provider order, one that runs in the database) and lists the other
   24 by name and mode, with the same controls.
3. Recent suggestions: Feature filter (select); table When, Feature, For, Decision, Answered by, Cost, Time.
Counts: **7 buttons · 3 links · 8 inputs · 0 tabs.**

### AI scorecard · `/ai/scorecard` · mockup `AI-Scorecard.dc.html`
Who: admins. Sub link **AI features**. Filter: Period (Last 7/30/90 days). Table: Assistant, Tasks, Done, Decided,
Accepted, Accepted as is, AI time, Person's time, Rejected with a note /100 (red from 5). Total line. "What the numbers
mean" card. Empty: line.
Counts: **0 buttons · 1 link · 1 input · 0 tabs.**

### AI reports · `/ai/reports` · mockup `AI-Reports.dc.html`
Who: admins. Sub link **AI features**. Reports card with Status (select: New / Reviewed / Dismissed / All, counts).
Each report: status, reason, feature, app/website, when, provider; Asked and the **AI** answer side by side;
customer's note; who handled it; field "What was done", **Reviewed**, **Dismiss**, **Back to new** (not new).
Counts: **3 buttons · 1 link · 2 inputs · 0 tabs.**

## Settings

### Settings · `/settings` · `app/settings/page.tsx` · mockups `Settings-1-Company`, `-2-Orders`, `-3-Stock`, `-4-Money`, `-5a-Customers`, `-5b-Customers`
Who: admins; the Owner settings card only for the company owner; the Cloud server card only once the server answers.
Head: crumb "Admin", sub with link **Settings changes**, action **Settings changes** (link button). "On this page":
5 section links and 24 card links (+ "Console 2" in Console 2). Then five sections of cards. **Console 2 adds** a
sixth section, Console 2 (its own cards). Counts below are per board; the head and contents are counted on board 1.

**Board 1 · 1. Company and launch** — 14 buttons · 38 links · 24 inputs
- Head and contents: 31 links.
- Company: text, link **Open Company**.
- Opening soon: tick "Opening soon: no store serves customers yet", City, Planned areas (textarea), **Save**, status
  line, Last changes.
- Reviewer logins and the demo store: tick "Reviewer logins on"; demo store box: per store **Put demo stock on**, field
  Demo units per item (when none: line with link **Stores**); logins table (Number, App, Note field, New code field,
  Last login, Test order, **Save**, **Switch off/on**, **Remove** (asks first)); add form Phone number, App (select),
  Code, Note, **Add reviewer login**; disclosure **Last tries (n)**; Last changes.
- Cloud server (when the server answers): laptop AI status, hidden features; tick "Hide these AI buttons …"; six
  feature ticks (AI search, Find a product from a photo, Lens, Reading list photos, Shopping list to cart, Voice
  ordering); backups status; field "Warn when the PC has not copied a backup for (days)"; **Save**; Last changes.
- Owner settings (owner only): Yes tick "Customers can order (Every section)"; App versions: per app (customer,
  delivery) Lowest version, Latest version, Update link, Message, **Save**; Last changes ×2 (customer ordering, app
  versions).

**Board 2 · 2. Orders and delivery** — 10 buttons · 5 links · 14 inputs
- Orders nobody accepts: 5 minute fields, **Save times**, Last changes.
- Handwritten lists: "No answer: try again after (minutes)", **Save**, Last changes.
- Order for someone else: 3 fields (metres, share hours, location request hours), **Save**, Last changes.
- Family cart: 3 fields (most people, invite days, most items), **Save**, counts line, Last changes.
- Missing-item refunds: Claims that need an admin, … within these days, **Save**, Last changes.
- Morning deliveries (3 Dec 2026 set, mock31): Delivery window from, … to, Changes close at, Orders and pick list made at, 3 store checkboxes, end-message checkbox, links to the item list and Pricing and margins, **Save**, Last changes.

**Board 3 · 3. Stock and freshness** — 23 buttons · 7 links · 12 inputs
- Freshness promise: Yes tick "Keep the freshness promise (10 min, 2 day (B2C))", Last changes.
- Shelf life by kind: rows Kind, Days field (+ **Save** when changed), where it comes from (**AI**-researched rows: "Researched,
  to review", **Source** link, confidence), **Reviewed** (researched rows), **Remove** (asks first); add: Add a kind
  (select), Days, **Add**; Last changes.
- Cold chain: minutes field, **Save**, Last changes.
- Low-stock levels: link **Low-stock levels**, N days, Level with no sales, tick "Alert the store and admins",
  **Save**, Last changes.
- Banned goods: three word lists (Banned words, Medicine words, Allowed names) each a textarea + **Save**; Hidden
  table with **Allow…** / **Sold without prescription (OTC)…** → reason field, **Mark allowed** / **Mark OTC**,
  **Cancel**; Marked table with **Take the mark off…** → reason, **Take it off**, Cancel; **Check every product now**;
  disclosure **What happened (last n)**; Last changes.

**Board 4 · 4. Prices and money** — 9 buttons · 7 links · 24 inputs
- Price guard limits, staffing and price areas: Largest step, Days between changes, Profit floor, Clearing days, tick
  "Staples are never raised for a surge"; Orders needed to learn, Within (weeks), packer and rider rates; **Save limits
  and staffing**; price areas list; Code, Name, State, DCA centre, Mandi district, Latitude, Longitude, Radius; **Add
  or change a price area**; Last changes ×2 (pricing, staffing).
- Payment options: ticks Online payment, UPI, Cards, Netbanking, Cash on delivery; link **Payment figures**; Last
  changes.
- Wallet: state line, **Switch On / Switch Off** (asks first), Last changes.
- Wallet credit by admins: link **Wallet credit**; At most in one credit (₹), Ask to confirm above (₹), **Save**, Last
  changes.
- Rider cash (cash build, 0171; not in the mockup and not in the board totals above: +4 buttons, +4 inputs, +1 contents
  link): the four values with hints (Rider cash limit, Rider hands cash to a store within (hours), Store hands rider
  cash to the admin within (hours), Alert when a store's uncollected cash passes); **Change**, then the four fields,
  **Save**, **Cancel**; Last changes ("Cash rules"). The same card is on Riders › Delivery rules.

**Board 5a · 5. Customers, the apps and the website (1 of 2)** — 11 buttons · 3 links · 28 inputs
- Home rows: 8 Yes ticks (Today for you, Combos, Because you bought, Deals today, Packed today, Trending near you,
  Brands you buy, Recently viewed); 9 number fields; **Save**, **Refresh now**; Combo names list with **Change**,
  **Remove** (asks first); form Name, Categories, Order, tick In use, **Save**, **Cancel**; **Add a combo name**; Last
  changes ×2 (home rows, combo names).
- Ratings and the area waitlist: 7 number fields, **Save**, Last changes.

**Board 5b · 5. (2 of 2)** — 8 buttons · 4 links · 8 inputs
- App download on the website: tick "Show “Get the app” on the website", Download link, **Save**, Last changes.
- Login codes: link **Codes per hour**, Ceiling, Alert share, Times usual, **Save**, Last changes.
- SMS messages: Sender ID, **Save**; per message (5: Login code, Order placed, Out for delivery, Delivered, Refund done)
  Text textarea, DLT template ID, **Save**, **Copy text**; Last changes.

Settings totals: **75 buttons · 64 links · 110 inputs · 0 tabs.**

**5 Dec 2026, veg build** (not in the totals above): new card **Vegetarian home** in 5. Customers after Business Home: the counts, Shelves without food (chips with ×), Add a shelf without food (select) and **Add**, **Save**, Last changes (0180). Details: `veg-5dec.md`.

**5 Dec 2026, standing build** (not in the totals above): new card **Standing orders** (on or off) after Business orders; Business orders' text says the bill is made just before the order leaves (0173). Details: `standing-5dec.md`.

**4 Dec 2026 build** (not in the totals above): Home rows gains 4 switches, numbers, word lists, the hero by the day and **Rebuild Home now** (0148); new cards **Speed targets** (0152), **Business orders** (0151) and **Business Home** with the new page `/settings/business-home` (0154, not drawn: next mockups); Reports levels gains 5 B2B target rows (0155). Details: `built-4dec.md`.

### Settings changes · `/settings/log` · `app/settings/log/page.tsx` · mockup `Settings-Log.dc.html`
Who: admins. Filters: Setting (All settings / each), From, To ("After From" when wrong), **Download CSV**. Table Time,
Setting, Who (+ phone), What changed. **Show older changes** (when there are more). Empty line.
Counts: **2 buttons · 0 links · 3 inputs · 0 tabs.**

---

## Totals (group c, 27 boards, 22 screens)
| Screen | Buttons | Links | Inputs | Tabs |
|---|---|---|---|---|
| Stores | 21 | 0 | 37 | 0 |
| Store open/close and busy log | 2 | 1 | 3 | 0 |
| Shop clawbacks | 3 | 3 | 1 | 0 |
| People | 4 | 1 | 2 | 0 |
| One person | 2 | 7 | 0 | 0 |
| Wallet credit | 2 | 3 | 3 | 0 |
| Account deletions | 5 | 2 | 4 | 0 |
| Profit by location | 1 | 0 | 3 | 0 |
| Stock health | 1 | 0 | 2 | 0 |
| Unmet customer demand | 0 | 1 | 2 | 0 |
| Usage and returning customers | 1 | 0 | 4 | 0 |
| Payments | 0 | 2 | 3 | 0 |
| Login codes | 4 | 2 | 2 | 0 |
| Ask your data (AI) | 7 | 3 | 1 | 0 |
| Forecast (AI) | 4 | 1 | 1 | 0 |
| Alerts (AI) | 3 | 3 | 13 | 0 |
| Company | 14 | 0 | 25 | 0 |
| AI features | 7 | 3 | 8 | 0 |
| AI scorecard | 0 | 1 | 1 | 0 |
| AI reports | 3 | 1 | 2 | 0 |
| Settings (6 boards) | 75 | 64 | 110 | 0 |
| Settings changes | 2 | 0 | 3 | 0 |
| **Total** | **161** | **98** | **230** | **0** |

## Found while reading (for the build)
- Login codes report: the chart's caption says "Blue: codes sent" but the bars are the primary green.
- Settings › Wallet credit by admins: both fields open empty; the saved limits are never shown until you save again
  (only the hard-coded "Starting values" text).
- Wallet credit page links to `/settings`, not to the card (`/settings#wallet-credit`).
- Company page has no breadcrumb (every other Admin page says "Admin").
- Stores and People pages have no admin check of their own (others say "Only admins …"); the menu and the database
  keep others out.
- Low-stock levels and Login codes cards: Save is always on, even with nothing changed (other cards turn it on only
  after a change).
- One person (`/people/[id]`) has no menu entry; it is reached from People (by design).
