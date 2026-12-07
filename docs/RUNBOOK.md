# RATION technical-owner runbook

Step-by-step tasks for the person running the platform. RATION runs on its own Supabase stack (self-hosted in
Docker: production on the PC today, on the planned Hostinger server later), not on Supabase's cloud. Most tasks have a
Console page; where this guide gives SQL, run it as the database owner with `psql` on the computer that runs that
system (production's database listens only on 127.0.0.1, port 56322). Never paste the service role key, database
password, gateway key secrets or webhook secrets into chat, tickets or code; they go only into the system's own
settings file (`infra/production/production.env` for production), which the start writes into the stack.

Going live, and what to do when the site is down, payments fail, login codes do not arrive or the PC
dies: [docs/production/go-live.md](production/go-live.md).

## 1. Company details, registrations and contacts

The website (About, Contact, Terms, footer) and the app (Help, legal pages) read these from the
database through `public.company_details()`. The website picks up changes within an hour; the app
within a day or on restart.

**Use the Console:** Admin > **Company** (Console 1, and Console 2, the same Console; migration 0075)
has the legal name, registered address and state, the support phone, email and WhatsApp, the
grievance officer, the registrations with their dates (GSTIN with its start date, CIN, the company's
FSSAI licence with its expiry), each dark store's and godown's FSSAI licence, and the payment
accounts (gateway, merchant ID, test or live, from when: identifiers only, never keys). A new
registration of the same kind ends the old one the day before; every change is logged. The SQL below
does the same by hand, for the database owner.

Since 0113 (brandlegal build) the Company page also has **Brand and licences**: the trademark sign
(applied for: RationMart™; registered: RationMart®, only once the certificate is issued) and "the
company's FSSAI licence is applied for" (the pages say "Applied for (number to follow)" until the
number is added under Registrations). The brand is RationMart on rationmart.in with
support@rationmart.in and grievance@rationmart.in; the owner fills in the registered office, CIN,
GSTIN, support phone and the grievance officer's name and phone. Every page's footer, About and
Contact, both apps (Account > About RationMart in the customer app, the Account tab in the delivery
app) and the legal pages show what is filled in.

The legal pages (Terms, Privacy, Refunds and cancellation, Shipping and delivery) are drafts for the
lawyer in `packages/shared/src/legal.ts`, one text for the website and the app, with the one-screen
privacy notice at first login (`privacyNotice`). When the lawyer changes the notice's wording, give
it a new `PRIVACY_NOTICE_VERSION`: everyone is asked to agree again, and each agreement's time is in
`public.privacy_notice_acks` (Console: `admin_privacy_notice_acks(<user id>)`).

```sql
-- Registered office and GST state (29 = Karnataka; use your state's code)
update core.legal_entities
   set registered_address = '<full registered address as on the certificate of incorporation>',
       state_code = '29'
 where code = 'ZRP';

-- Registrations. valid_from is the date on the certificate.
insert into core.registrations (legal_entity_id, kind, number, state_code, valid_from)
select id, 'gstin', '<15-character GSTIN>', '29', '<YYYY-MM-DD>' from core.legal_entities where code = 'ZRP';
insert into core.registrations (legal_entity_id, kind, number, valid_from)
select id, 'cin', '<21-character CIN>', '<YYYY-MM-DD>' from core.legal_entities where code = 'ZRP';
insert into core.registrations (legal_entity_id, kind, number, valid_from, valid_to)
select id, 'fssai', '<14-digit licence number>', '<YYYY-MM-DD>', '<expiry YYYY-MM-DD>' from core.legal_entities where code = 'ZRP';

-- Support number (E.164 without "+") and the grievance officer the e-commerce rules require
update core.brands
   set support_phone = '91XXXXXXXXXX',
       grievance_officer_name = '<name>',
       grievance_officer_email = 'grievance@rationmart.in',
       grievance_officer_phone = '91XXXXXXXXXX'
 where code = 'RATION';

-- Check
select public.company_details();
```

A registration that changes (new GSTIN after a move, renewed FSSAI licence) gets a new row; set
`valid_to` on the old one instead of editing it, so old invoices keep showing what was valid then.

## 2. Razorpay

Razorpay is the backup gateway and is Off today (Cashfree is the main one).

1. In the system's settings file (`production.env`): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
   `RAZORPAY_WEBHOOK_SECRET`, then start again. Test keys first, live keys at launch.
2. Record the merchant account so payments are stamped with it (identifiers only, no secrets):

   ```sql
   insert into core.payment_accounts (legal_entity_id, brand_id, label, merchant_ref, mode)
   select e.id, b.id, 'Razorpay RATION', '<merchant id from the Razorpay dashboard>', 'test'
     from core.legal_entities e join core.brands b on b.legal_entity_id = e.id
    where e.code = 'ZRP' and b.code = 'RATION';
   -- when switching to live: set valid_to = now() on the test row and insert a 'live' row.
   ```
3. Razorpay dashboard webhook: URL `https://api.rationmart.in/functions/v1/razorpay-webhook`,
   events `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`, secret = the
   `RAZORPAY_WEBHOOK_SECRET` value.

## 3. Background jobs (refunds, unpaid orders and the rest)

1. Nothing to set by hand. Every start of a system stores the functions address and the service key in Vault
   (`public.set_notify_config`), serves the edge functions (no deploy step) and schedules the timed jobs again
   (`schedule_background_jobs`, `schedule_delivery_jobs`, the clean-up of the jobs' history and the rest).
2. Check the jobs: `select jobname, schedule, active from cron.job order by jobname;`. Expect 27 (times in UTC;
   India is 5:30 ahead):

   | Every | Jobs |
   | --- | --- |
   | minute | `ration-rider-offers`, `ration-rider-assign`, `ration-order-wait`, `ration-store-ops`, `ration-home-packages`, `ration-catalog-purge`, `ration-waitlist-sms` |
   | 5 minutes | `ration-payments-worker`, `ration-expire-proposals`, `ration-morning-jobs`, `ration-b2b-jobs` |
   | 10 minutes | `ration-expire-unpaid`, `ration-notifier`, `ration-two-day-plan`, `ration-cash-checks` (the rider cash alerts, 0171), `ration-close-day` (the quiet alert for a store not closed for the day, 0187) |
   | hour | `ration-account-deletions` (minute 23), `ration-b2b-prices` (minute 13; does nothing while the automatic B2B prices are Off; since 0189 it reads the sources only at the set time, once a day at 4 pm India time to start, and makes up a missed reading within 3 hours) |
   | day | `ration-housekeeping` (03:17; since 0186 it also removes customers' kept messages after 90 days, and since 0196 it marks AI suggestions nobody decided within 14 days as Expired), `ration-stock-levels` (20:37), `ration-analytics-nightly` (20:07), `ration-discover-nightly` (20:52), `ration-cron-history` (21:41, keeps 14 days of the jobs' run history), `ration-speed-signals` (18:11, 23:41 in India: opens an admin alert for each speed signal crossed, 0181), `ration-search-words` (21:27, 02:57 in India: the AI's customer-word suggestions once every N days, nothing while that AI feature is Off, 0191) |
   | week (Sunday) | `ration-shelf-guide-weekly` and `ration-speed-weekly` (21:47) |

3. Refunds that failed six times need a person. They raise a `refund_failed` Console alert (it rings for admins) and
   are listed on **Console > Support > Failed refunds**: **Try again** puts one back in the queue (not offered when
   Cashfree cancelled it, or when the payment has no room left), **Paid by transfer** records a bank or UPI transfer
   with its reference. Both are logged under the admin. Refunds left "submitted" over 6 hours are asked about again
   by the payments worker by itself.
4. Extra money (a payment short of what was due, a booking or dues paid twice, a paid gateway order with no order
   here) is kept in `public.extra_payments` and raises an `extra_payment` alert. Short and paid-twice money is
   refunded by the payments worker; a payment with no order here is held for a person to decide.

## 4. Apps

- Permanent identifiers (never change after the first upload): customer app
  `com.zrainbowpride.ration`, delivery app `com.zrainbowpride.ration.delivery`; reserved for the
  retailer app: `com.zrainbowpride.ration.partner`.
- Before the first EAS build: create the Expo organisation, run `npx eas init` in `apps/mobile` and
  `apps/rider` (adds `owner` and `extra.eas.projectId` to app.json), and set
  `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (anon key only) in the EAS
  environment. Release builds refuse to start without them.
- Keep the Android upload keystore that EAS generates: the Play Store version must be signed with
  the same key for APK users to update without reinstalling.
- Build profiles (`eas.json`): `play` (the Play Store build: an app bundle, `.aab`, on its own update
  channel `play`) and `production-apk` (signed APK for the website's download page, channel
  `production`), both in the EAS **production** environment, both counting the version code up by
  themselves (`autoIncrement`). Another system builds its own variant with its own profile and
  `APP_ID_SUFFIX` / `APP_NAME_SUFFIX` (added to the app id and the name), so it installs beside the
  real app.
- **The Play Store build** (`eas build --profile play --platform android` in `apps/mobile` and in
  `apps/rider`, or GitHub > Actions > **Android apps**, Build `play`): the real app on production's
  server, with test numbers off and no "Test build" lines. Each `app.config.js` stops the build when
  it is not: a test app's id or name (`APP_ID_SUFFIX` / `APP_NAME_SUFFIX`), `EXPO_PUBLIC_TEST_NUMBERS=on`,
  the test payment gateway, or an API address that is not public https (missing, `http://`,
  `localhost` or a home network address). `npm run prod -- app-keys` stores the right values.
- **16 KB pages, before every Play Store upload** (Google's rule for apps for Android 15+, since
  1 Nov 2025): download the `.aab` from the build's page on expo.dev, then on the PC
  `node scripts\system\apk.mjs 16kb <the .aab file>` (also takes an `.apk`). "Ready to upload" (exit 0)
  means every 64-bit native library is 16 KB aligned; otherwise it names the library that is not, and
  that library needs a newer version. `publish-app` runs the same check on every APK it puts on the
  download page and says so when one fails. Android's own tool gives the same answer for an APK:
  `zipalign -c -P 16 -v 4 <file.apk>` (Android SDK build tools 35 or newer).
  The map library: MapLibre React Native 11.5.0 uses MapLibre Native Android 13.6.1
  (`org.maplibre.gl:android-sdk-opengl`), whose 64-bit `libmaplibre.so` (arm64-v8a, x86_64) has
  16 KB aligned segments (checked 27 Nov 2026 on the library from Maven Central with this script and
  `readelf -l`): no update needed. React Native 0.88's own libraries are built for 16 KB pages.
- **Update inside the apps** (both apps, English, each notice closes with **Not now** and comes back
  at the next start; never on the cart, payment, address or dues screens of the customer app, never
  while the rider has an order accepted and not yet delivered or an order open):
  - *An update is ready* (**Restart now**): a code update over the air (GitHub > Actions > **App
    update**) that has finished downloading. The app looks for one when it opens, and again when it
    comes back after half an hour, so nobody waits for the next-but-one open.
  - *A new version is available* (**Update**): the website's download page has a newer build of this
    app than the one installed (its version code; `publish-app` writes it beside the APK and the
    website gives it at `/download/builds`). Update opens the APK; Android installs it over the old
    app as an update, so the login stays. Only the website's APK offers this: the Play Store build
    (channel `play`) is updated by the Play Store only (Google forbids an app updating itself any
    other way). An APK copied into the apps folder by hand, not with `publish-app`, offers nothing.
  - Code updates for the real apps go to both channels: **App update** with channel `production`
    (the website's APK) and again with channel `play` (the Play Store's), once it is out.
- **One-time setup so `app-update` sends code updates by itself** (a You step, about 10 minutes):
  1. Expo token: expo.dev > account **zrainbowpride.tech** > Settings > **Access tokens** > Create
     token (name it `github-actions`), and copy it once.
  2. GitHub secret: the main repository on github.com > Settings > Secrets and variables >
     **Actions** > New repository secret, name `EXPO_TOKEN`, paste the token, Add secret. The
     **App update** and **Android apps** workflows both use it; without it they stop with "Add the
     EXPO_TOKEN repository secret first".
  3. GitHub's tool on the PC (PowerShell): `winget install GitHub.cli`, open a new PowerShell, then
     `gh auth login` (GitHub.com, HTTPS, "Login with a web browser", enter the code it shows), and
     check with `gh auth status`.
  4. Try it: `node test-system/run.mjs app-update customer "First update over the air"`. With `gh`
     logged in it starts the workflow and follows it to the end; the test app then shows "An update
     is ready" with Restart now.
  Until this is done, a new build installs over the old app as an update from rationmart.in/download.
- **Please update:** Business Console > Settings > **Owner settings** (the company owner only):
  each app's lowest build that may be used, latest build, update link and message. Below the
  lowest build the app cannot be used until it is updated; below the latest it shows a notice.
  These are build numbers (the version code: expo.dev > Builds, or the download page's
  /download/builds), since every build says version 0.1.0 (release build, 5 Dec 2026). A build
  number set as "1.2.0" before then counts as build 1.
  Every APK real people install must have this check (it is in from stage E).

## 5. Numbering

Every RATION number is letters and digits only, with no hyphens (migration 0111: TRAI's rule rejects
hyphens in SMS variables). Orders: brand prefix, financial year (April to March) and 12 digits, e.g.
`RT26482910365571` (migration 0090). Help requests (`RTT260000012`), invoices (`RTI260000012`) and
credit notes (`RTC260000012`) count per brand and financial year in `core.document_series`; do not
edit it by hand. Purchase orders: `PO261100001` (PO, YYMM, number). Stock arrivals (Influx IDs):
`INRC0126110012` (IN, location code, YYMM, number). Searches and the assistants still find a number
typed with spaces or hyphens ("RT26 4829 1036 5571").

**SMS messages for DLT (Console > Settings > SMS messages, migration 0111).** Every SMS RATION sends
(login code, order placed, out for delivery, delivered, refund done) is listed there with its exact
text in DLT's format: Service Implicit, the brand RationMart in every text, at most 2 variables written
`{#var#}`, none last, plain text. Once: register each text on the DLT portal exactly as shown ("Copy
text"), with the sender ID (header); when DLT approves, paste each template ID and the sender ID there.
The system sends exactly that text with the values filled in, through MSG91's text SMS API with the
template ID (`MSG91_AUTH_KEY` in the settings file); a message with an empty template ID is not sent.
Changing a text clears its template ID (it needs a new approval). Then send one SMS of each kind to
test: log in (login code), place a cash order and take it to delivered (placed, out for delivery,
delivered), refund it to the wallet from a ticket (refund done).

**DLT registration, Stage 2 (decided 30 Nov 2026).** The application itself says honestly that we have
not started yet and are about to start.
1. **Sender ID (header): `RTNMRT`** (exactly 6 letters, short for RationMart). Only if DLT refuses it,
   register **`RATION`** as the second choice. Type the approved one into Console > Settings > SMS
   messages > Sender ID.
2. **Templates: for launch, register only the login code text** (Console > Settings > SMS messages >
   Login code, "Copy text"; Service Implicit). The four order texts (order placed, out for delivery,
   delivered, refund done) are a later upgrade: they stay unregistered with an empty template ID, so
   nothing is sent for them until they are registered and their IDs pasted.
3. When DLT approves, paste the login code's template ID and the sender ID in the Console, then log in
   once with a real number to test.
The waitlist's "We're now open" messages (section 6) wait queued until SMS works; their text is
registered with DLT when they are first sent.

## 6. Sections, invites and the waitlist

Business Console, **Sections**:

- Each section (10 min, 2 day, B2B) has **Taking orders** and **Invite-only** switches. A new
  project starts with 10 min and 2 day taking orders but invite-only, and B2B off.
- **Soft launch:** add your friends' phone numbers under Invites (optionally only for some
  sections). Everyone can browse the catalogue (Razorpay's website review needs it), only invited
  numbers can order.
- **After the soft launch:** switch off Taking orders for 10 min and 2 day. Customers then see
  "coming soon" and can tap Notify me; the list (phone, section, pincode) is under Waitlist, with
  CSV download and "mark notified".
- **The waitlist without a login (0139, decided 30 Nov 2026).** While Opening soon is on, "Join the
  list" on rationmart.in and in the app asks a name, an Indian mobile number (10 digits from 6 to 9)
  and the area, with a tick for one message: no login and no SMS. The website shows "are you human?"
  first (the Turnstile keys of section 29; the token is checked by the `waitlist-join` function, with
  the action "waitlist"); the app is not asked (it cannot show the check yet). Each number once per
  area ("You're already on the list"). Business Console, Main > **Area waitlist**: the counts (with
  "We're now open" queued), **Find an area or pincode**, **Download all (CSV)** and **Download** per
  area (name, phone, area), **Queue "We're now open"** for an area that has opened (each number once;
  sent once SMS works, Stage 2, after DLT), **Joined today** with **Delete** for a sign-up that is not
  real, **Remove a number** when its person asks (the log keeps its last 4 digits), and the **Daily
  limit** (India day): numbers a phone or computer may add (4 to start: the app's own install id, or
  the browser's own id on the website) and numbers one internet address may add (20 to start: mobile
  networks put many people behind one address). Both ids reach the database only as keyed one-way
  hashes, kept 2 days. Numbers are deleted on request, once their message is sent, and in any case
  after the area waitlist's months (Settings > Ratings and the area waitlist). Logged-in customers
  keep "Tell me when you deliver here" (Sections, with its map, unchanged). The `waitlist-join`
  function is deployed with the others (no login needed: `verify_jwt = false` in
  `supabase/config.toml`).
- **The launch event:** Settings > **Owner settings** > **Customers can order** (the company owner
  only). Unticked, every store shows offline to everyone but the owner and nobody else can order or
  send a photo list ("Ordering is not open yet"); people still browse everything. (The event code,
  guests signing up without a phone number, was removed on 28 Nov 2026 (0132): everyone logs in with
  their phone number; the preview of rationmart.in on the test system covers showing the shop.)

## 7. Locations, delivery slots and stock

- Business Console, **Stores**: each location has a type: dark store (10-minute), godown (2-day)
  or retailer (B2B). Customers never choose: the nearest dark store and nearest godown that cover
  the address serve them. Godowns never auto-assign riders (vans run routes).
- Godown delivery slots: edit the godown and add its windows (e.g. 09:00 to 13:00, capacity 30).
  "First slot" is how many days after today the earliest slot is; "days of slots" how many days
  are offered. Slots starting within 2 hours are not offered.
- **Store staff** work only at the locations they are added to (Stores > Staff shows who works
  where; only the company owner adds and moves them): those locations' orders, photo orders and
  cash. They have no stock access.
- **Opening a store each day** (dark store, godown, and a B2B shop's own console):
  1. Open the Business Console on the store's computer and log in.
  2. Click **Turn on sounds** in the top bar (it then says **Sounds on**). Browsers play no sound
     on a page until it has been clicked once, so without this new orders, cold waits and road-map
     alerts only pop up, silently. Do it again after the page is reloaded or the computer restarts.
  3. Allow the Console's pop-ups if it asks (Turn on pop-ups), and keep the Orders page open.
- **Inventory** (admins): pick any location (dark store, godown or B2B shop). Every location
  starts with the whole RATION catalogue at RATION's prices, and new catalogue products are added
  to every dark store and godown with no stock (shops add them with *Add all RATION products not
  here*). Change what each location offers, its prices (empty = RATION's price) and stock, with
  department and category filters, Category and Sub category columns, bulk changes, **Clear all**
  (type CLEAR; products open orders hold stay), and spreadsheets: **Sample CSV** shows the format,
  **Download (CSV)** gives the full inventory, **Upload CSV** applies it (rows found by product_id,
  or by name and unit; at a shop, a new name with mrp, your_price, category and sub_category
  becomes the shop's own item).
- Customers see every product in their location's inventory: those with no free stock (or not
  offered) show as **out of stock, in black and white**, after the rest. Removing a product from
  the inventory hides it.
- **Stock register** (admins only; support agents change stock through a ticket): record goods
  received (with supplier bill number and unit cost), returns, goods sent out, damage, transfers
  between locations and physical counts. Every change to stock,
  including sales when an order is delivered, is logged with who did it. Admins need no note and
  are not asked to confirm: they may go below what open orders hold (never below 0), and the page
  then says so, so the affected orders can be sorted out.
- **Influx IDs.** Every delivery of goods (goods received, also from a purchase order) and every
  opening-stock line gets an ID, `IN<store code><YYMM><number>` (e.g. `INRC0126110042`,
  counted per location and month). It shows on the line in the stock register, on the delivery's
  batch (Batches and expiry), on the purchase order's deliveries, and on each sale as "taken from
  IN…". No other line has one. Each delivery is its own batch, so stock goes out oldest delivery
  first (first to expire first when there is an expiry).
- **Kinds of stock line.** In: opening stock, goods received, customer return, **returned from failed
  delivery**, **missing from order** (the item never left the store), transfer in, **stock found**,
  count or adjustment up. Out: sale, sent out, damage / write-off, transfer out, **lost in
  delivery**, **stock lost**, count or adjustment down. Lines about an order name its number; stock
  lost and found name the ticket.
- **Registers** (Business Console > **Registers**, admins): **Inward**, **Outward** and **Net**, by
  location, item and dates, with **Download (CSV)**. Inward shows each delivery's Influx ID,
  supplier, bill or purchase order and unit cost; Outward each sale's order number and the
  deliveries it was taken from; both show the ticket and the people (raised, entered, approved by)
  for lines from a ticket. Net shows per item: opening + in − out = closing, next to the stock
  held; a red row is one the register does not explain (count it, then look at its lines).

## 8. B2B retailers

1. Business Console, **Stores**: add the shop with type **Retailer**, its address and delivery
   radius, minimum order, delivery fee, who delivers (the shop, or RATION riders who collect from
   the shop), contact phone and GSTIN, and how it takes **Orders**: *the shop checks every order*
   (stock not kept in RATION; customers see the shop's offered products without quantities and
   the shop confirms each order within 3 hours, else it is cancelled) or *accepted at once when in
   stock* (the shop keeps its stock up to date in RATION; customers see only what is in stock).
2. The company owner adds the shop's owner; the shop's owner then adds its staff on the shop's
   **Team** page. They log in to the Business Console and see only the Partner area for their
   shop. Stores > Staff lists them, and admins can take someone off a shop there.
3. Every shop starts with the **whole RATION catalogue at RATION's prices** (offered, no stock;
   shops that existed before get it too, without touching what they had listed). Keep a new shop
   **Closed** (Shop settings) until it has trimmed its listing. The shop's console (Partner area):
   - **Dashboard**: orders to confirm, photo orders, today's and 7-day sales, out-of-stock and
     low-stock counts, and a getting-started checklist.
   - **Orders**: new orders ring until acknowledged and must be confirmed within the time limit,
     or they are cancelled automatically. The shop can confirm, reduce or remove items, suggest
     substitutes, or reject. Prices cannot be changed.
   - **Listing and prices**: filter by department, search, and by status (offered, not offered,
     out of stock, own price, RATION price, own items); tick products (or *select all that match*)
     and **Offer**, **Stop offering**, **Remove from shop** (stock written off; not products open
     orders hold), set **Price** (% below MRP, % above or below RATION's price, or back to RATION's
     price; whole rupees, never above MRP) or **Set stock**. One by one: price, stock, offered.
     The same spreadsheet tools, Clear all and category columns as on Inventory (above).
     **Add a RATION product**, **Add all RATION products not here** (new catalogue products, or
     ones removed earlier), and
     **Add your own item** (not in the catalogue; live at once, sold only in that shop; admins can
     hide any).
   - **Categories**: the shop arranges the categories its own customers see: rename, hide or
     reorder RATION's departments, categories and sub categories, and add its own (three levels at
     most; own ones can be deleted once empty). Only that shop changes. Own items go on any of
     these, and can be moved later (Edit item).
   - **Stock register**: goods received (supplier bill, cost), sent out, damaged, returned and
     counted, with the history of every change; no reasons or confirmations needed.
   - **Team**: the owner adds and removes staff (admins also add owners). **Delivery partners**:
     a shop that delivers itself adds them; they install the RATION Delivery app, take only that
     shop's orders, and customers track them live. RATION's riders do not see those orders.
   - **Shop settings**: open or closed, minimum order, phone, GSTIN. How orders are taken and who
     delivers are changed by admins (here, or on Stores).
4. Customers review changes and accept or decline within 2 hours; online payment is due within 2
   hours of confirmation. Pay-on-delivery orders record cash or UPI at handover.
5. Settlement with the shop is manual until Razorpay Route is approved: pay the shop its order
   totals (less any agreed commission) from the delivered B2B orders.

## 9. Photo orders

Customers in any section can send a photo of a handwritten list. Business Console, **Ops → Photo
orders** (dark stores and godowns) or the shop's **Partner → Photo orders** (B2B): open the photo,
add the items from the listing, and send the bill. A shop may instead enter the total and upload a
photo of its own bill. The customer accepts or declines; unbilled photos expire after 12 hours.

## 10. Cash and UPI on delivery

Riders (and shops that deliver themselves) must record whether each pay-on-delivery order was paid
in cash or by UPI to RATION's QR. Business Console, **Ops → Cash and UPI**: pick the location and
day to see each rider's cash and UPI collected, record cash handed over, and see what is still due.
Check the UPI total against the bank statement.

## 11. Admins

Admins have every permission at every location. The **View as** menu at the top of the Business
Console lets an admin work exactly as another role does, across all locations:

- **Admin**: everything (the default).
- **Store staff (all locations)**: the store staff menu (dashboard, orders, photo orders, cash,
  Store support) for every dark store and godown.
- **Support agent**: the support desk; while in this view the admin is online and gets tickets
  automatically like any agent, by their settings on Support > Agents (listed there once they have
  worked as an agent). The button next to View as switches to **Appear offline**: the admin keeps
  working in the view (inbox, tickets) but shows as offline and is given no tickets; tickets they
  have not answered go back to the queue after 10 minutes. Leaving the view takes them offline.
- **B2B shop (owner)**: any B2B shop's console as its owner sees it, with everything its owner can
  do except adding its people (its owner adds staff), and the settings only RATION may change.
  Pick the shop in **Shop** next to View as, or press **Open shop** on Stores.

Two switches next to View as: **Receive tickets** (online for support in any view, so tickets
come automatically; in the support agent view it becomes Online / Appear offline) and **Receive deliveries** (automatic
assignment may give the admin deliveries while they are online in the RATION Delivery app).

Admins can also order in the customer website and app, and use the RATION Delivery app (claim and
deliver any location's orders). Everything is recorded under the
admin's own account, not as another person.

**Settings changes** (Admin > Settings changes, 0101): every change to a setting (payment options,
login codes, wallet credit, cold chain, busy rule, delivery, door and rider rules, rider pay,
catalogue, prices and staffing, sizes, stock levels, shelf guide, alerts, missing-item refunds,
customer ordering, app versions, AI features, freshness days, the Console's options, app download)
is logged by the database under the admin who made it: which setting, the values before and after,
and when. "Last changes" under each settings card shows its own; the page lists them all, by
setting and dates, with a CSV for the CA. "System" means no one logged in made it (an update to
the Console, a timed job).

### Item IDs and GSTIN

- **Item IDs**: every product has a readable ID: department + category number + serial
  (`GK02-0013` = Grocery & Kitchen, category 2, item 13); a shop's own items start with the shop
  code (`RTS1-0004`). The item pickers search by name or ID and list the location's whole stock.
- **B2B needs a GSTIN on both sides**: the buyer's (saved at checkout under Your business) and the
  shop's (Stores > Edit, or the shop's own Settings). Shops without one are not offered to buyers
  and take no orders; older orders are untouched.

A console extension built into a Console can add its own pages and tools; it describes them itself.

## 12. Shopping data and the unmet-demand report

Recorded from the customer app and website (no AI; nothing here decides anything):

- **`analytics_events`**: searches (the query the shopper settled on, how many products were found
  and how many in stock), product views (with the units available), cart additions and removals,
  carts opened and checkout errors; since 0080 also opening the app or site (`app_open`), pressing
  Place order (`checkout_started`), a failed payment (`checkout_error` with `PAYMENT_FAILED`) and the
  order placed (`order_placed`, with its order id; kept only for the caller's own order). Written
  only through `log_events`, read only by admins, kept 400 days (`purge_housekeeping`). The privacy
  policy says so.
- **`stock_outages`**: when each listed item was out of stock at each location (dark stores,
  godowns, and shops accepted at once when in stock), so low sales can be told apart from no stock.
- **Costs**: `inventory_costs` keeps each item's last goods-received cost per location (enter the
  unit cost when recording goods received); `order_item_costs` keeps the cost of every new order
  line when it was ordered, for margin per order. Both are admin-only.
- **Business Console > Reports > Unmet customer demand**: searches that found nothing (or nothing
  in stock), items viewed while out of stock and how long they were out, carts opened without an
  order within two hours, why checkouts failed, and waitlist requests, by period and location.
- **Business Console > Reports > Usage and returning customers** (0080, plain report, no AI): the
  funnel by visit (one app or browser session): opened > viewed or searched > added to cart > started
  checkout > ordered, with where visits stop, failed checkouts (failed payments), carts left, by
  channel (app, website, B2B) and by day; and returning customers by the week of their first order
  (how many ordered again 1 to 8 weeks later). Dates, location and channel filters. Counted by visit
  and account; no phones or addresses. Console 2's real-numbers filter applies (a visit follows the
  orders it placed).
- **App downloads from the website** (on the same page, 0095, 0101): taps on the download button on
  an Android phone, scans of the popup's QR code, and the total. The QR code points to
  rationmart.in/get-app, which counts the scan and passes the phone on to the download link (an
  iPhone, or any phone while App download is off, goes to the website instead).

## 13. Store accuracy: batches, expiry, recalls, racks, barcodes

- **Batches.** Every unit in stock belongs to a batch (`stock_batches`). When recording goods
  received (Stock register), enter the batch / lot number and expiry when the pack has one;
  otherwise the units join the item's "no batch" pool. Units leave stock first-to-expire first
  (no expiry last), and `batch_allocations` records which batch each stock line moved. A location's
  batches always add up to its stock.
- **Business Console > Batches and expiry**: what expires soon or has expired, blocked batches, all
  batches. **Trace / act** shows every order that received a batch (customer and phone, for a
  recall) and every line. **Block batch** takes its units out of sale (an outtake line naming the
  batch); **Unblock** puts them back; **Write off** records the units as damaged.
- **Racks**: set an item's rack (e.g. A3-2) on the Stock register. The order page shows racks and
  sorts items by rack while an order is being packed.
- **Barcodes**: add an EAN / UPC on Products; the Stock register search accepts a scan (a USB
  scanner types the code and Enter) or an item ID.
- **Can't find this item**: while packing, staff press **Can't find** on an order line. Stock does
  not change; the item goes to the top of **Stock checks**, which lists what to count first by a
  fixed score (can't-find reports, recent corrections, how fast it moves, days since the last count,
  stock about to expire). Count it, then mark the report checked.

## 14. Buying stock: suppliers, purchase orders, claims

Business Console > **Buying** (admins; RATION dark stores and godowns):

- **Suppliers**: contact, GSTIN, promised lead time, payment terms, minimum order value. **Items**
  lists what each supplies: their code, case size, minimum order, price per unit and whether it is
  the item's **preferred** supplier (one per item, used by suggestions).
- **Reorder suggestions**: a fixed formula, not AI. Average daily sales over the last 28 days,
  counted only on days the item was in stock, times lead time + cover
  days + safety buffer, minus what is available and already on order, rounded up to the case size
  and minimum order. With **cash available**, the items closest to running out are kept first and
  the rest marked over budget. Review, change quantities, then **Create draft purchase orders**
  (one per supplier). Nothing is ordered automatically.
- **Purchase orders**: draft -> sent (send it your usual way, then mark it sent) -> **Receive
  goods** (received, rejected, price, batch, expiry, supplier's bill no.). Received units go into
  the stock register with the order number and an Influx ID per item (shown under **Deliveries
  received** on the order); rejected units open a supplier claim; a price more than
  5 % away from the last one is flagged. A partly received order stays open until everything has
  arrived or it is closed.
- **Supplier claims**: rejected, damaged, expired, short or over-priced goods to recover: open ->
  claimed -> credited (amount and credit note no.) or written off.
- **Supplier scorecard**: on-time deliveries, average days late, fill rate, rejected units, open
  claims, credits, big price moves, and categories whose items all come from one supplier.

## 15. Substitutions and what RATION remembers

- **Product links** (Products > Product links, admins): the same item in another pack size, an
  equivalent from another brand, or an item that goes with it. Candidates come from fixed rules
  (same category, similar name or same brand); a person links them.
- **Customers choose what happens if an item runs out** (at checkout and in What RATION remembers):
  call me first, replace it with a similar item (up to a price limit, optionally same brand only),
  or remove it. Items can be marked "never replace". Every order keeps the choice made when it was
  placed.
- **Store staff** packing an order press **Out of stock?** on a line: linked pack sizes and
  equivalents in stock are listed, each saying whether the customer's choice allows it. Outside it
  (or with "call me"), staff call the customer and tick that they agreed. Prepaid orders are never
  charged more than the original line. The customer sees the replacement in their order timeline;
  `substitution_events` records it.
- **What RATION remembers** (app: Account; website: Account): the customer's choices, items never
  to replace, items to suggest together (saved when they say yes in the shopping assistant, each
  with Remove), and counts of their searches, views and cart changes, with **Clear my shopping
  history** and **Forget all my preferences**.

## 16. Reports and the control room

Fixed definitions (`metric_definitions`, shown under each report); every order counts.

- **Control room** (Reports > Control room): only what needs a person now, refreshed every 30 s:
  late 10-minute orders, B2B orders waiting for the shop, open orders with no rider online, items
  out of stock that customers looked at today (from midnight India time; until noon also a
  "yesterday" list under it, each labelled with its day, 0101), batches expiring within 2 days, items pickers could
  not find, overdue purchase orders, approvals waiting, support tickets past their first-response
  time, orders waiting for online payment.
- **Profit by location**: delivered orders, average order, item sales, cost of items sold, gross
  margin and margin %, how much of the sales had a known cost, fees, discounts, refunds and credits,
  stock written off; the items with the most and least margin.
- **Stock health**: share of listed items available now, longest out-of-stock items that sell at
  the location, waste by reason and the most-wasted items at cost.

## 17. Customer support

- Agents have the role **support** (given by the company owner). They see the
  Support area only: inbox, tickets, and logging a ticket for someone who phoned or messaged.
  Admins see everything and decide **Approvals**.
- **Customer support and store support.** Store staff report stock problems from **Store
  support** (goods received, wrong stock, damage, moving stock). Store staff never change stock:
  the agent the ticket is assigned to records the change from the ticket's **Stock** panel (also on
  customer tickets about an order), and it is kept in the stock history with the ticket number.
  Agents must write what happened; going below what open orders hold shows those orders first and
  needs a confirmation. Admins changing stock from a ticket need neither.
- **Stock left** (Stock panel > *Stock left (after a count)*): the agent enters what is on the
  shelf; an admin approves it in **Approvals**; the difference is recorded as **stock lost** or
  **stock found** with the ticket number, and the registers show who raised, entered and approved
  it. (The ticket's Stock panel no longer sets stock to a count directly.)
- **Tickets never change orders.** The old "order change" from a ticket is gone (earlier ones stay
  readable on the ticket and the order page). Instead, from a customer ticket about an order:
  - **Missing items** (delivered orders): the agent enters which items and how many were missing,
    and where the refund goes. Approved, the customer is refunded for them (the usual refund
    limits: never more than the order, never the same item twice) and they go back into the stock
    register as **missing from order** naming the order. The order itself does not change.
  - **Failed delivery** (orders picked up or out for delivery): the agent picks why (customer not
    responding, or a problem on the way) and what happened to the goods (came back, or lost).
    Approved, the order is cancelled and marked **Failed delivery** (it stays in every list),
    money paid in advance goes back (wallet at once, online payments through the refund queue),
    and the stock register follows the goods: back in stock (a **returned from failed delivery**
    line if they had left stock; otherwise the hold simply ends) or **lost in delivery**.
  - Admins decide these in **Approvals** (never the person who asked); an admin's own request is
    made at once. **Orders > Failed deliveries** reports them: counts, order value ("served, no
    income"), money given back, reasons, per location and per rider; the dashboard shows today's,
    and Profit by location has a "Served, no income" column.
- **Automatic assignment** (Support > **Agents**, admins): each agent works the customer queue,
  the store queue or both, with a limit of open tickets per queue and a preferred queue. Agents are
  online while their console is open; new tickets go to the online agent with the fewest open
  tickets; waiting tickets are handed out as agents come online or finish one; tickets an agent has
  not answered go back to the queue after 10 minutes away. Admins are not given tickets
  automatically.
- Customers raise tickets from the order ("Get help") in the app or website, with photos. Item
  problems are accepted up to 24 hours after delivery; agents can still log older ones.
- Each ticket shows the order, the customer's claim history, the checklist for the issue and the
  suggested remedy. Refunds go to the RATION wallet (instant), the original online payment, or a
  manual bank/UPI transfer with a reference. The same item, or more than the order total, can never
  be refunded twice.
- A second person (an admin, never the agent who asked) must approve: refunds above Rs 500,
  refunding a whole order, customers with 3 or more claims in 30 days, and anything outside policy.
- Change the rules without code, in the SQL editor:

  ```sql
  -- thresholds (amounts in paise)
  update public.support_settings set approval_above = 50000, repeat_claims = 3, repeat_claims_days = 30,
         complaint_window_hours = 24, first_response_minutes = 15;
  -- a checklist or remedy, e.g. late-delivery credit tiers
  update public.support_playbooks set remedy = '{"kind":"credit","tiers":[{"from":15,"amount":2000},{"from":30,"amount":4000},{"from":60,"amount":7500}],"two_day_missed_slot":5000}'
   where category = 'late_delivery';
  ```

## 18. AI features (recommend only)

Company rule (CLAUDE.md, README "AI rule"): **AI recommends and serves; people decide.**

- **The features** (Business Console > Admin > **AI features**, the register):
  - **Support reply drafts**: "Draft a reply (AI)" on a ticket. The agent uses, edits or rejects
    the draft and sends it themselves. A suggested remedy is only a hint; refunds and credits go
    through the ticket's normal steps and approvals.
  - **Shopping list to cart**: website `/list`, app home screen card. Typed lists are matched by
    fixed rules first (section 19); AI reads only the lines they could not match (marked AI), and
    photos. The customer picks an item per line and presses Add to cart.
  - **Supplier bill reader**: when receiving a purchase order, the bill photo is saved with the
    order; "Read it with AI" fills the form. The admin checks every line and records it.
  - **Ask your data**: Reports > **Ask your data (AI)**. Answers from the fixed reports only; every
    figure is checked against the reports, and figures not found are shown in red.
  - **Shopping assistant** (customer app, website and B2B ordering; every signed-in customer and B2B
    shop): three features, each with its own card.
    - **Voice ordering** (`voice_order`): a large microphone button (Home search bar and card,
      website header, `/assistant`) or typing. "add 1 tomato and 1 aloo" → the AI reads only the
      items and amounts ("half kg", "2 packets", "a dozen") → RATION's search matches them to real
      products, prices and stock at the location being shopped (`ai_store_candidates`, migration
      0053) → when several fit it asks, by voice and on screen, with the store's own options
      ("Which potato? 1. Potato, 1 kg, ₹30; 2. Baby Potato, 500 g, ₹45 …") → it shows what it
      understood with prices → the customer says yes or presses **Add to cart** (or **Edit** a
      line, or **Reject**). Items go in through the normal add-to-cart path at fresh prices;
      payment is the normal checkout. Afterwards it may offer one related item (the customer's own
      pairing, a product link of kind "goes with", or often bought together: fixed rules) and ask
      "Suggest onions every time you add tomatoes?"; a yes is saved by the customer
      (`customer_set_pairing`), shown and removable in What RATION remembers. The conversation
      lives on the device; the server is stateless. With no AI answering, fixed rules read simple
      orders (marked as not AI). In B2B the shop's own catalogue is used and its minimum order is shown.
    - **Photos**: a written list in any of the languages (list to cart's photo reading, then the
      same confirm steps; needs list to cart on) or a product or its pack (`photo_search`): the
      same or closest products at the store. Photos are not kept.
    - **AI search** (`smart_search`): "Ask RATION AI" in search turns "breakfast things under
      100" or "something for dal tadka" into searches and filters of the store; results are real
      products, labelled AI; the normal search is unchanged and is all there is when it is off.
    - **Languages**: English, Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali,
      Gujarati, Punjabi, Odia and Urdu, mixed speech and Latin-letter spellings included. The
      customer picks the language (default: the phone's or browser's). Speech recognition and the
      voice use that language; where the device has no voice for it, answers are shown only (it
      says so once). The AI returns an English catalogue word plus the word as said, so search
      (with the Telugu and Hindi words of section 19) finds it. The assistant's sentences around
      the products are fixed templates per language (`packages/api/src/assistantLanguages.ts`,
      English fallback); product names, sizes and prices always come from the database.
    - **Speech** becomes text on the device (Android/iOS speech recognition through
      expo-speech-recognition, on the phone itself where it has the language; the browser's speech
      service on the website, typing where the browser cannot listen). The first use of the
      microphone shows a one-line note saying so. **"Hey RATION"** is off by default; a customer
      switches it on (app: Account > Shopping assistant; website: Account > Shopping assistant).
      It listens only while the app or page is open and visible, stops when it goes to the
      background, and nothing is sent until the phrase is heard.
    - **Allowances**: voice ordering 120 uses a person a day, AI search 60, product photos 30
      (editable on the card), and at most 12 requests a minute per person and feature for every
      feature (`AI_TOO_FAST`).
    - **Local model and Indian languages**: the models that fit the server PC (Gemma 3 4B, Qwen
      3.5 4B) are much weaker at Indian languages than Gemini or Claude. For non-English requests
      the assistant skips the local model when a stronger provider is on the route and set up,
      and uses it only when it is the only one (test systems). In production route these three
      features to Gemini or Claude (a paid key: free tiers may use what is sent to improve their
      products). Check with `FEATURE=voice_order` / `FEATURE=smart_search` in the eval below.
- **Providers and routes.** Each feature tries providers in the order on its card, then people do
  it by hand:

  | Provider | Cost | Reads photos | Notes |
  |---|---|---|---|
  | RATION's computer (local model, Ollama) | free | no (unless `OLLAMA_IMAGES=on`) | nothing leaves the computer; small model, weak at Telugu writing and handwriting |
  | Google Gemini | free tier, paid later | yes | free tier: Google may use what is sent, so testers only |
  | Anthropic Claude | paid | yes | for later |

  Routes today (the current AI plan, 0097, 25 Nov 2026): **every feature on RATION's computer only** (point 59:
  local model only; a paid Gemini or Claude key is an optional backup added to a card by hand later). Text features
  use `qwen3.5:4b` (the model the fine-tuning trains; `ration-assistant` replaces it when ready, point 98); the photo
  features keep `gemma3:4b`, which can read pictures, and stay Off until photo reading on the local model is switched
  on (`OLLAMA_IMAGES`). Handwritten lists still reach the store as photo orders without AI.
  A provider that is not set up, not running or gives a misshapen answer is skipped. The register
  shows, per suggestion, which provider answered and which were tried first; per feature, how
  often each provider's suggestions are used. Models are set per feature (local: an Ollama model
  name, `qwen3.5:4b` for text and `gemma3:4b` for photos since 0097; Gemini: `gemini-flash-latest`, which follows Google's current Flash
  model). The card lists the models the server actually has. On the server PC (RTX 3060, 6 GB of
  graphics memory) a 4B model is the largest that fits the card and stays fast: `qwen3.5:4b`
  (`ollama pull qwen3.5:4b`) is the stronger choice, with `gemma3:4b` kept as the fallback; compare
  them on real cases before switching. A 9B model spills out of the card and gets several times
  slower. Models that can "think" first are asked to answer straight away.
- **Every feature starts Off.** Modes: Off, **Admins only (testing)**, On. Each has an owner, a
  monthly budget in US$ (free providers cost 0), a success measure, what people do when it is off,
  and a last-reviewed date. Each person may use a feature 30 times a day (agents and admins 200)
  unless its card sets another number, and never more than 12 times a minute.
- **What is kept.**
  - Every suggestion is recorded in `ai_recommendations` with the provider, model, tokens, cost,
    time and the person's decision (accepted, edited, rejected).
  - Readings that were not accepted (rejected, failed or never decided) keep their text for 30
    days to check how well the AI reads, then the text is deleted by the nightly housekeeping
    (the row stays, marked "text deleted").
  - **Supplier bill photos** are always kept with the purchase order (bucket `supplier-bills`,
    admins only) and linked to the goods-received entry they came with.
  - **Customers' list photos are not kept.** If the AI cannot read one, or the customer is not
    happy with the reading, they can "Send the photo to the store instead": it becomes a photo
    order (section 9), and only then is the photo stored.
- **The AI has no write access.** The `ai-assist` function holds no service key. It calls the
  database with the asking person's token and the header `x-ration-service: ai`; the pre-request
  hook (`public.ration_pre_request`, migration 0040) switches the request to the database role
  `ai_service`, which can run only its read functions and `ai_record_recommendation`. If the hook
  is missing, every AI call fails with "database role" (`AI_ROLE_MISSING`). On a hosted project,
  run once in the SQL editor:

  ```sql
  alter role authenticator set pgrst.db_pre_request = 'public.ration_pre_request';
  notify pgrst, 'reload config';
  ```
- **Personal details** (phone numbers, e-mail addresses, PIN codes) are removed from text before it
  reaches any model; customer names and addresses are never sent. RATION's own order, ticket, purchase
  order and Influx numbers are kept (also when said with spaces: "rt 26 4829 1010 0045" reaches the model as
  RT26482910100045), and riders' names in a report go to the model as "Rider A", "Rider B" (the names come
  back only on screen).
- **Setting up the local model on the server PC** (RTX 3060 6 GB, 16 GB RAM; 32 GB recommended
  before real customers):
  1. Install Ollama for Windows from ollama.com (or `winget install Ollama.Ollama`).
  2. So the systems' containers can reach it: Windows Settings > System >
     About > Advanced system settings > Environment Variables > New user variable `OLLAMA_HOST` =
     `0.0.0.0:11434`. Quit Ollama from the tray and start it again. If Windows Firewall asks, allow
     it on **Private** networks only, never Public.
  3. In a terminal: `ollama pull gemma3:4b` (about 3.3 GB), then `ollama run gemma3:4b "Say OK"`.
  4. In the settings file of the system that runs (production: `infra\production\production.env`):
     `LOCAL_AI=on`. Then stop and start it with its runner (production: `npm run prod -- stop` and
     `start`).
  5. Business Console > AI features: "Providers on the server" shows the local model as running.
  Keep the PC for server work only (no browsing or development on it) while it runs the stack and
  the model.
- **Gemini key**: create one at aistudio.google.com (your Google account), put it in the running
  system's settings file (production: `infra\production\production.env`) as
  `GEMINI_API_KEY=...`, with `GEMINI_PRICES=free` (free tier) or `GEMINI_PRICES=<in>,<out>` (US$ per
  million tokens), then stop and start that system. Without `GEMINI_PRICES` the key is not used (since
  5 Dec 2026), so the AI budget can always stop a paid key; the AI features page says so. Never paste
  a key in a chat.
- **Checking the models** before switching a feature on (free on the local model; a few cents on
  paid keys): `cd supabase/functions && OLLAMA_URL=http://localhost:11434 GEMINI_API_KEY=... deno run
  --allow-env --allow-net --allow-read ai-assist/eval.ts`. It runs the same cases on every provider
  set up and prints a table of passes per provider. Add a case to `ai-assist/evals/cases.json`
  whenever a real suggestion was wrong.
- **Fine-tuning the local model for every text feature** (optional, free; guide:
  `ai/finetune/README.md`): one Google Colab notebook (`ai/finetune/ration_assistant_finetune.ipynb`,
  free T4 GPU, RATION's made-up examples inside it, no personal data) measures plain `qwen3.5:4b` on each
  text feature with the `eval.ts` rules: the shopping assistant's 35 intents (Voice ordering), AI search,
  typed shopping lists, support reply drafts, both steps of Ask your data (with its seven reports from the
  admin assistant's figures), and the admin assistant (section 22): its reading of a request (9 intents,
  36 topics and the details), its summaries of RATION's figures, the themes of tickets and rating notes,
  and its drafts (product texts, offers, announcements, supplier messages, in English). 895 test
  cases: every eval.ts case the local model gets (119 of them admin), plus new English, Hindi-English,
  Telugu-English, Hindi and Telugu ones. It stops if every feature scores 95% or more; otherwise it
  fine-tunes (LoRA) on all features together (the mix is a setting), measures again, and only if no feature
  got worse and the average got better makes `ration-assistant-q4_k_m.gguf`. About 4.5 hours; after a
  disconnect, or when the day's free GPU time runs out, Run all carries on from Google Drive. Photo features
  (bill reader, product and list photos, the admin assistant's delivery slips and price lists) are not
  trained. On the server PC, `node scripts\ai\install-tuned-model.mjs <file.gguf> --name ration-assistant`
  creates the Ollama model with qwen3.5:4b's prompt format and settings and tests it once per text
  feature like the server does (ten requests); then set **Local model** to `ration-assistant` on the eight
  cards Voice ordering, AI search, Shopping list to cart, Support reply drafts, Ask your data, Admin
  assistant, Assistant: purchase orders to place and Assistant: price cuts and price changes (test system
  first). It is still only a suggestion a person confirms. Remember the rules above: non-English voice
  orders and searches, Telugu or Hindi script tickets, and the admin assistant's Telugu and Hindi drafts
  skip the local model while Gemini or Claude is on the card's route. Going back: set the card's local
  model to `qwen3.5:4b`. When `prompts.ts` (or how a feature frames its request, `admin.ts` included)
  changes, remake the data and notebook (`node ai/finetune/make_data.mjs`, then
  `python3 ai/finetune/build_notebook.py`) before fine-tuning again: a model trained on an old prompt
  should be measured again.
- **Turning a feature on**: set an owner and budget, check the route, switch it to **Admins only**,
  try it, then **On**. Switch it Off any time; people carry on by hand.
- **The shopping assistant needs new app builds**: expo-speech-recognition and expo-speech are
  native code. Build new Android and iOS apps (EAS) before switching voice ordering on for app
  customers; older builds hide the microphone and offer typing (and updates sent over the air to
  them do the same). The website needs only the new deploy.
- **Before real customers**: features that see customer data (support tickets, customers' shopping
  lists) must use the local model or a paid key, not the free Gemini tier. Move them on their cards
  (remove Gemini from the route, or set a paid key and `GEMINI_PRICES`).

## 19. Customer features: Telugu and Hindi, basket, monthly plan, freshness promise

All fixed rules the team controls (not AI): each suggestion shows its reason, and the customer
decides. Admin > **Words, plan and freshness** holds the rules; changes apply straight away.

- **Telugu and Hindi.** *Customer words* map what people type or write to catalogue words
  ("kandi pappu", "కందిపప్పు" and "तूर दाल" mean toor dal), so search and pasted shopping lists
  understand them. A word ticked *Show as name* appears under every item with that word in its
  name for customers who chose Telugu or Hindi item names (website: Account > Item names; app:
  Account > Item names). An item's own Telugu or Hindi name (Products > Edit, under the form) wins.
- **Shopping list to cart** (`/list` on the website, home screen card in the app) works without
  AI: each typed line is matched by search, with the quantity read from the line ("Atta 5kg"
  puts the 5 kg pack first). With the AI feature on (section 18) the AI reads only the lines the
  fixed rules could not match, photos too, and its suggestions are labelled AI.
  - **Misspellings** (0104): a word of 4 letters or more that RATION does not know is changed to the
    one closest word it knows: one letter wrong, missing, extra or two swapped for words of 4-6
    letters, up to two for longer words ("Gralic" garlic, "mlik" milk, "Snflower" sunflower). The
    words it knows are the customer words first, then the store's product and shelf names. Brand
    names are never corrected and nothing is corrected into a brand. When two words are as close
    ("waer": water or wafer) the customer words decide (here "paani" makes water one); if they do
    not, the word stays as written. With other words on the line, only a word that goes with them
    in a product name ("Bron bread" is Brown Bread). The line says "Showing results for Garlic";
    the customer still picks the item. To teach it a word, add a customer word.
  - **Customer words in Latin letters** are searched as the catalogue word they mean ("haldi" as
    turmeric, so Haldiram's does not come first), unless the store's own product names use that
    word ("Kesar Mango", "Masala Chai"). If that finds nothing, the line as written is searched.
  - Pack words without a number ("2 pkt", "1 kilo") are not searched for; the amount is read as before.
- **Complete your basket** (cart): the customer's usual items that are due (bought in 2 or more
  orders in 120 days, and it has been about their usual gap since the last time) and items often
  bought with what is in the cart (at least 3 orders in 90 days).
  Customers can turn suggestions from their own orders off (What RATION remembers).
- **Monthly ration plan** (Account > Monthly ration plan): from a budget and the number of people,
  the *staples* (rice, atta, dal, oil, sugar, salt, tea, detergent, with an amount per person per
  month) are filled in order, each with the brand the customer usually buys or the best value per
  kg or litre in stock, then the customer's other monthly items while money is left. The customer
  edits and saves it, and adds it all to the cart in one go.
- **Freshness promise** (10-minute and 2-day): categories with a number of days (milk 1, curd 2,
  bread 2, paneer 3, eggs 7, cheese and butter 15 to start) promise at least that many days before
  expiry at delivery. The product page shows it and the earliest expiry on offer. Picking for
  orders skips batches that would break it; if nothing else is left the order still goes and
  **Control room** shows "Sent with less freshness than promised". Customers claim through Get help
  > *Close to its expiry date or not fresh* (photo, full refund of the item, playbook
  "freshness"). Pause it all in **Settings > Freshness promise**.

## 20. Once ordered is ordered (no customer cancellations)

Owner decision (migration 0054): a customer cannot cancel an order once it is placed, in the app,
on the website, by B2B buyers, or through the shopping assistant.

- The order pages show "Placed orders cannot be cancelled" and **Get help with this order**
  instead of a Cancel button. Asking the assistant to cancel gets a polite no, in the customer's
  language, with the order to track and Help to report a problem.
- The only thing a customer's app still closes is an order whose **online payment never
  completed** at checkout (the payment sheet was cancelled or failed): nothing was paid, and the
  stock is released at once. The database refuses everything else (`ORDER_CANNOT_BE_CANCELLED`).
- Support no longer cancels an order from a ticket. If a delivery failed, use **Failed delivery**
  on the ticket; an admin approves it (section 17). Missing, damaged, wrong or late items go through
  the ticket and its refund rules as before.
- Still cancelled, unchanged: unpaid online orders when their payment time runs out, B2B orders a
  shop does not confirm in time, changes a customer does not accept in time (fixed rules); a B2B
  shop declining an order it has not confirmed; a customer declining a shop's changes or a photo
  bill (they never agreed to that version); and the admin and store tools (**Orders > Cancel**).
- A B2B photo request that the shop has not billed yet can still be **withdrawn**: it is not an
  order yet.

## 21. Shopping assistant: everything a customer can ask

The assistant (feature `voice_order`, Off by default in **AI features**) now works out what the
customer wants before doing anything. The AI only picks one intent and pulls out the words
(items, an order number, a dish, a budget, a coupon code...); every answer comes from RATION: the
customer's own orders, wallet, help requests, addresses and cart are read by the app with the
customer's login and never go to the AI; product names, prices and stock come from the location's
catalogue; the sentences around them are fixed per language (12 languages, English for anything
missing). Anything that changes something is shown first, labelled AI, with Accept / Edit / Reject,
and is done through the same button the customer would use.

| What the customer asks | What happens |
|---|---|
| Add items, a dish's ingredients | The items with the store's products and prices; asks which when several fit; adds on yes |
| Change the cart (a quantity, take something out) | Shows the change; the cart's own +/− and remove do it on Accept |
| Order again: last order, an order number, the monthly list; a basket for a budget | The items at today's prices and stock; out-of-stock ones are said; adds on yes |
| Something instead of an out-of-stock item | In-stock options, best price per kg first; "Tell me when it is back" |
| Price, in stock, cheaper option, brands and sizes, vegetarian, freshness | Answered from the products (freshness promise from Settings) |
| Where is my order, past orders | Status and expected time from the order; links to it |
| Cancel | A polite no (section 20), with track and Help |
| Rate an order | 1 to 5 stars on a delivered order (14 days); also on the order page |
| Missing / damaged / wrong / late | A help request drafted with the order and its items; the customer ticks items, edits the message and presses Send; refunds follow the usual rules and approvals |
| Wallet, refunds, offers, apply a coupon | From the wallet, the customer's help requests and the active coupons; a coupon is applied on Accept |
| Deliver to a saved address; fee and minimum order; store hours; do you deliver here | From the saved addresses and the location's settings |
| What to do when an item runs out; tell me when it is back; suggest X with Y | Saved on Accept, shown and removable in **What RATION remembers** |
| How to pay, cash on delivery, returns, delivery time, contact | Fixed help texts (they say placed orders cannot be cancelled) |
| Change the language; open checkout with a payment method | On Accept; the customer checks the order and pays themselves |
| B2B: reorder for the shop, the shop's minimum, its catalogue | The same, for the supplier shop being ordered from |

"Tell me when it is back": saved only when the customer accepts. When the item's free stock comes
back at that location, the customer gets one push (through `notify-order`, once notifications are
set up) and the assistant shows it under **Back in stock**. "Forget all my preferences" deletes
these alerts too.

Quality: run the eval (`FEATURE=assistant`, see `supabase/functions/ai-assist/eval.ts`) on each
model before switching the feature on; it prints how often each intent was read right. The
sentences in Hindi, Telugu and the other languages should be checked by a native speaker before a
language is promoted.

## 22. Admin assistant in the Business Console (AI recommends; a person decides)

**Assistant (AI)** in the Console menu (also in the Test Console) takes a typed or spoken request in
English (Hindi or Telugu mixed in is understood; answers are in English). The AI only works out what
was asked: one intent, a topic and the details (location, dates, item, order or ticket number…), the
schema `ADMIN_SCHEMA` in `supabase/functions/ai-assist/prompts.ts`. RATION then answers from its own
read functions (migration 0055, run as the AI database role with the asking person's login). The AI
may phrase a short summary of figures RATION already worked out; every number in it must be one of
them, or RATION's own sentences are shown instead ("RATION's own figures" under the answer).

| Ask for | What comes back |
|---|---|
| Open a page ("show today's failed deliveries at RC01") | An **Open** button to the page with the location and dates set |
| Figures: sales, orders, margin, stock, low stock, expiring batches, unmet demand, failed deliveries, register mismatches, riders, tickets | A figures table and the detail tables, with a link to the report |
| Explain: why an item's net register does not match at a location, why the margin fell, what changed versus last week | The first stock line that does not follow; the two periods side by side and the items whose margin fell; every measure now and before |
| Summaries: daily brief, ticket themes, suppliers, stock lost per store, customer ratings | Figures, plus themes the AI groups and RATION counts (from the latest 40 texts, phone numbers and e-mails removed) |
| Drafts: support reply, product description, offer or announcement text, supplier message (in English: English only until the language upgrade; names in other languages are not drafted) | Texts to edit; **Copy and use**; for a product, **Save** through the product's own edit. A draft with a number you did not give is flagged |
| Suggestions (below) | Labelled AI with the lines to edit, **Accept** and **Reject** |
| A photo: supplier bill, delivery slip, supplier price list | The lines read, matched to the purchase order or the supplier's items, to check and accept |

Suggestions are stored in the AI register's records (what, why, which service and version, status,
who decided and when, and what Accept did). **Accept runs the console's own action as you** and is
logged under you, never the AI:

| Suggestion | Feature (own switch and budget) | Accept does |
|---|---|---|
| Purchase orders to place (reorder formula: sales on days in stock, stock and orders on the way, lead time, buffer, case size, budget) | `admin_reorder` | Buying's "create purchase order" (a draft, created by you); you send it as usual |
| Price cuts for batches near expiry; price changes (margin under 8 % raised to about 12 %, items with no sales in 28 days and over 20 in stock lowered 5 %, or the change you asked for) | `admin_pricing` | Inventory's bulk price action (percent off MRP) at that location |
| Which tickets first | `admin_assistant` | The desk's priority change (in the ticket's log under you) |
| Duplicate products to merge (same barcode, or same name and pack size) | `admin_assistant` | Hides the duplicates from sale (the Products page's own save); their history stays; move stock by transfer |
| A rider for an order (fewest orders on hand, then nearest) | `admin_assistant` | The order's "assign rider" (an order event under you). The auto-assign rule in Settings is not changed |
| Staffing for busy hours (about 12 orders an hour per packer, 4 per rider, sized for the busiest day) | `admin_assistant` | Records your decision only: RATION keeps no rota |
| Goods received from a delivery slip or a supplier bill | `admin_documents` (slips), `bill_reader` (bills) | The purchase order's "receive" (received by you) |
| New costs from a supplier's price list | `admin_documents` | Buying > Suppliers' item save |

Who may ask what: admins everything; store staff (with the feature **On**) only their own locations'
orders, sales and riders, a rider for their orders, and their pages; support agents tickets (counts,
themes, which first, reply drafts) and the inbox. Each read function checks this again in the
database, and the AI role can still write nothing but its own records (CI: `supabase/tests/admin-assistant.sql`).

Privacy: no customer names, phone numbers or addresses are read for a prompt; riders' names are shown
on screen only (Ask your data sends them as "Rider A", "Rider B"); supplier contacts, GSTIN and addresses are never read. Speaking uses the browser's
speech service (Chrome and Edge send the audio to Google or Microsoft); typing works everywhere.

Switching on: AI features > **Admin assistant** (and the three suggestion features): owner, monthly
budget, route (the local model is fine for English requests; photos need Gemini or Claude), then
**Admins only**; try it; **On** also opens it to store staff and support within their role. Check the
models first: `FEATURE=admin` with `ai-assist/eval.ts` (section 18) prints how often each intent and
topic was read right, in English and in Hindi-English and Telugu-English.

## 23. Support AI for agents (triage, summaries, translation, situation replies)

Console 1's ticket page offers four AI helpers for agents. All start **Off**; admins try them with
**Admins only** (AI features page), then **On** opens them to support agents. Every one is labelled **AI**
and nothing happens until the agent acts (company rule, CLAUDE.md):

| Helper | Feature (own switch, budget, route) | What the agent does |
|---|---|---|
| **Triage** (card "Triage" on a ticket): category, urgency and queue for a new ticket, with a reason | `support_triage` | **Accept** sets the category and priority through the ticket's own controls (`support_update_ticket`, in the audit trail under the agent); they can change both first (recorded as edited), or **Reject**. Tickets never move between the customer and store queues: a suggestion of the other queue is only shown |
| **Thread summary** ("Summarise this thread (AI)" above the conversation) | `support_summary` | Reads it, marks it **Helpful** or **Not helpful**. Any number in it must be in the conversation, or the next provider is asked; otherwise a warning shows |
| **Translation** ("Translate to English (AI)" under a customer's message). Replies are written in English and are not translated for the customer until the language upgrade (the server refuses it: `ENGLISH_ONLY`) | `support_translate` | Reads the English beside the message; can correct it or mark it wrong |
| **Reply for a situation** (missing item, late, damaged, refund status, payment, B2B shop issue) | `support_reply_draft` | With reply drafts on: an AI draft for that situation, in English whatever language the customer writes in, used like the other drafts. With them off, or when no AI answers: RATION's fixed template (English, Hindi or Telugu in Latin letters), marked as a template, not AI |

Privacy: the AI reads tickets only through the AI role's functions (migration 0057), which take phone
numbers, e-mail addresses and PIN codes out and replace the customer's and agents' names with "Customer",
"Agent A"... Everything the AI writes for agents and customers (reply drafts, summaries, translations) is
English (English only until the language upgrade, 25 Nov 2026); it still reads messages in any language.
Addresses a customer
types into a message are not detected: agents should not paste addresses into replies.

Routes: the local model handles English and Hindi or Telugu in Latin letters; tickets in Telugu or Hindi
script, and translations from any Indian script, skip it (Gemini or Claude; use a paid key or
Claude for real customers' tickets). With no AI, triage falls back to fixed rules (priority from lateness,
repeat contact and payment problems), and the agent can always do everything by hand.

Check the models before switching on: in `supabase/functions`,
`FEATURE=support_triage` (or `support_summary`, `support_translate`, `support_situation`) with
`deno run --allow-env --allow-net --allow-read ai-assist/eval.ts` (section 18): English, Hindi-English and
Telugu-English cases, Telugu and Hindi script ones on Gemini only.

## 24. Improving the AI from real usage (monthly)

Real decisions (accepted, edited, rejected suggestions) can become training data for the local model,
only where the owner switches it on per feature (DPDP: off everywhere until the privacy notice says that
support conversations and customers' requests may be used, redacted, to improve RATION's own AI).

1. **Switch on** (owner, on the server; as the database owner, no Console can do it):
   `npm run prod -- ai-export keep` lists the features; `npm run prod -- ai-export keep support_triage on`.
   From then on production keeps, with each suggestion of that feature, the request as the model saw it
   (redacted, names as labels) and the person's final version. Today the support helpers and the reply
   drafts keep it. Kept text is deleted automatically: of suggestions not used after 30 days, of used ones
   after 180 days (the daily housekeeping).
2. **Export, once a month** (rejected texts are gone after 30 days): `npm run prod -- ai-export`
   (a test system: `node test-system/run.mjs ai-export`). It writes the suggestions decided since the last
   export to `infra/production/ai-export/<date-time>/<feature>.jsonl` (never committed), redacted again
   and with names as labels by the database (`ai_training_candidates`, owner only, never the AI role), and
   prints accepted, edited and rejected per feature. `--since 2026-10-01`, `--feature support_triage` and
   `--all` change what is exported.
3. **Review**: a person reads each line and sets `"reviewed": true`; Hindi, Telugu and other Indian
   languages also need `"native_checked": true` from a native speaker. Accepted lines train on the model's
   answer, edited ones on the person's version; rejected ones are hard cases, never training answers
   (good ones become `evals/cases.json` cases).
4. **Merge and train**: `node ai/finetune/make_data.mjs --real infra/production/ai-export`, then
   `python3 ai/finetune/build_notebook.py --real`, and run `ration_assistant_finetune_real.ipynb` in Colab
   as `ai/finetune/README.md` says. Real examples stay in `ai/finetune/real/` and that notebook (both
   git-ignored: never commit or share them), apart from the made-up data, and never in the test cases, so
   the scores stay comparable. Install the result only if the notebook says it is better.

## 25. Packer and rider assistants (the AI reads a command; the person confirms)

Two AI features, both **Off** until switched on in AI features: **Packer assistant** (`packer_assistant`)
and **Rider assistant** (`rider_assistant`), migration 0058, code in `supabase/functions/ai-assist/ops.ts`.
The AI only reads a short spoken or typed command (`PACKER_SCHEMA`, `RIDER_SCHEMA` in `prompts.ts`); fixed
rules (`ops_rules.ts`, the same file as `packages/api/src/opsRules.ts`) read the common phrases first in
English, Hindi-English, Telugu-English and the 12 app languages' own scripts, so most commands use no AI at all.
Nothing changes until the person confirms on a card; then the normal function runs as them.

**Packer assistant** (Console > **Packing**, or an order's page while it is placed, accepted or packing; store
staff see only their own locations):

| What | Where it comes from | What a confirmation runs |
|---|---|---|
| Picking list read aloud: item, rack, quantity, the batch to take first | `packer_pick_list` (database; the same batch order the stock register uses: first to expire first, batches that would break the freshness promise last) | — |
| "next", "previous", "repeat" | rules or AI | nothing changes |
| "done" | rules or AI | ticks the item on this computer (RATION keeps no per-item pick record) |
| "order ready", "start packing" | rules or AI | Mark Packing / Ready (`staff_advance_order`) |
| "can't find" | rules or AI | `report_pick_failure` (goes to Stock checks; stock does not change) |
| "out of stock" | rules or AI | **Substitutes** (labelled AI, Accept / Reject): the customer's choice first, as before; then similar items in stock (same category, a name word in common), which need "The customer agreed on the phone". Accept runs `staff_substitute_item` |
| "only 2 here" (a count) | rules or AI | **Stock check** (labelled AI, Accept / Edit / Reject): when the count differs from what RATION expects on the shelf (stock less units packed for other orders), Accept sends a store ticket "Stock shown is wrong" (`create_store_ticket`); the stock left then goes the 0052 way (agent records it, an admin approves) |

**Rider assistant** (delivery app, an order's screen; needs the new app build with the microphone):

| Command | Card, then |
|---|---|
| "picked up" (at the store, order ready) | `rider_advance_order` → picked up |
| "on my way"; "reached" after pickup | `rider_advance_order` → out for delivery |
| "reached" at the door | nothing changes; the amount to collect is read out |
| "mark delivered, cash" / "UPI" | `rider_complete_delivery` with cash or UPI (asked when not said) |
| "customer not answering" | the call and message script in the customer's language (fixed sentences for all 12 languages; the language is guessed from the delivery city and can be changed), Call / Message / WhatsApp buttons, then **Ask support (failed delivery)**: `rider_ask_failed_delivery` opens one urgent ticket on the order (category "The delivery partner could not reach me", the rider's note for agents only); support calls the customer and files **Failed delivery** if needed, an admin approves it (section 17). The order does not change from the app |
| "next stop", "cash today" | read aloud from `rider_next_stop` and `rider_cash_today` (no AI) |
| "call the customer", "directions" | the phone's dialer or maps |

The Deliveries tab also shows the next stop and today's cash (collected by cash and UPI, still to collect,
handed over, in hand; India's day) for every rider, with or without the AI feature.

Privacy: only the words said reach a model (phone numbers removed, at most 300 characters); never an
address, a name, a phone number or the order's contents. The next-stop summary (area = the address's
second line or the city, items, payment, cash, the customer's note) and the call script are fixed
sentences in the app, read by the phone's own voice. Every AI reading and every suggestion is recorded
(AI features > the feature's records), with the person's decision and what it did.

Switching on: AI features > **Packer assistant** / **Rider assistant**: owner, budget (US$5 a month each to
start; the rules answer most commands for free), route (the local model is fine for English; Indian
languages skip it when Gemini or Claude is on the route), **Admins only** to try the packer side (riders are
not admins, so the rider side needs **On**). Check the models first: `FEATURE=packer` or `FEATURE=rider` with
`ai-assist/eval.ts` (section 18) prints how often each command was read right. The rider app's microphone and
voice need a new build (`expo-speech`, `expo-speech-recognition`, microphone permission); older builds show
the buttons and the typed command only.

## 26. Forecasts, delivery-time estimates, alerts and price sensitivity (AI serves; a person decides)

Migration 0059. Forecasting and analytics models count as AI under the company rule (CLAUDE.md), so
each is its own feature on **AI features**, all **Off** until you switch them on. They run inside
RATION's database: no outside AI provider and no cost, so the route and model fields are hidden on
their cards. Nothing they work out changes stock, orders, prices or accounts.

| Feature | What it serves | Where | When it is off |
|---|---|---|---|
| Demand forecast | Units a day for the next 14 days per item and RATION location, with its accuracy | Reports > **Forecast (AI)**; Reorder suggestions; the assistant's purchase orders and "forecast" questions | Reorder suggestions use the 28-day average |
| Delivery-time estimate | Expected minutes from order to delivery per dark store and hour | Control room card (admins); customers' order page when **On** | Customers see the promised time only |
| Unusual-pattern alerts | Claims per customer, stock lost per location, failed deliveries per rider and area, sudden demand | Reports > **Alerts (AI)** (admins only) | No alerts |
| Price sensitivity | How units a day changed after past price changes | Beside the assistant's price-change suggestions | Not shown |

**How the forecast works ("ses_dow_v1").** From units ordered per day (India time; orders waiting
for payment, cancelled or refunded do not count; a failed delivery still does). Each weekday gets an
index (its average against the overall average, eased towards 1 while a weekday has fewer than 3 days
of data); the deseasonalised level is smoothed exponentially (alpha 0.3) over the last 56 days; the
forecast is level x weekday index. Stock-outs: a day out of stock for half of it or more is left out
(it is not read as no demand); a day partly out counts its units scaled to the hours in stock, or its
units plus the people who looked at the item while it was out, whichever is more. **Accuracy**: the
same method fitted on the 56 days before the last 14 forecasts those 14 days; the page shows the
weighted error (WAPE), MAPE on days with sales and the bias (+ forecast too much, - too little) beside
each item. Past days keep the forecast made for them the night before, so the chart shows forecast
against what was ordered.

**Reorder suggestions with the forecast.** When Demand forecast is not Off, an item with a forecast is
sized from it: the units forecast over the supplier's lead time plus the cover days, plus safety stock
(the larger of the safety days at the forecast rate and 1.65 x the forecast's error x the square root
of the lead time), less stock held and on order, rounded to case size and minimum order. Those lines
are marked **AI** on Buying > Reorder suggestions and say so in "Why"; items without a forecast keep the
28-day formula. They stay suggestions: a person ticks lines and creates draft purchase orders, and the
assistant's purchase orders (Assistant: purchase orders to place) are stored recommendations accepted
through the human path, as before.

**Delivery-time estimates.** Median and 80th percentile of minutes from order to delivery for 10-minute
orders in the last 28 days, per dark store and hour the order was placed, blended with the store's own
while an hour has fewer than 8 deliveries (the promise while a store has fewer than 5). Accuracy: the
estimates of the 28 days before the last 7 against each delivery of the last 7 days (average minutes
off, share within 5 minutes), shown in the control room card.

**Alerts** (information only; nothing is blocked, refunded or changed). Thresholds are fixed rules you
set at the bottom of Reports > Alerts (defaults): claims per customer over 90 days, at least 3 and at
least 3 x the usual rate and 20 % of their delivered orders; stock lost in the last 7 days at least
Rs 500 and 2 x the location's usual week (previous 56 days); failed deliveries per rider and per area
(location and PIN code) at least 3 and 2 x the expected (their own or the overall rate, whichever is
higher); an item's units yesterday at least 5 above and 2.5 x its forecast for that day (or its 28-day
average). **Mark as seen** keeps who looked and a note for 7 days. Customers' names and phone numbers
appear only on this admins' page, as elsewhere in the Console, and are never sent to an AI model (the
AI role cannot run the alerts at all).

**When it runs.** Nightly at 01:37 India time (pg_cron job `ration-analytics-nightly`, a fixed schedule:
allowed automation), for the features that are not Off; it writes only the forecast and estimate tables.
**Refresh now** on Reports > Forecast does the same at once (use it right after switching a feature on).
If pg_cron was enabled after the migrations ran, schedule it once in the SQL editor:
`select public.schedule_analytics_jobs();`. Alerts and price sensitivity are worked out when their page
or suggestion is opened.

**Console 2's real-numbers filter.** The figures have cores that take order lists (`p_exclude`,
`p_only`), as the other reports: `report_demand_history_core`, `report_demand_forecast_core`,
`report_demand_forecast_report_core` (the Forecast page's data), `report_delivery_times_core`,
`report_delivery_accuracy_core`, `report_analytics_alerts_core`, `report_price_sensitivity_core` and
`report_admin_reorder_suggestions_core` (which works the forecast out with the same lists). Only the
database owner and services with database access run them. The Forecast page asks a built-in
extension for the report `forecast` while its filter is on (src/extension StatsReports).

**Switching on.** AI features > each card: owner, then **Admins only**; press **Refresh now** on
Reports > Forecast; check the forecasts' error and the alerts for a week or two. Delivery-time estimate
**On** shows customers their order's estimate ("an estimate from recent deliveries (AI)"); the others
are for admins whatever their mode. The admin assistant also answers "how much toor dal will we sell
next week at RC01" (ask_data topic `forecast`; the assistant now has 36 topics, and the fine-tuning
kit's data was regenerated for it). CI: `supabase/tests/forecast.sql`.

## 27. Reading photos and Lens on this computer (free, local; AI serves and suggests)

**What it is.** A small vision service on the PC (`services/vision`, Docker, CPU only), with open-source
models and no paid service: a **text reader** (RapidOCR: PaddleOCR's PP-OCR models on ONNX Runtime;
chosen because it reads printed text very well and handwriting reasonably, its models are about 15 MB
and fast on a CPU, and it needs no deep-learning framework) and a **picture fingerprint** model (CLIP
ViT-B/32's image half as an ONNX file, 512 numbers per photo). The edge function `ai-assist` calls it
(`VISION_URL`); photos are read in memory and never stored by it. English is the goal; other scripts
are a later upgrade (their characters count as unread for now).

- **Reading list photos** (`photo_reading`, Off at first): website `/list` and the app's list screen.
  The photo comes back with each line boxed and numbered: green matched, yellow read but nothing here
  fits, red couldn't read (the customer types it; RATION's fixed-rule list matcher, no AI, finds it).
  Each line shows the product matched and how sure (Sure / Fairly sure / Not sure, with %): fixed
  rules match first, the local model (Ollama) only the lines they cannot. The customer confirms before
  anything goes in the cart (Add to cart: accepted, or edited when they changed or typed lines;
  Discard: rejected). In Console 1 > **Photo orders** (and the Partner area's), **AI Read the photo**
  shows the same marked photo beside the bill; **Add to bill** puts a matched line in the bill like a
  pick from the listing. The executive still checks the photo and sends the bill; sending it records
  what was used of the reading. Off or not running: photos go to Shopping list to cart as before.
- **Lens** (`lens_search`, Off at first): search's camera button becomes "Lens: search with a photo".
  The photo's fingerprint is compared with every catalogue photo's (cosine similarity in SQL, no
  pgvector), only products listed and orderable at the customer's location; the text read on the pack
  (brand, size) puts the exact one first. Search results (labelled AI); the photo is not kept. Off or
  not running: "Find a product from a photo" as before.
- **Supplier bills, delivery slips, price lists** (`bill_reader`, `admin_documents`): with the service
  on, the text read from the photo goes to the model with the photo, so the local model (which cannot
  see photos) can structure it; a person checks every line before Accept, as before.

**Setting it up (once, on the PC).**
1. `npm run prod -- vision prepare` builds the service (downloads about 1 GB: Python packages and the
   models; about 1.2 GB on disk). Run it again when an update changes `services/vision` (start says so).
2. `VISION=on` in production.env, then `npm run prod -- start`.
3. `npm run prod -- vision index` fingerprints every catalogue photo (each is downloaded once, its
   fingerprint saved with its address in `product_photo_fingerprints`). Run it again after adding
   products or changing photos: only new and changed photos are done (`--all` does every photo again).
4. Console 1 > AI features: **Reading list photos** and **Lens** to Admins only, try them, then On.
`npm run prod -- vision status` shows whether it is prepared and running, its memory, and how much of
the catalogue Lens has indexed. `vision stop` / `vision start` without restarting the system.

**Memory.** The PC has 16 GB. The service uses about 700 MB while running (both models loaded) and
Docker caps it at `VISION_MEMORY` (2g) and `VISION_CPUS` (2). It is off unless `VISION=on`; switch it
off when memory is tight (`VISION=` and restart, or `vision stop`): everything works as before.

**The test system.** The same runner and commands (`node test-system/run.mjs vision prepare|start|
stop|status|index` once the test system's command list includes `vision`; `VISION=on` in
`test-system/data/test.env`). Test Set 1's list photos (testset/listphoto.mjs) are handwriting-like
strokes, not real words: the reader finds each written line and its quantity mark but cannot read the
words, so each line comes back red ("couldn't read") for the tester to type, which tries the unread
path. A photo of a real handwritten or printed list tries the rest.

**Rules kept.** The AI role reads only `ai_lens_candidates` (nearest products at a location) and the
list matchers, and writes only its recommendations. Fingerprints are written only by the database
owner through `vision index` on the PC. **Upgrade path:** with pgvector available, a `vector(512)`
column and an HNSW index when the catalogue passes a few tens of thousands of photos; a larger reader
model for other scripts. CI: `supabase/tests/lens.sql`, `ai-assist/vision_test.ts`,
`scripts/system/vision.test.mjs`; the service's own tests: `python -m unittest test_reading` in `services/vision` (CI job "vision").

## 28. The delivery promise and busy riders (a fixed rule, not AI)

Each dark store promises a range, shown before ordering ("10–15 minutes"): Console 1 > Stores > the
store > **Promise from** and **Promise to**. An order is due by the end of the range: it counts as late
after that, everywhere (orders lists, control room, support's minutes late, rider trips).

**When riders are busy** (Console 1 > Delivery rules > When riders are busy; admins change it, every
change is saved with who and when). For each dark store, its open 10-minute orders (placed, not yet
delivered, cancelled or failed; unpaid online orders count once paid) for each rider online there (the
riders auto-assign looks at: app online, location in the last 10 minutes, near the store, doing
10-minute work):
- over **3** per rider: customers see the longer promise (**20–25 minutes**) and those orders are due by
  its end;
- over **5** per rider, or **no rider online**: new 10-minute orders (and photo lists to the store) pause.
  Customers see "All our riders are busy right now. Try again in about 10 minutes." or "No riders are
  available right now. Try again in about 15 minutes." in the app, on the website and at checkout, and
  ordering reopens by itself when it clears (the app and website look again every minute).
2-day and B2B orders are never paused or stretched (other locations, booked into slots or confirmed by
the shop). Orders already placed carry on. An admin's own orders, Console 2's orders and restores are
not held to it, as with opening hours. The switch at the top turns the whole rule off.

**The busy log** (Console 1 > Stores > Store open/close and busy log, below the open/close log): each
store now, and every change (time, store, from, to, why, open orders, riders online), with CSV. A change
is written when it happens (an order placed or moving on, a rider going online or offline, the rule
changed) or, for a rider whose app stopped reporting, when someone next looks (a customer, a checkout,
this page).

**Switching it on (once).** The rule starts **off** everywhere: switched on while no rider's app is
reporting, every 10-minute order would pause at once. When riders are using the delivery app, an admin
ticks **Stretch and pause 10-minute orders when riders are busy** (Delivery rules > When riders are
busy); the numbers above are already set. CI: `supabase/tests/busy.sql`.

## 29. "Are you human?" on login codes (Cloudflare Turnstile)

Built ready and **off** until the keys are in. **On for the website and the Console only** (decided
28 Nov 2026): when on, they show Cloudflare's check before a login code is sent, and send the code
request with its token to the `login-code` function, which asks Cloudflare and only then asks for the
SMS code. Nothing changes while the keys are empty.

**The apps never ask for it.** The customer and delivery apps cannot show the check yet (it needs a
web view, a new native module, so a Play Store version), so their code requests go straight to the
login service, as always. The login service's own check (`[auth.captcha]`) is never switched on by
the runner, because it is one switch for everyone and would refuse the apps. The SMS hook's limits
(3 codes a number in 10 minutes, 10 a day, the hourly ceiling in Console > Settings > Login codes)
protect every way in. If someone switched the login service's own check on by hand, the apps would
say "Logging in from the app is paused for a moment" instead of breaking. The website's
`/human-check` page is kept for a later app version with the web view.

**Making the keys (once, the owner, in Cloudflare).**
1. dash.cloudflare.com > **Turnstile** > **Add widget**.
2. Widget name **RationMart login**. Hostnames **rationmart.in** and **api.rationmart.in** (add the
   Console's own host name too if it is served on one, for example console.rationmart.in).
3. Widget mode **Managed**. Pre-clearance: No. Create.
4. Cloudflare shows the **Site Key** and the **Secret Key**. Type them into `production.env`
   (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) yourself, never in a chat, a ticket or a commit.
   For the test system, add its hostnames to the same widget (or make a second widget) and type the keys
   into the test system's `test.env` (the same two names).

**Switching on.** `npm run prod -- start`: the runner gives the secret key to the edge functions
(`TURNSTILE_SECRET_KEY`, for `login-code` and the waitlist's `waitlist-join`) and puts the site key into the website and Console builds
(they are built again). No app update is needed. The secret key never goes into a build.
**Switching off:** empty either key and start again.

CI: `scripts/system/turnstile.test.mjs` (the runner, on and off), `scripts/busy.test.mjs` (the token
plumbing).

## 30. Prices: the price review, market prices and price suggestions (AI recommends; an admin decides)

Every price that comes from research, a government rate or the assistant is a **price suggestion**
(labelled AI) per store, or per default list, and item. Nothing changes until an admin presses
**Accept** (or **Edit**, then Accept); that sets the price through Inventory's own action as the admin,
and the change is logged under them (`price_changes`, with the suggestion beside it). **Reject** changes
nothing. Where: Console 1 > Inventory > the store > **Prices: suggestions (AI)** (this store, or all
stores and the default lists), beside each item's price field, and on the assistant's "price changes"
answer. Console 2 has the same screens.

**Price areas.** Each store has a price area, set from its map location: the nearest area whose circle
holds it, else the default area (Hyderabad). An admin can choose another on Inventory > Prices ("Use
the map location" goes back). The default lists count as the default area. Settings > Price guard
limits, staffing and price areas adds an area: name, state (as the government sources write it), DCA
centre, Agmarknet district, centre point and radius. Stores placed by their map location move into a
new or moved circle at once.

**Grouping and Accept for all.** Suggestions group in one row only when the item, the price area, the
current price, the suggested price, the source and the source date all match; the row lists its stores
(and lists) underneath, with **Accept for all**, Edit and Reject. Anything that differs is its own row.
A default list's price is set first: stores following that list take it at once (0069) and their lines
are marked taken with the list; customised stores get it in their list review, as any list change. A
following store that takes a price of its own becomes customised (the row says so).

**Guard limits (the owner's).** Settings > Price guard limits: at most 10% a step, one change per item
every 7 days, an 8% profit floor over cost (stock expiring within the clearing days excepted), staples
(the monthly plan's staples) never raised for a surge; never above MRP is fixed. Every suggestion is
kept within them when it is stored (the row shows what the limits changed), and an Accept or Edit beyond
them is refused with the reason.

**1. The price review (owner's point 73).** Inventory > Prices > **Export for price review** downloads a
CSV of every store (kind, price area, latitude and longitude) and the default lists, each item with its
current price, MRP, cost, the last 4 weeks' units, and empty columns `recommended_price` (rupees),
`source`, `source_url`, `source_date`, `note`. Sizes are separate rows, next to each other under their
product. Bring the file to a chat; research each item for each store's area and fill those columns
(only the brand's or the market's own prices: never copy another app's prices; branded selling prices
come only this way). Then **Import price recommendations** with the filled file: rows without a price
are left out, bad rows are listed by line. Needs AI features > **Price review from the web** on
(Admins only is enough).

**2. Market prices.** Inventory > Prices > **Market prices** fetches, on the server (ai-assist,
feature **Government market prices**), today's rates for the store's price area:
- the Department of Consumer Affairs Price Monitoring Cell's daily retail prices for the area's DCA
  centre (`MARKET_SOURCES.dca.url` in `supabase/functions/ai-assist/market_prices.ts`: set to
  `https://fcainfoweb.nic.in/reports/report_menu_web.aspx`; that menu page needs a form, so set it
  to the address of the daily retail report the menu opens once you have checked it in a browser;
  the reader expects the report's table: centres down, commodities across, "as on dd/mm/yyyy" above);
- Agmarknet mandi prices (wholesale) through data.gov.in (`MARKET_SOURCES.agmarknet.url`:
  resource `9ef84268-d588-465a-a308-a864a43d0070`, "Current Daily Price of Various Commodities from
  Various Markets (Mandi)", filtered by state and district). This needs a free key: sign up at
  data.gov.in, copy the API key from your account, and put it in the running system's settings file
  (production: `infra\production\production.env`) as `DATA_GOV_IN_API_KEY=...`, then stop and start
  that system. Never paste it in a chat. Hosted: `supabase secrets set DATA_GOV_IN_API_KEY=...`.
Neither address could be reached from where this was built: check both once (the Market prices card
shows each source's result). When a site cannot be reached the button says "Couldn't reach the
government price site, try later" and nothing changes. Rates are matched to the store's **loose and
unbranded** items by name (`market_commodities`: words to match and words that exclude) and size (a
500 g pack at Rs 40 a kg is Rs 20; items sold by the piece are not matched); branded items never take
them. The retail (DCA) rate becomes the suggestion; the mandi rate is wholesale and shows as a reason.
Fetched rates are kept (`market_prices`) and feed the assistant's suggestions.

**3. The assistant's price suggestions (point 39).** "Price changes at RC01" in the assistant: per item,
from its own figures: sales against the demand forecast (a surge raises only up to MRP, never a staple),
stock and batches near expiry (clearing), measured price sensitivity, the cost trend from goods
received, similar items per kg or litre, unmet demand (people who wanted it while out of stock: restock
first, no cut), and the latest market rate. Each shows its reasons, numbers and the expected effect
(units a day and margin a week, with the elasticity measured or assumed). Recorded under **Assistant:
price cuts and price changes**; decided one by one on the answer or in Inventory > Prices.

**Staffing rates.** The assistant's staffing suggestion uses each store's own orders an hour per packer
(packing to ready) and per rider (picked up to delivered, and the ride back) once 50 delivered orders in
4 weeks have both times; until then the fixed 12 and 4. The answer says which rates are in use.
Settings > Price guard limits, staffing and price areas changes the numbers.

CI: `supabase/tests/prices.sql`, `ai-assist/price_rules_test.ts`, `ai-assist/market_prices_test.ts`
(against saved sample responses in `ai-assist/samples/`, laid out as the sources publish them).

**4. Automatic B2B prices (b2bprice build, 0174; a fixed rule, not AI).** Console > Settings > Prices and money >
**Automatic B2B prices**: On / Off (Off by default; Off freezes every B2B price as it is, and only a person changes
it), how often the sources are read (every hour by default) and the move held for a person (30% by default); one
formula per group (the source: Agmarknet mandi price or DCA retail price; the margin % on its price per kg or litre;
the rounding). Starting groups: vegetables at the mandi price + 25%, staples at the retail price + 0%, both to the
rupee. While On, the timed job `ration-b2b-prices` (hourly, minute 13) starts the `b2b-prices` function, which reads
the same two sources as Market prices above (the same addresses, still **unverified**: check both once) for every
price area that has a wholesale shop with an automatic item, and the database applies the rule:
- automatic items: a wholesale shop's listed loose or unbranded item whose name and size match a commodity of a group
  (as Market prices matches them); every other B2B item is on the **backup line**, priced by hand (Console >
  Inventory > B2B prices > Backup line);
- never above MRP (capped), never below the last cost (raised to it); an item whose cost is above its MRP is held;
- a move of more than the setting in one fetch is held: **Accept**, **Reject** (the old price stays) or **Type the
  price** (for that moment only; the next fetch carries on from it, checked against it). A newer fetch replaces a
  held move;
- a source that has not updated: the last price stays (also one a person typed), shown with the source's date;
- every change is in `price_changes` with `rule = 'b2b_auto_prices'` (no person) or under the person, with the held
  move (`b2b_hold_id`). The page credits the sources (Government Open Data License - India).
The data.gov.in key is the same `DATA_GOV_IN_API_KEY` as above, typed by the owner into the server's settings file
(never in a chat, the code or the docs). The page shows only whether the last run had it (Present / Missing).
**Read the sources now** asks for one run whether the switch is On or Off (Off: the rates are kept, no price
changes). Check a run: `select * from public.b2b_price_runs order by asked_at desc limit 5;`. CI:
`supabase/tests/b2bprice.sql` (practice source prices: a >30% jump, a stale source, a price over MRP and one below
cost), `b2b-prices/run.test.ts`.
