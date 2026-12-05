# Screen inventory, group b: Stock, Buying, Products, Catalogue, Marketing (Console 1)

Read from the code of `/home/user/sunproj` (branch `claude/awesome-allen-63auxg`, commit ee8a18c), 28 Nov 2026.
Each mockup in this folder is drawn from the list below; the line at the bottom of each mockup gives the same counts.

## How to read this
- **Who can open it.** Every screen here is reached only by an **admin** working in the "Admin" view (or the owner, who is
  an admin). The Shell (`components/shell.tsx`) lets store staff open only `/`, `/orders…`, `/ops/…`, `/store-support…` and
  `/assistant`; support agents only the desk; shop partners only `/partner/…`. Most pages also say "Only admins …" if
  reached otherwise. Shop partners have their own listing, categories and stock pages (group d).
- **Menu.** Console 1's admin menu (`ADMIN_NAV` in `shell.tsx`): an untitled first group of 33 items (Dashboard … Delivery
  rules, which holds Inventory, Registers, Low-stock levels, Default lists, Stock register, Transfers, Batches and expiry, Stock
  checks, Products, To review, Sizes, Loose stock leeway, Product links, Product requests, Categories, Dishes, Festivals,
  Coupons, Banners, Sections), then Ops, Buying, Reports, Admin (holds "Words, plan and freshness" = `/rules`), Support.
  Console 2 inserts the owner's groups before Admin. The mockups draw this real menu and the Shell's top bar (View as,
  Turn on sounds, Receive tickets, Receive deliveries, Store); those are on every page and not counted per screen.
- **Console 2.** Same screens (golden rule). Its only extra control on this group's screens is the **real-figures filter**
  ("Real numbers" pill, `ExtensionStatsFilter`) on Registers and Reorder suggestions: a panel with Leave out orders created
  in Console 2, Leave out simulated orders, Orders pushed (Keep them in / Leave them out / Show only them), a link to the
  owner log (`/x/log?view=real`), Show everything, Close. Not in the counts (they count Console 1).
- **How controls are counted.** Buttons: each distinct action once (a row action that repeats per row counts once; a
  button whose label changes with its state, like "Edit / Cancel edit", counts once). Links: each distinct navigation
  (breadcrumb links, inline links, external source links). Inputs: every field, select, checkbox, radio option and file
  picker (a per-row input counts once per column). Tabs: tab buttons, view switches and filter pills (each pill counts).
  A hidden file input opened by a button counts as that button only. Browser `confirm`/`prompt` dialogs are listed as
  dialogs, not counted.
- **AI.** Items from AI are listed with their Accept / Edit / Reject (company rule). "Fixed rule" items are not AI.

---

## Stock

### 1. Inventory: `/inventory` · `app/inventory/page.tsx`
Components: `ListingManager` (`components/listing-manager.tsx`: `ListingLine`, `ItemEditor`, `AddProduct`, `AddNewItem`,
`BulkBar`), `ListFollowing` (`list-following.tsx`), `DefaultListPanel` (`default-list-panel.tsx`), `CategoryPathPicker`
(`category-path.tsx`), `PhotoPicker` (`browse.tsx`), `PricePanel`, `InlineSuggestion`, `RecommendedPrice`,
`PriceReviewFile`, `MarketPrices`, `StoreArea`, `PriceSuggestionList` (`prices.tsx`), `AiSuggestion` (`ai.tsx`).
Who: admin. (The same `ListingManager` is the shop partner's "Listing and prices" page, group d.)

Sections in order and their controls:
1. **Page head**: crumb Inventory; title; sub with link **default list** → `/inventory/default-lists`. Action: select
   **Location** (grouped: Dark stores, Godowns, B2B shops; "Name (CODE)").
2. **Intro line**: for a dark store/godown what customers see; for a shop how it keeps stock (auto) or confirms orders (review).
3. **Action row** (buttons): **+ Add a RATION product** (toggles the catalogue card) · **+ Add your own item** (B2B shops) ·
   **+ Add a new product** (dark store/godown, admin) · **+ Add all N RATION products not here** (when N > 0; confirm
   dialog) · **Use the default list** (B2B shops; toggles the default-list card) · **Clear all** (danger; prompt: type
   CLEAR; disabled when empty) · **Sample CSV** (download) · **Download (CSV)** (download `CODE-inventory.csv`) · **Upload CSV**
   (file picker .csv; result message with skipped lines). Help line on the spreadsheet columns.
4. **List following** (dark store/godown, admin): "Following the default list" (green, no controls) or "Customised" with
   since/by/reason, "N new changes", **Review / Close review** (disabled with none), **Follow the default list again** (opens
   the default-list card), "N products differ". Review table: Product, Change (with date and who), On the list now, This
   store now (stock); row **Take this change**, **Keep ours**.
5. **Add a product from the RATION catalogue** (open when + Add a RATION product is on): **Product** search (matches drop
   down; each row picks the product), **Stock**, **Your price (₹)** (empty = RATION price); under it for admins the
   **AI recommended price** (`RecommendedPrice` → `InlineSuggestion`): AI badge, price and source, **Accept / Accept as
   edited**, **Edit / Cancel**, **Reject** (only when the suggestion is for this store), edited-price input when editing;
   **Add**. Note MRP and RATION price.
6. **Default-list card** (`DefaultListPanel`, open after "Use the default list" or "Follow the default list again"):
   three options: **Add N / Nothing missing**, **Fit to the list** (confirm), **Replace with the list** (danger; prompt type
   REPLACE). Empty list: text with link **Inventory › Default lists** (admin). Note on shops' own items.
7. **Add a new product / Add your own item** (open while that button is on; `AddNewItem`): **Name**, **Unit**, **MRP (₹)**,
   **Selling price (₹)**; category path: **Department**, **Category**, **Sub category** selects, each with "+ New …" that
   opens **New department / New category / New sub category** fields; **GST** (0, 5, 18, 40 %); **Opening stock (this
   store)** (when it keeps stock); **Description (optional)**. RATION product only: **Photos** (3 upload slots Front, Back
   (label details), Size in hand; **✕** remove on a filled slot); **Where it goes** radios **This store only**, **Selected
   stores** (then a checkbox per other dark store/godown), **Everywhere** (then checkboxes **Every 10-minute dark store**,
   **Every 2-day godown**). **Add item**. Success/error message.
8. **Message box** (after any action): text, error list (first 50), **Dismiss**.
9. **Filter pills** (tabs, with counts): All · Offered · Not offered · Waiting for first stock (not shops) · Offered, out
   of stock (when it keeps stock) · Store price ("Your price" at shops) · RATION price · Your own items (shops).
10. **Filters**: **Search** (product name), **Department**, **Category**, **Sub category**, **Per page** (50/100/200),
    **Clear filters** (when any filter is on).
11. **Bulk bar** (when products are ticked): "N selected", **Clear**, **Offer**, **Stop offering**, **Remove from shop**
    (danger, confirm), price mode select (% below MRP / % above RATION price / Back to RATION price), **%** input (not for
    "Back"), **Apply price**, **Stock** input, **Set stock**. Line "Select all N that match" (**Select all N that match**)
    when the whole page is ticked.
12. **Products table**: header checkbox (select page); columns Product (badges "Your item", "Waiting for first stock"),
    Category, Sub category, Offered (checkbox, saves at once), MRP, RATION price, Store/Your price (input; plain for own
    items), Stock (input), Held for orders; row **Save** (when changed); own items: **Edit item**; own items, admin:
    **Hide (admin) / Show (admin)**. Admin: the store's pending **AI price suggestion** under the price (Accept, Edit,
    Reject, edited-price input). Row tints: selected, not offered (faded), offered with no free stock (red).
13. **Edit item** row (shop's own item): **Name**, **Unit**, **MRP**, **Selling price**, **GST**, **Description**, **On
    sale** checkbox, **Category › sub category**; **Save item**, **Cancel**.
14. **Pagination**: **Previous**, page text, **Next**. Empty texts.
15. **Prices: suggestions (AI)** card (`PricePanel`): **Price area** select (saves at once) with where it comes from,
    **Use the map location** (when set by an admin); **Export for price review** (download), **Import price
    recommendations** (file; disabled unless AI feature "Price review from the web" is on) with help and result message;
    **Market prices** (disabled unless AI "Government market prices" is on) → AI frame "Government rates for …" with
    **source links** (external), matched table, notes; scope pills **CODE only** / **All stores and the default lists**;
    AI frame **Price suggestions**: per product, grouped rows: AI badge, size, price now → suggested, change %, MRP, area,
    surge/clearing notes, feature and **source link** (external), reasons, expected sales and margin, guard notes, targets
    (stores/lists, followers, wait-until); **Accept / Accept for all / Accept as edited**, **Edit / Cancel edit** (opens
    a price input), **Reject / Reject for all** → reason input "Why not? (optional)", **Reject** (confirm), **Back**.
    AI rule: every suggestion is labelled AI; Accept sets the price through Inventory's own action as the person.

Counts: **51 buttons · 4 links · 52 inputs · 10 tabs.**

### 2. Stock registers: `/inventory/registers` · `app/inventory/registers/page.tsx`
Components: `ProductPicker`, `ExtensionStatsFilter`. Who: admin (page says "Only admins see the stock registers").
1. Page head: crumb Inventory; title; sub = the chosen view's explanation. Console 2: "Real numbers" filter.
2. Filter card: **Location** (All locations + each), **Item (all if empty)** product search (drop-down rows pick; once
   picked, the box shows the name with **All items**), **From**, **To** (dates; default last 7 days), **Download (CSV)**
   (disabled when empty; file `view-register-CODE-from-to-to.csv`).
3. View buttons (tabs): **Inward**, **Outward**, **Net**.
4. Messages: start after end; too much at once; "N item(s) do not add up" (Net).
5. Inward/Outward table: Date, Location, Item, What (badge), In/Out (recorded qty if different), Stock after, Influx ID /
   Taken from (+ batch), Order / ticket / supplier (link **#order** → `/orders/[id]`, link **ticket** → `/support/[id]`,
   supplier · PO · bill, raised/entered/approved by, note), Unit cost, By. Net table: Location, Item, Opening, In, Out,
   Closing, Stock held, "Does not match". First 1,000 / 2,000 lines note. URL filters (from, to, store, view).
Counts: **3 buttons · 2 links · 4 inputs · 3 tabs.**

### 3. Low-stock levels: `/inventory/levels` · `app/inventory/levels/page.tsx`
Who: admin. 1. Page head: sub with link **Settings** → `/settings#low-stock-levels`. 2. Tools: **Location** (dark
stores, godowns), **Find an item**, checkbox **Only at or below the level** (on by default), **Work out now**. 3. Card
"N items · worked out …": table Item, Stock now, Level ("your own"), Worked out (formula), From (**Forecast (AI)** / Last
28 days' sales / No sales yet), **Your own level** input (blank = auto) with **Save** when changed. Rows at or below the
level in red. Empty states for the tick on/off. AI: the forecast serves a number; nothing is ordered (marked AI).
Counts: **2 buttons · 1 link · 4 inputs · 0 tabs.**

### 4. Default lists, Lists tab: `/inventory/default-lists` · `app/inventory/default-lists/page.tsx`
Components: `FillList`, `AddToList`, `Batches` (same file). Who: admin.
1. Page head: long sub (follow / Customised / backup batches / no photo / details missing).
2. Page tabs: **Lists**, **Backup lines**.
3. **Park products without a photo (N)** (disabled at 0; confirm) · **Park products with details missing (N)** (disabled
   at 0; confirm) · **List** select (6 lists: 10-minute / 2-day / B2B × Active / Backup, with counts).
4. Three section cards, each with an **Active** and a **Backup** button (pick the list; 6 in all): products, offered,
   stores following / customised, "Empty: …", "N without a photo (park them)", "N with details missing", batches.
5. Heading of the chosen list, its note, updated when and by whom, "Changes reach N stores".
6. **Fill this list** (active) / **Save to the backup list** (backup): active: **Restore from the backup list** (batch
   select), **Restore this batch**, **Copy the current listings**; backup: **Save the active list here**, **Save the
   current listings here**; both: **Or copy from** (current listings / one location / another list / whole catalogue /
   nothing (active only)), then **Location** or **List** select, **Replace this list / Save as a new batch** (confirm).
7. Message box with **Dismiss**.
8. **Batches (N)** (backup lists): table Batch (button: filter the products to it), Made (when, by), Products, Without a
   photo, Details missing, **Move back to active (N)** (disabled when nothing can move; confirm).
9. **Products on this list (N)** card: **Download (CSV)**; active: **Add a product** search (rows pick; "No photo: it
   goes to the backup list"); backup with a batch picked: "Showing Batch …" **show every batch**; **Find on the list**,
   **Show** (All, Offered, Not offered, List price, RATION price, Inactive in catalogue, Without a photo, with counts),
   **Department**, **Category**, **Sub category**.
10. Selection bar (when ticked): **Offer**, **Stop offering**, active: **Batch label** + **Park on the backup list**
    (confirm); backup: **Move back to active**; **Remove from list** (danger, confirm), **List price (₹)** + **Set price**,
    **Clear selection**.
11. Table: header checkbox, row checkbox, Product (no photo / inactive notes), Batch (backup), Category, Sub category, MRP,
    RATION price, List price, Offered; backup rows: **Move back to active** or "Needs a photo to move back".
12. **Previous**, "Page x of y · N shown", **Next**. Empty texts.
Counts: **23 buttons · 0 links · 15 inputs · 8 tabs.**

### 5. Default lists, Backup lines tab: same route · `components/backup-lines.tsx`, `lib/backup-lines.ts`, `lib/backup-download.ts`
Who: admin. 1. Page tabs **Lists**, **Backup lines**. 2. Section switch (tabs) **10 min**, **2-day**, **Shops**;
"N products held back · N ready to go back"; **Download all lines** (ZIP with Summary.xlsx and photos). 3. Download
progress with **Cancel**. 4. Message with **Dismiss**. 5. Loading skeleton; error state with **Try again**; empty state.
6. Five wide line rows (1 No photo, 2 Photo not judged yet, 3 Photo not fit, 4 Description missing, 5 Other details),
each: number, name, meaning, count, "N ready" tag, **⌄** toggle (disabled when empty). Open line: "N batches",
**Download this line** ("(Excel only)" on line 1); each batch row: Batch NN, date, label, count, **⌄** toggle,
**Download**; open batch: product rows (photo or "No photo", name · size, brand · category · item code, **Photo:** verdict
tag, reason, **AI** badge "the photo sort's reading: you decide" when the verdict came from the photo sort, "judged by a
person", "Needs: …" or "Nothing missing", "also on the active list"); buttons **Photo is fit**, **Not fit** (prompt: why,
optional), **Change the verdict** (when a person judged it), **Ready to go back to active** (when ready; confirm; the
person's Move back). **Show N more of M** (50 at a time). 7. Footnote on lines, batches and the download.
AI: the photo sort's verdict is marked AI; Photo is fit / Not fit are the person's accept/reject.
Counts: **13 buttons · 0 links · 0 inputs · 5 tabs.**

### 6. Stock register: `/stock` · `app/stock/page.tsx` + `components/stock.tsx`
Who: admin (Shell). 1. Page head. 2. Card: **Location** (dark stores, godowns), **Product** (name, item ID or barcode;
Enter picks a single match; drop-down rows pick). Picked: strip with Stock, Reserved, Available, **Rack** input (saves on
leaving), **Show all products**. 3. Product picked: three forms. **Record goods in or out**: **What happened** (Intake,
Return, Outtake, Damage), **Quantity**, **Reference**, intake: **Unit cost**, **Batch / lot no.**, **Expiry date**, cold
item: **Arrived cold?** (Yes / No: refuse it), **Note**, **Record**. **Send to another location** (transfer build, 0172:
a one-line transfer sheet, on the way until the other place confirms it; link **Transfers**): **To**, **Quantity**,
**Note**, **Send** (or "no other location"). **Physical count**: text, **Counted**, **Note**, **Save count**. Page head
action **Transfers** → `/stock/transfers`. 4. No product picked: **In stock here (N)** table Product, Rack, Stock, Held for orders, Available, **Change
stock** (first 200). 5. **History** table (Date, Product, Kind, Change, Stock after, Reference with Influx ID, cost and
"taken from", Note); latest 200.
Counts: **6 buttons · 0 links · 16 inputs · 0 tabs.**

### 6a. Transfers: `/stock/transfers` · `app/stock/transfers/page.tsx` (transfer build, 0172, review point 129)
Who: admins (every place) and store staff (sheets to and from their locations; menu item for both). 1. Page head
(crumb **Stock register**), admins: **Send a sheet** / **Close**. 2. **Send a transfer sheet** card (admins): **From**,
**To** (dark stores and godowns), **Add a product** (name, item ID or barcode; only what the sending place has; drop-down
rows with stock here and held for orders), lines table Product, Here now, **Send** quantity input ("Takes stock held for
open orders"), **Remove**; **Note (optional)**; **Send sheet (N products)**. 3. Tabs **On the way · With gaps (N) ·
Received · All**; **Place** select; link **Stock register**. 4. One card per sheet: number, from → to, sent when and by
whom, units, note, ticket; tags "On the way N h" / "Received", "N gaps"; **Show / Hide**. Lines table Product, Batches
(code, expiry, units), Sent, Received (by whom, when), Gap. Receiving staff (or an admin) on a sheet on the way:
"Confirm what arrived": per line **Received** input, **All N arrived**; **Everything arrived**, **Note (optional)**,
**Confirm N lines**. A line short and not settled (admins): **Settle the gap of N** (Lost or damaged on the way / Found:
it is at the receiving store / Went back to the sender), **Reason**, **Settle**. **Log (N)** disclosure. Empty texts per
tab. Dashboard > Alerts: "A transfer arrived short" with **Settle gaps** → `/stock/transfers?view=gaps`.
Counts: **9 buttons · 3 links · 9 inputs · 4 tabs.**

### 7. Batches and expiry: `/stock/batches` · `app/stock/batches/page.tsx`
Who: admin. 1. Page head. 2. Filters: **Location** (dark stores, godowns, auto-stock shops), **Show** (Expiring or
expired / Blocked / All batches in stock), **Expiring within** (3/7/14/30 days; with Expiring), **Search** (item, ID,
batch, Influx ID). 3. **Trace** card (after Trace / act): **Close**; status, left, held, expiry, received, bill, delivery,
reason; "Orders that received this batch" table with link **#order** → `/orders/[id]`, customer, phone, units, delivered;
**Every stock line of this batch (N)** (disclosure); **Reason** input; **Block batch** (active; confirm), **Unblock (back
in sale)** (blocked), **Write off** (confirm); help text. 4. Table Item, Batch, Delivery, Expiry (days left/expired),
Left (held), Status, Received, **Trace / act**. Empty texts per view.
Counts: **6 buttons · 1 link · 5 inputs · 0 tabs.**

### 8. Stock checks: `/stock/checks` · `app/stock/checks/page.tsx`
Who: admin (Shell). 1. Page head with **Location** select. 2. **To recount from packing (N)** (checkout build, 0176): item code, name,
a tag **Out of stock while packing** (recorded with the call to the customer) or **Can't find**, note, link
**order** → `/orders/[id]`, when, **Checked**; empty text; help. 3. **Count these first** table: Item, Rack, Stock, Can't
find, Corrections (30 d), Moves (7 d), Last counted, Expiring (7 d) (fixed score, not AI).
Counts: **1 button · 1 link · 1 input · 0 tabs.**

## Products

### 9. Products: `/products` · `app/products/page.tsx` + `components/product-details.tsx`
Who: admin. 1. Page head actions: links **To review**, **Sizes**, **Import CSV**, **Banned goods** (→
`/settings#banned-goods`); **Export CSV** (download `products-DATE.csv`, import columns); **+ New product**.
2. **Search by name or item ID**; checkbox **Packed items without legal details (N)**.
3. **Edit product / New product** card (also opened by `?edit=` from To review): **Name**, **Slug**, **Category**,
**Unit label**, **Barcode**, **Brand** (type or pick; new adds a brand), **HSN code**, **Cold chain** checkbox + kind
(Chilled / Frozen), **Weight in grams**, **MRP**, **Selling price**, **GST rate**, **Tags**, **Description**, **Diet**
(Not applicable / Vegetarian / Non-vegetarian), **Active**, **Orderable**; fieldset Product details: **Who packs it**,
**Manufacturer or packer**, **Their address**, **Country of origin**, **Best before**, **Shelf life in days**, **Customer
care** (placeholders show the brand's values); **Photos**: each with **✕** remove and **Make main**, **+ Upload**; **Photo
credit**; **Save product**, **Cancel**. Next to researched values (price, GST, manufacturer, address, country, shelf
life, customer care): the **AI "Researched, to review"** note (value, how sure, **Source** link (external), batch,
**Reviewed**, research notes, or who reviewed it).
4. Saved product only: **Telugu name**, **Hindi name**, **Save names / Saved**; **Details the law requires**: what the
customer's page shows, missing list, backup batches it is parked in, and the brand's details: **They are the**, **Name**,
**Their address**, **Consumer care**, **Country of origin** (each with its AI mark), **Save BRAND's details**.
5. Table: Item ID, Product (photo, name, unit, loose basin / a size, "Missing: …"), Category, MRP, Price, Active (Yes /
Coming soon / No), **Edit**. Empty states.
Counts: **10 buttons · 5 links · 36 inputs · 0 tabs.**

### 10. Import products: `/products/import` · `app/products/import/page.tsx`
Not in the menu: reached from Products > Import CSV. Who: admin. 1. Crumb link **Products**; action link **Back to
products**. 2. **1. Prepare your file**: column rules; **Download template**, **Download subcategory list (N)**.
3. **2. Upload**: **CSV file** picker, **Stock goes to store**; read result: rows ready, problems table (Line, Problem),
first 15 rows preview; **Import N product(s)** (in batches of 200, progress text). 4. **3. Result**: created, updated,
new brands; rejected rows table (banned goods in plain words).
Counts: **3 buttons · 2 links · 2 inputs · 0 tabs.**

### 11. To review: `/products/review` · `app/products/review/page.tsx`
Who: admin. 1. Crumb link **Products**; sub. 2. Filters **Batch**, **Brand**, **Detail** (with counts); **Reviewed (N)**
when ticked (confirm). 3. Message. 4. **Waiting for review (N)** table: header checkbox, row checkbox, Product or brand
(product: link → `/products?edit=ID`; brand: products count), Detail, Researched value (brand fields: **Edit** opens a
value box + **Save**), Source (link **Open the source**, external, or text; notes), How sure, Batch, **Reviewed**,
**Edit / Cancel** (brand fields). **Previous**, "x to y of N", **Next** (100 a page). Empty state.
AI: these values come from AI research; the product page marks them AI, but this table does not (see report).
Counts: **6 buttons · 3 links · 6 inputs · 0 tabs.**

### 12. Sizes: `/products/sizes` · `app/products/sizes/page.tsx` + `components/setting-changes.tsx`
Who: admin. 1. Page head actions **Find groups** (confirm; runs in steps with progress), **Fill starting sizes and
leeway** (confirm); sub link **leeway** → `/products/leeway`. 2. Progress / note / error lines. 3. Filter pills **Waiting
for OK**, **Loose**, **Branded**, **Split**, **All** (counts); **Search** name, brand or item ID; **"Few left" at** +
**Save** (when changed). 4. **Last changes** (disclosure, last 5) with link **All changes to this setting** →
`/settings/log?setting=sizes`. 5. Group cards: name (**Rename** → **Name** + **Save** + **Cancel**), status tag, kind
tag, brand; proposed: **OK**, **Split** (confirm); split groups: who/when text only; **Source** link (external) + **Edit**
→ **Source link** + **Save** + **Cancel**; **Card shows** (default size); loose: **Kind**; sizes table Size (on the card /
off sale), Item ID, Price, MRP; loose: **Remove** (confirm); branded: **Move…** (its own product / another group); loose:
**New size**, **Price ₹**, **MRP ₹**, **Add size**, **Fill starting sizes (…)**; basin and leeway line with link **Loose
stock leeway**; each store's basin. 6. **Make a loose group**: **Add a product** search (rows pick), **Name (optional)**,
**Kind (optional)**, picked chips with **✕**, **Make loose group**. Empty states.
Counts: **18 buttons · 4 links · 13 inputs · 5 tabs.**

### 13. Loose stock leeway: `/products/leeway` · `app/products/leeway/page.tsx`
Who: admin. 1. Sub link **Sizes** → `/products/sizes`. 2. Error line. 3. **Kind**, **Search**. 4. Table Loose item
(sizes), Kind (starts at), **Leeway** input + **Save** (when changed), Stores with their own: chips with **✕** (remove a
store's own), **A store's own…** select, then amount + **Save**. Empty state. 5. **Starting numbers by kind**: Kind,
**Starting sizes** input, **Leeway** input, **Save** (when changed). Fixed setting, not AI.
Counts: **4 buttons · 1 link · 7 inputs · 0 tabs.**

### 14. Product links: `/products/links` · `app/products/links/page.tsx`
Who: admin. 1. Card: **Product** search (rows pick) or "Linking X" + **choose another**. 2. **Linked now**: item code,
name, kind, **Unlink**. 3. **Possible links**: Item, Price, Same brand, buttons **Pack size**, **Equivalent**, **Goes
with** (or "✓" when linked); empty text; **Link any other product as an equivalent** search (rows pick).
Counts: **7 buttons · 0 links · 2 inputs · 0 tabs.**

### 15. Product requests: `/products/requests` · `app/products/requests/page.tsx` → `ProductRequestsView` in `components/home-rows.tsx`
Who: admin. 1. Tabs **Open (N)**, **Added**, **Declined**. 2. Message. 3. "Added: which product is …?" card (after
Added…): **The product in the catalogue** search (picking asks to confirm and tells the customers), **Cancel**.
4. **Words asked most** chips (open tab). 5. Groups: words, requests, customers, stores, last, added as; open: **Added…**,
**Decline** (confirm); other tabs: **Open again**. Empty states.
Counts: **5 buttons · 0 links · 1 input · 3 tabs.**

## Catalogue

### 16. Categories: `/categories` · `app/categories/page.tsx`
Who: admin. 1. Page head actions: **Search categories**, **+ New department**. 2. **Edit X / New category** card: **Name**,
**Slug**, Preview (picture or icon, name, description), **Under** (department top level, or a parent with room),
**Sort order**, **Icon**, picture **Upload picture / Change picture** + **Remove** (with a picture), **Description**,
**Active**, **Save**, **Cancel**. 3. Tree table: Category (▾/▸ **open/close** for levels with children; icon/picture,
name, description), Level, Order, Active, **+ Category / + Sub category** (levels 1–2), **Edit**.
Counts: **7 buttons · 0 links · 9 inputs · 0 tabs.**

### 17. Dishes: `/dishes` · `app/dishes/page.tsx` + `components/dish-match.tsx`
Who: admin. Fixed rule, not AI. 1. **Rules** card: **At home for**, **Most items to add**, **Fewest at home**, **Festival
shows**, **Save**; last changed; **Last changes** + link **All changes to this setting**. 2. Editor (New dish / Edit X):
**Close**; **Name**, **Slug**, **Cuisine** (type or pick), **Short line**, **Starts at (people)**, **About (minutes)**,
**Order**, **Photo link**; meals **Breakfast**, **Lunch**, **Dinner**, **Snack**, **Vegetarian**, **Switched on**;
ingredients, each: **Name customers read**, **Product words**, **Shelf**, **Not words**, **Per person**, **Unit**,
**Keeps (days)**, **Garnish (optional)**, **Kitchen basic**, **Up**, **Down**, **Remove**, **What does it match? / Check
again** (shows matches); **Add ingredient**; **Save dish**, **Cancel**. 3. **Recipe book (N on)**: **New dish**; **Find a
dish or ingredient**, **To review only (N)**; table Dish, Cuisine, Meals, Ingredients, Checked (**Reviewed**), **Edit**,
**Switch off / Switch on**.
Counts: **14 buttons · 1 link · 29 inputs · 0 tabs.**

### 18. Festivals: `/festivals` · `app/festivals/page.tsx`
Who: admin. Not AI. 1. Editor (New festival / Edit X): **Close**; **Name**, **Slug**, **Region**, **Order**, **Short
line**; **Switched on**; Main day each year: per year **Day**, **Note**, **Remove**; **Add a year**; Festive list (for 4):
per item **Name**, **Product words**, **Shelf**, **Not words**, **Quantity**, **Unit**, **Not every home**, **Remove**,
**What does it match?**; **Add item**; Festival recipes: a checkbox per dish; **Save festival**, **Cancel**.
2. **Festivals** card: **New festival**; table Festival, Region, Next day ("No coming day set"), Days set, Items, Checked
(**Reviewed**), **Edit**, **Switch off / on**.
Counts: **12 buttons · 0 links · 16 inputs · 0 tabs.**

### 19. Sections: `/sections` · `app/sections/page.tsx` + `AreaWaitlistCard` in `components/browse.tsx`
Who: admin (others read-only). 1. Three section cards (10 min, 2 day, B2B): status line, **Taking orders**, **Invite-only**,
**Tagline**, **Closed message**, **Save** (when changed). 2. **Invites**: **Search phone or note** (card action);
**Mobile number**, **Sections** checkboxes (none = all), **Note**, **Add invite**; table Phone, Sections, Note, Added,
**Remove** (confirm); count. 3. **Waitlist**: **Download CSV**; per-section tiles (total, not notified); **Section**
filter, **Select all not notified**, **Clear** (when selected), **Mark N notified**; table with row checkbox, Phone, Name,
Section, Pincode, Joined, Notified. 4. **Waiting for delivery in their area**: text, map (waiting/told/stores), **A store
that now delivers there**, **Notify the waitlist for this store's area** (confirm), **The list (N)** (disclosure).
Counts: **9 buttons · 0 links · 11 inputs · 0 tabs.**

### 19a. Area waitlist: `/waitlist` · `app/waitlist/page.tsx` + `components/open-waitlist.tsx` (menu group Main, after Sections; waitlist build, 0139)
Who: admins (others: "not for your role"). Head with link **Sections**; tiles On the list, Waiting, We're now open:
queued, Joined today. **By area**: **Download all (CSV)** (card action), **Find an area or pincode**; table Area (Planned
tag), On the list, Waiting, Queued, Sent, Last joined, per area **Download** and **Queue "We're now open"** (confirm).
**Joined today**: table Name, Phone, Area, From, At, **Delete** (confirm). **Daily limit**: **Numbers a phone or computer
may add a day**, **Numbers one internet address may add a day**, **Save**, **Last changes ▾** (with **All changes to this
setting ›**). **Remove a number (the person asked)**: **Mobile number**, **Remove** (confirm); disclosure **What admins
did (n)**.
(waitlist build, 0175: household areas no longer have **Queue "We're now open"**: the line "Told when a store opens near
each spot" instead, and the counts of website and no-spot sign-ups; business lists keep their button. **Joined today**
gains a Spot column. A note "SMS not ready" with link **Settings > SMS messages** while the DLT template ID or sender ID is
missing. New card **We're now open: sends** (the last 100: when, store, list, app or SMS, result, the number's last 4).)
Counts: **7 buttons · 3 links · 4 inputs · 0 tabs** (per-row buttons counted once; the business queue button stays).

### 20. Words, plan and freshness: `/rules` · `app/rules/page.tsx` (menu group Admin)
Who: admin. Fixed rules, not AI. 1. **Customer words**: **Customer's word**, **Language**, **Means**, **Show as name**,
**Add**; **Find a word**; table with **Remove** (confirm). 2. **Monthly ration plan: staples**: table Order, Staple,
Category, Only items named, Per person a month, **Pause / Use**, **Remove** (confirm); add form **Staple**, **Category**,
**Only items named**, **Per person a month**, **Measured in**, **Order**, **Add staple**. 3. **Freshness promise**: table
Category, At least, **Remove**; **Category**, **Days**, **Set**; **Last changes** + link **All changes to this setting**.
Counts: **8 buttons · 1 link · 13 inputs · 0 tabs.**

## Marketing

### 21. Coupons: `/coupons` · `app/coupons/page.tsx` + `components/promo-targeting.tsx`
Who: admin. 1. **+ New coupon**. 2. Form (New / Edit coupon): **Code**, **Title**, **Type** (Flat amount / Percentage /
Free delivery), **Discount** (₹ or %; off for free delivery), **Max discount**, **Minimum order**, **Uses per customer**,
**Total uses**, **Description**; targeting: **Starts**, **Ends**, **Stores** checkboxes, **PIN codes**, **Only customers
with no order for (days)**, sections **10 min**, **2 day**, **B2B**, **New customers only (first order)**; **Active**,
**Show in the coupon list at checkout**; **Save coupon**, **Cancel**. 3. Note after delete. 4. Table Code (private /
refund coupon), Title, Discount, Min order, Dates, Who, Used, Active, **Edit**, **Delete** (confirm; used ones archived).
Counts: **5 buttons · 0 links · 20 inputs · 0 tabs.**

### 22. Banners: `/banners` · `app/banners/page.tsx` + `components/promo-targeting.tsx`
Who: admin. 1. **+ New banner**. 2. Form: **Title (accessibility)**, **Sort order**, **Links to** (Nothing / Category /
Product (slug)), **Category** or **Product slug**; the same targeting (with **Customers with no order yet**); **Active**,
**Upload image (2.4:1) / Replace image** with preview; **Save**, **Cancel**. 3. Banner tiles: image, title, #order,
Hidden, dates and reach, **Edit**, **Delete** (confirm). Empty state.
Counts: **5 buttons · 0 links · 16 inputs · 0 tabs.**

## Buying

### 23. Reorder suggestions: `/buying/suggestions` · `app/buying/suggestions/page.tsx`
Who: admin. 1. Page head (sub with AI badge); Console 2: "Real numbers" filter. 2. **Location**, **Cash available**,
**Cover (days)**, **Safety buffer (days)**. 3. Table: tick (disabled without a supplier or over budget), Item, Supplier
("None set"), Available, On order, Sells / day, Days left (red when ≤ lead time), **Suggested** quantity input, Cost
("over budget"), Why (**AI** badge when sized from the forecast). 4. "Chosen: N item(s), ₹", **Create draft purchase
orders** (one per supplier; opens Purchase orders). AI: forecast lines are suggestions; the person edits, unticks and
creates drafts.
Counts: **1 button · 0 links · 6 inputs · 0 tabs.**

### 24. Purchase orders: `/buying/orders` · `app/buying/orders/page.tsx`
Who: admin. 1. Page head: **Show** (Open / Received / Cancelled / All), **+ New order**. 2. Table Order, Supplier, Deliver
to, Status, Value, Expected, **Open**. 3. Order card (after Open): **Close**; status, dates; lines table; Deliveries
received (Influx ID per line, batch); **Bill photos** (each opens the photo); **Edit draft**, **Mark sent** (draft),
**Receive goods** (sent / partly received), **Close (nothing more coming)** (partly received; confirm), **Cancel order**
(draft / sent; confirm). 4. Editor (New purchase order / Draft PO-…): **Close**; **Supplier**, **Deliver to**,
**Expected on**, **Notes**; "This supplier's items" chips (**+ item** adds a line); **Add an item** search (rows pick);
lines: **Quantity**, **Price**, **Remove**; order value; **Save draft**, **Save and mark sent**. 5. Receive card:
**Close**; **Supplier's bill / invoice no.**; **Photo of the supplier's bill** (file or camera; saved with the order);
**Read it with AI** (AI feature on, image) → AI frame "AI reading of the bill · provider" with **Fill the form with this**
and **Reject**; "Filled from the AI reading" note; lines: Due, **Received**, **Rejected**, **Price**, **Batch / lot**,
**Expiry**, **Arrived cold?** (cold items); **Record goods received**; result message (Influx IDs, claims, price alerts).
AI: the bill reading only fills the form; the person records (accepted / edited is logged).
Counts: **20 buttons · 0 links · 16 inputs · 0 tabs.**

### 25. Suppliers: `/buying/suppliers` · `app/buying/suppliers/page.tsx`
Who: admin. 1. **+ New supplier**. 2. Form card: **Name**, **Contact person**, **Phone**, **Email**, **GSTIN**,
**Address**, **Lead time**, **Payment terms**, **Minimum order value**, **Notes**, **Active**; **Save supplier**,
**Cancel**. 3. Table Supplier, Phone, GSTIN, Lead time, Min. order, **Items**, **Edit**. 4. "What X supplies" (after
Items): **Add an item** search (rows pick); table Item, **Their code**, **Case size**, **Min. order**, **Price**,
**Preferred** (each saves when left), **Remove**.
Counts: **7 buttons · 0 links · 17 inputs · 0 tabs.**

### 26. Supplier claims: `/buying/claims` · `app/buying/claims/page.tsx`
Who: admin. 1. **Show** (Open and claimed / All), **+ New claim**. 2. Stat **Open now**. 3. New claim card: **Close**;
**Supplier**, **Location**, **Reason** (6), **Item (optional)** search (rows pick; then "Item: X" **change**), **Units**,
**Amount to claim**, **Notes**, **Save claim**. 4. Table Supplier (PO), Reason (notes), Item, Amount (credited, note
no.), Status, Opened; open/claimed rows: **Claimed** (open), **₹ credited**, **Credit note no.**, **Credited**, **Write
off** (confirm).
Counts: **8 buttons · 0 links · 10 inputs · 0 tabs.**

### 27. Supplier scorecard: `/buying/scorecard` · `app/buying/scorecard/page.tsx`
Who: admin. 1. **Period** (30 / 90 / 180 days / 1 year). 2. Table Supplier (promised lead time), Orders, Deliveries, On
time, Avg. days late, Fill rate, Rejected, Open claims, Credited, Price changes. 3. **Prices that moved more than 5 %**.
4. **Categories depending on one supplier**. Empty state.
Counts: **0 buttons · 0 links · 1 input · 0 tabs.**

---

## Totals (27 boards, 26 screens: Default lists has two tabs)
| Board | Buttons | Links | Inputs | Tabs |
|---|---|---|---|---|
| Stock-Inventory | 51 | 4 | 52 | 10 |
| Stock-Registers | 3 | 2 | 4 | 3 |
| Stock-LowStockLevels | 2 | 1 | 4 | 0 |
| Stock-DefaultLists | 23 | 0 | 15 | 8 |
| Stock-BackupLines | 13 | 0 | 0 | 5 |
| Stock-StockRegister | 6 | 0 | 16 | 0 |
| Stock-Batches | 6 | 1 | 5 | 0 |
| Stock-Checks | 1 | 1 | 1 | 0 |
| Products-Products | 10 | 5 | 36 | 0 |
| Products-Import | 3 | 2 | 2 | 0 |
| Products-ToReview | 6 | 3 | 6 | 0 |
| Products-Sizes | 18 | 4 | 13 | 5 |
| Products-Leeway | 4 | 1 | 7 | 0 |
| Products-Links | 7 | 0 | 2 | 0 |
| Products-Requests | 5 | 0 | 1 | 3 |
| Catalogue-Categories | 7 | 0 | 9 | 0 |
| Catalogue-Dishes | 14 | 1 | 29 | 0 |
| Catalogue-Festivals | 12 | 0 | 16 | 0 |
| Marketing-Coupons | 5 | 0 | 20 | 0 |
| Marketing-Banners | 5 | 0 | 16 | 0 |
| Catalogue-Sections | 9 | 0 | 11 | 0 |
| Buying-Reorder | 1 | 0 | 6 | 0 |
| Buying-PurchaseOrders | 20 | 0 | 16 | 0 |
| Buying-Suppliers | 7 | 0 | 17 | 0 |
| Buying-Claims | 8 | 0 | 10 | 0 |
| Buying-Scorecard | 0 | 0 | 1 | 0 |
| Catalogue-Rules | 8 | 1 | 13 | 0 |
| **Total** | **254** | **26** | **328** | **34** |
