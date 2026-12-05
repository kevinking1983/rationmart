# Group d: screen inventory (shop partner pages, Console 2's own tools, the delivery app)

Read from the code on 28 Nov 2026 (sunproj main and ration-owner). Each screen lists its route and file, who can open it, the sections in order and EVERY control. Counts are page controls (the menu and top bar are counted once, under each Shell). Kinds: button (any press that acts, including dialog buttons and row actions, counted once per kind of row), link (goes to another page or opens a file), input (fields, selects, ticks, radio groups, file pickers, switches), tab (tab buttons, show chips, segmented choices). "Per row" controls repeat on every row and are counted once. Browser dialogs (confirm/prompt) are listed with their buttons.

## Partner

### Shell: the Partner area (every Partner page)
- Files: `apps/admin/src/components/shell.tsx (Gate, PARTNER_NAV, ShopPicker, SoundsButton)`
- Who: shop owner and staff (role partner); admins with "View as: B2B shop (owner)"
- Parts:
  - Left menu "RationMart Partner": (no title) Dashboard, Orders, Photo orders, Standing orders (5 Dec 2026, standing build: `standing-5dec.md`); PRODUCTS Listing and prices, Categories, Stock register; SHOP Team, Delivery partners, Hours and pauses, Alert check, Complaints charged, Shop settings
  - Menu footer: name, role, Log out
  - Top bar: Shop picker (more than one shop; admins always, highlighted), Turn on sounds / Sounds on
  - Phones: the menu becomes a row of pill links in the top bar (same 12 links)
  - Admins in the shop: View as, Receive tickets, Receive deliveries in the top bar, and a cream line "You are working in this shop with admin rights…"
  - No shop linked: a centred page "No shop linked yet" (Log out) or, for admins, "No B2B shops yet" (Back to Admin)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Menu: 12 links (Dashboard … Shop settings) | one per page | always |
| 2 | button | Log out | signs out | always |
| 3 | input | Shop (picker) | which shop the pages work on | more than one shop, or an admin |
| 4 | button | Turn on sounds | lets the browser ring for new orders | until sounds are on |
| 5 | input | View as (admins) | Admin / Store staff / Support agent / B2B shop | admin |
| 6 | button | Receive tickets: on/off (admins) |  | admin |
| 7 | button | Receive deliveries: on/off (admins) |  | admin |
| 8 | button | Back to Admin |  | admin, no B2B shops |

### Console · Partner · Dashboard  (`Partner-Dashboard.dc.html`)
- Route: `/partner/dashboard`
- Files: `apps/admin/src/app/partner/dashboard/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop"). The partner lands here after login.
- Sections, in order:
  1. Page head: shop name; open/closed line (closed by the shop says what customers see; closed by RATION says to contact RATION); order mode; who delivers; Shop settings link
  2. Needs attention: To confirm, Photo orders to bill (cream when not zero), Waiting on the customer, Being packed or delivered
  3. Sales: Orders today, Delivered today (₹), Delivered last 7 days (₹), Orders delivered 7 days (not links)
  4. Listing and stock: Products in your listing, Offered to customers, Your own price, Your own items; Offered but out of stock (red when not zero) and Low stock (5 or fewer) only when the shop keeps stock (order mode auto)
  5. Getting your shop ready: five steps with links to Listing, Team, Delivery partners
  6. Refreshes every 30 seconds

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Shop settings | opens Shop settings | page head |
| 2 | link | To confirm (tile) | opens Orders | always |
| 3 | link | Photo orders to bill (tile) | opens Photo orders | always |
| 4 | link | Waiting on the customer (tile) | opens Orders (lands on the New tab, not on Waiting for customer) | always |
| 5 | link | Being packed or delivered (tile) | opens Orders (lands on New, not To pack/deliver) | always |
| 6 | link | Products in your listing (tile) | opens Listing and prices | always |
| 7 | link | Offered to customers (tile) | opens Listing and prices | always |
| 8 | link | Your own price (tile) | opens Listing and prices | always |
| 9 | link | Your own items (tile) | opens Listing and prices | always |
| 10 | link | Offered but out of stock (tile) | opens Stock register | order mode auto |
| 11 | link | Low stock (5 or fewer) (tile) | opens Stock register | order mode auto |
| 12 | link | Listing (in the steps) | opens Listing and prices | always |
| 13 | link | Team (in the steps) | opens Team | always |
| 14 | link | Delivery partners (in the steps) | opens Delivery partners | always |

Count: 0 buttons · 14 links · 0 inputs · 0 tabs

### Console · Partner · Orders · New  (`Partner-Orders.dc.html`)
- Route: `/partner (New tab, an order to confirm)`
- Files: `apps/admin/src/app/partner/page.tsx; components/listing.tsx (ListingSearch), components/order-receiver.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. Red alert bar: n new orders to confirm, sound hint, Acknowledge (plays the alert sound until acknowledged; tab title shows the count)
  2. Tabs: New, Waiting for customer, To pack/deliver, Done (with counts)
  3. Order list: #number, status badge (not on New), red dot when not opened, total, for-someone-else tag, buyer business · items · payment · time, countdown on New
  4. Order panel head: number, status, date; receiver line (for someone else); Respond by time and countdown; customer (name, phone link, business, GSTIN), deliver to, payment; customer note
  5. Items, New order: the review form (send quantity per line, Remove/Undo, Suggest substitute with listing search, substitute quantity, note, Confirm all, Send changes, Reject with reason)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Acknowledge | stops the alert for the new orders not opened yet and goes to New | new orders not opened yet (red bar) |
| 2 | tab | New (n) | orders to confirm, soonest deadline first | always |
| 3 | tab | Waiting for customer (n) | changes sent, or waiting for online payment | always |
| 4 | tab | To pack/deliver (n) | confirmed to out for delivery | always |
| 5 | tab | Done | delivered and cancelled, latest 50 | always |
| 6 | button | Order row (per order) | opens the order on the right; opening a new one stops its alert | always |
| 7 | link | Customer phone | dials the customer (tel:) | the order has a phone |
| 8 | input | Send (quantity per line) | how many to send, 0 to ordered | always |
| 9 | button | Remove (per line) | sets the line to 0 | line not removed |
| 10 | button | Undo (per line) | back to the ordered quantity | line removed |
| 11 | button | Suggest substitute (per line) | opens the listing search under the line | always |
| 12 | input | Substitute for … (listing search) | search the shop listing; results show price and stock | Suggest substitute pressed |
| 13 | button | Search result (per product) | adds it as a substitute (out of stock disabled); an untouched line is set to remove | search typed |
| 14 | input | Substitute quantity | quantity of the substitute | a substitute added |
| 15 | button | Remove (substitute) | takes the substitute off | a substitute added |
| 16 | input | Note to the customer (optional) | sent with the confirmation or changes | always |
| 17 | button | Confirm all | confirms as ordered | enabled only with no changes |
| 18 | button | Send changes | sends reductions and substitutes for the customer to accept | enabled only with changes |
| 19 | button | Reject | opens the reason box | always |
| 20 | input | Reason for rejecting | told to the customer | Reject pressed |
| 21 | button | Reject order | rejects; the customer is told | Reject pressed |

Count: 11 buttons · 1 links · 5 inputs · 4 tabs

### Console · Partner · Orders · To pack/deliver  (`Partner-OrdersPack.dc.html`)
- Route: `/partner (To pack/deliver tab, a confirmed order)`
- Files: `apps/admin/src/app/partner/page.tsx; components/check-items.tsx (CheckItemsCard, CameraScanner)`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. Tabs and the order list as on New (status badges shown)
  2. Order panel head (as on New)
  3. Items: lines with Not available (confirmed to packing; asks how many can be sent; prepaid gets the difference back at once), changes shown (ordered n, substitute for), totals
  4. Check items card (when the shop ticked "Scan every item before an order leaves" in Hours and pauses): mode, camera, code box, count, items without a barcode, the answer, lines with n / m, insulated bag tick for cold lines, Not available (short pick), Recount
  5. Next step: one step button (locked by Check items), Delivered · cash / UPI (pay on delivery) or Delivered (paid online); with RATION riders only a note
  6. Status notes for waiting, payment, cancelled, delivered

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | tab | New (n) | orders to confirm, soonest deadline first | always |
| 2 | tab | Waiting for customer (n) | changes sent, or waiting for online payment | always |
| 3 | tab | To pack/deliver (n) | confirmed to out for delivery | always |
| 4 | tab | Done | delivered and cancelled, latest 50 | always |
| 5 | button | Order row (per order) | opens the order on the right; opening a new one stops its alert | always |
| 6 | link | Customer phone | dials the customer (tel:) | the order has a phone |
| 7 | button | Not available (per item line) | asks how many can be sent; the line comes down | confirmed, accepted or packing |
| 8 | input | Dialog: How many of … can you send? | browser prompt with the number | Not available pressed |
| 9 | button | Dialog: OK | applies it | always |
| 10 | button | Dialog: Cancel | nothing changes | always |
| 11 | tab | One scan per unit | check mode | Check items on |
| 12 | tab | Scan once, type the count | check mode with a count box | Check items on |
| 13 | button | Use the camera / Hide camera | reads barcodes with the camera | the browser can read barcodes |
| 14 | button | Close camera | closes the camera | camera open |
| 15 | input | Barcode or item code | scanner or typing, Enter checks | always |
| 16 | input | Count | units counted | count mode |
| 17 | button | Check | checks the code | always |
| 18 | input | Items without a barcode (select) | pick a loose item | the order has loose items |
| 19 | button | One unit / Set the count | checks the picked item | an item picked |
| 20 | input | Packed in the insulated bag? (per cold line) | records the bag | cold lines |
| 21 | button | Not available (per check line) | short pick with a confirm | line short, until ready |
| 22 | button | Confirm: OK / Cancel | browser confirm of the short pick | always |
| 23 | button | Recount (per check line) | resets the line | line checked |
| 24 | button | Next step (Accept order / Start packing / Mark ready / Picked up for delivery / Out for delivery) | moves the order on | shop delivers, or before ready |
| 25 | button | Delivered · cash | records cash and delivers | pay on delivery, last step |
| 26 | button | Delivered · UPI | records UPI and delivers | pay on delivery, last step |
| 27 | button | Delivered (paid online) | delivers | prepaid, last step |

Count: 15 buttons · 1 links · 5 inputs · 6 tabs

### Console · Partner · Photo orders  (`Partner-PhotoOrders.dc.html`)
- Route: `/partner/photo-orders`
- Files: `apps/admin/src/app/partner/photo-orders/page.tsx; components/photo-orders.tsx (PhotoQueue byTotal), components/listing.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop"). The same queue (without Bill by total) is Console 1 Ops > Photo orders.
- Sections, in order:
  1. Done message after a bill
  2. Queue: Call now, Waiting for a call back, Confirmed: send the bill (each with count and list items)
  3. List head: from whom, store, channel, payment, slot; tags Call to confirm: always, Received n min ago
  4. The customer's photo: zoom, rotate, AI boxes, Full size, Photo 1/2, the customer's note
  5. Suggested cart (AI first read): Read the photo, + Add a line, table Written / Product / Qty / How sure / Remove, AI suggested under changed lines, Removed with Undo, save status
  6. Call the customer: Call now, Send a message (text, Send), the message thread, How did the call go (radio), Call at, What you agreed, Save how the call went
  7. Bill: Bill from the lines / Bill by total; note, total, Send bill to customer (locked until confirmed); Bill by total: total, bill photo, note, Send bill

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Queue item (per list) | opens the list | always |
| 2 | button | Zoom in | zooms the photo | always |
| 3 | button | Zoom out | zooms out | zoomed in |
| 4 | button | Rotate | turns the photo 90° | always |
| 5 | link | Full size | opens the photo in a new tab | photo loaded |
| 6 | button | Photo 1 / Photo 2 (per photo) | switches photo | more than one photo |
| 7 | button | Read the photo (AI) | asks the AI for a first read | photo reading on, no read yet |
| 8 | button | + Add a line | adds a hand line | always |
| 9 | input | As written (hand lines) | what the list says | line added by you |
| 10 | input | Product (listing search) | search the listing | line without a product or Change pressed |
| 11 | button | Search result (per product) | picks the product | search typed |
| 12 | button | Change | search another product | line has a product |
| 13 | button | Keep …  | back to the product it had | changing |
| 14 | input | Qty (per line) | 1 to 99 | always |
| 15 | button | Remove (per line) | removes (AI lines are kept as removed) | always |
| 16 | button | Undo (per removed line) | brings it back | removed lines |
| 17 | button | Call now | logs the call and dials | always |
| 18 | button | Send a message | opens the message box | always |
| 19 | input | Message to the customer | up to 500 letters | writing |
| 20 | button | Send | sends the message to the app | writing |
| 21 | input | How did the call go? (radio: confirmed / no answer / call later / confirmed by message) | the call result | always |
| 22 | input | Call at (date and time) | when to call back | Asked to call later |
| 23 | input | What you agreed | kept with the list | always |
| 24 | button | Save how the call went | records the call | a result picked |
| 25 | tab | Bill from the lines | bill mode | shops |
| 26 | tab | Bill by total | bill mode | shops |
| 27 | input | Note to the customer (lines) | sent with the bill | always |
| 28 | button | Send bill to customer (lines) | saves the lines and sends the bill | enabled once confirmed |
| 29 | input | Bill total (₹) | the total of the shop bill | Bill by total |
| 30 | input | Photo of your bill (file) | JPG, PNG or WebP under 8 MB | Bill by total |
| 31 | input | Note to the customer (total) | sent with the bill | Bill by total |
| 32 | button | Send bill to customer (total) | sends total and photo | Bill by total, once confirmed |

Count: 18 buttons · 1 links · 11 inputs · 2 tabs

### Console · Partner · Listing and prices  (`Partner-Listing.dc.html`)
- Route: `/partner/listing`
- Files: `apps/admin/src/app/partner/listing/page.tsx; components/listing-manager.tsx (ListingManager, ListingLine, ItemEditor, BulkBar), components/prices.tsx (InlineSuggestion)`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop"). The same ListingManager is Console 1 Inventory for dark stores and godowns (other words there).
- Sections, in order:
  1. How the shop works line (keeps stock or confirms every order)
  2. Toolbar: add buttons, Clear all, Sample CSV, Download, Upload; spreadsheet help
  3. Message box after an action (with skipped rows list) and Dismiss
  4. Show chips with counts
  5. Filters: search, department, category, sub category, per page, Clear filters
  6. Bulk bar (when products are ticked): n selected, Clear, Offer, Stop offering, Remove from shop, Price mode, %, Apply price, Stock, Set stock; Select all that match
  7. Table: tick, product (your item / waiting for first stock badges), category, sub category, Offered, MRP, RATION price, your price (AI price for admins), stock, held, Save / Edit item / Hide (admin); own-item editor row
  8. Pagination; empty states ("No products match." / "Nothing in this inventory yet…")

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | + Add a RATION product | opens the catalogue add card (toggle) | always |
| 2 | button | + Add your own item | opens the own-item form (toggle) | always |
| 3 | button | + Add all n RATION products not here | adds the rest of the catalogue at RATION prices, no stock (asks first) | products missing |
| 4 | button | Use the default list | opens the default-list card (toggle) | always |
| 5 | button | Clear all | removes every product (type CLEAR) | listing not empty |
| 6 | button | Sample CSV | downloads a sample spreadsheet | always |
| 7 | button | Download (CSV) | downloads the listing | always |
| 8 | button | Upload CSV | reads a spreadsheet (file picker) and reports skipped rows | always |
| 9 | button | Dialog (add all): OK / Cancel | browser confirm | always |
| 10 | input | Dialog (clear): type CLEAR | browser prompt | always |
| 11 | button | Dialog (clear): OK / Cancel |  | always |
| 12 | button | Dismiss (message) | closes the message | after an action |
| 13 | tab | All |  | always |
| 14 | tab | Offered |  | always |
| 15 | tab | Not offered |  | always |
| 16 | tab | Offered, out of stock |  | shop keeps stock |
| 17 | tab | Your price |  | always |
| 18 | tab | RATION price |  | always |
| 19 | tab | Your own items |  | shops |
| 20 | input | Search | product name | always |
| 21 | input | Department |  | always |
| 22 | input | Category |  | always |
| 23 | input | Sub category |  | always |
| 24 | input | Per page (50, 100, 200) |  | always |
| 25 | button | Clear filters |  | a filter on |
| 26 | button | Clear (selection) |  | ticked |
| 27 | button | Offer | offers the ticked | ticked |
| 28 | button | Stop offering |  | ticked |
| 29 | button | Remove from shop | asks first; stock written off | ticked |
| 30 | button | Dialog (remove): OK / Cancel |  | always |
| 31 | input | Price mode (% below MRP / % above RATION price / Back to RATION price) |  | ticked |
| 32 | input | % (percentage) |  | not Back to RATION price |
| 33 | button | Apply price |  | ticked |
| 34 | input | Stock for every selected product |  | ticked |
| 35 | button | Set stock |  | ticked |
| 36 | button | Select all n that match |  | whole page ticked and more match |
| 37 | input | Tick every product on this page (header) |  | always |
| 38 | input | Tick (per row) |  | always |
| 39 | input | Offered (per row) | saves at once | always |
| 40 | input | Your price (per row) | empty = RATION price, not above MRP | not your own item |
| 41 | input | Stock (per row) |  | always |
| 42 | button | Save (per row) | saves price and stock | row changed |
| 43 | button | Edit item (per own item) | opens the editor row | your own item |
| 44 | button | Hide (admin) / Show (admin) | hides a shop item from customers | admins, own items |
| 45 | link | AI price: Accept / Accept as edited | sets the price as the admin | admins, a suggestion exists |
| 46 | link | AI price: Edit / Cancel | opens a price box | admins |
| 47 | input | AI price: Your price (edit box) |  | Edit pressed |
| 48 | link | AI price: Reject | nothing changes | suggestion for this store |
| 49 | input | Editor: Name |  | Edit item |
| 50 | input | Editor: Unit |  | always |
| 51 | input | Editor: MRP (₹) |  | always |
| 52 | input | Editor: Selling price (₹) |  | always |
| 53 | input | Editor: GST (0, 5, 18, 40 %) |  | always |
| 54 | input | Editor: Description |  | always |
| 55 | input | Editor: On sale |  | always |
| 56 | input | Editor: Category › sub category |  | always |
| 57 | button | Editor: Save item |  | always |
| 58 | button | Editor: Cancel |  | always |
| 59 | button | Previous |  | more than one page |
| 60 | button | Next |  | more than one page |

Count: 27 buttons · 3 links · 23 inputs · 7 tabs

### Console · Partner · Listing · add products  (`Partner-ListingAdd.dc.html`)
- Route: `/partner/listing (the add cards open)`
- Files: `components/listing-manager.tsx (AddProduct, AddNewItem), components/category-path.tsx, components/default-list-panel.tsx, components/prices.tsx (RecommendedPrice)`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. Toolbar (as on Listing) with the open card highlighted
  2. Add a product from the RATION catalogue: product search with results, stock, your price (AI price for admins), Add; MRP and RATION price line
  3. Add your own item: name, unit, MRP, selling price, department › category › sub category (with + New and name boxes), GST, opening stock, description, Add item
  4. Use the default list: Add what is missing, Fit to the list, Replace with the list (type REPLACE); own items note

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | + Add a RATION product | opens the catalogue add card (toggle) | always |
| 2 | button | + Add your own item | opens the own-item form (toggle) | always |
| 3 | button | + Add all n RATION products not here | adds the rest of the catalogue at RATION prices, no stock (asks first) | products missing |
| 4 | button | Use the default list | opens the default-list card (toggle) | always |
| 5 | button | Clear all | removes every product (type CLEAR) | listing not empty |
| 6 | button | Sample CSV | downloads a sample spreadsheet | always |
| 7 | button | Download (CSV) | downloads the listing | always |
| 8 | button | Upload CSV | reads a spreadsheet (file picker) and reports skipped rows | always |
| 9 | button | Dialog (add all): OK / Cancel | browser confirm | always |
| 10 | input | Dialog (clear): type CLEAR | browser prompt | always |
| 11 | button | Dialog (clear): OK / Cancel |  | always |
| 12 | input | Product (catalogue search) | RATION catalogue only | Add a RATION product |
| 13 | button | Search result (per product) | picks it | search typed |
| 14 | input | Stock |  | always |
| 15 | input | Your price (₹) | empty = RATION price | always |
| 16 | link | AI price: Accept / Edit / Reject | recommended price for this product (Accept sets it as the admin) | admins, a suggestion exists |
| 17 | button | Add | adds the product | a product picked |
| 18 | input | Name |  | Add your own item |
| 19 | input | Unit |  | always |
| 20 | input | MRP (₹) |  | always |
| 21 | input | Selling price (₹) |  | always |
| 22 | input | Department (with + New department) |  | always |
| 23 | input | New department / category / sub category (name) |  | + New picked |
| 24 | input | Category (with + New category) |  | always |
| 25 | input | Sub category (with + New sub category) |  | always |
| 26 | input | GST |  | always |
| 27 | input | Opening stock (this store) |  | shop keeps stock |
| 28 | input | Description (optional) |  | always |
| 29 | button | Add item | puts it on sale in the shop | always |
| 30 | button | Add n / Nothing missing | adds the list products not here | Use the default list |
| 31 | button | Fit to the list | asks first | always |
| 32 | button | Replace with the list | type REPLACE | always |
| 33 | button | Dialogs (fit, replace): OK / Cancel |  | always |
| 34 | input | Dialog (replace): type REPLACE |  | always |

Count: 17 buttons · 1 links · 16 inputs · 0 tabs

### Console · Partner · Categories  (`Partner-Categories.dc.html`)
- Route: `/partner/categories`
- Files: `apps/admin/src/app/partner/categories/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. Head with tags: n renamed, n hidden, n your own
  2. Add your own department card
  3. The tree: department › category › sub category rows with name box, level and count, badges (Your own, RATION: name, Hidden), row buttons; add-inside form under a row

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | New department (name) |  | always |
| 2 | button | Add department |  | always |
| 3 | button | ▸ / ▾ (per row) | expands or folds | row has children |
| 4 | input | Name (per row) | the shop's name for it | always |
| 5 | button | Save name (per row) |  | name changed |
| 6 | button | RATION's name (per row) | back to RATION's name | renamed RATION category |
| 7 | button | ↑ Move up (per row) |  | not first |
| 8 | button | ↓ Move down (per row) |  | not last |
| 9 | button | Hide / Show (per row) |  | always |
| 10 | button | + Inside (per row) | opens the add-inside form | department or category |
| 11 | input | New category / sub category in … (name) |  | + Inside |
| 12 | button | Add category / Add sub category |  | + Inside |
| 13 | button | Delete (per own row) | asks first | your own category |
| 14 | button | Dialog: OK / Cancel |  | always |

Count: 11 buttons · 0 links · 3 inputs · 0 tabs

### Console · Partner · Stock register  (`Partner-Stock.dc.html`)
- Route: `/partner/stock`
- Files: `apps/admin/src/app/partner/stock/page.tsx; components/stock.tsx (RecordForm, CountForm, StockHistory)`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. Product list card: search, show chips (In stock, Low, Out of stock, All), hint, table Product / Stock / Held for orders / Available / Change stock (out of stock rows tinted)
  2. Picked product (after Change stock): the product bar with Back to all products; Record goods in or out; Physical count
  3. History (all products, or the picked one): date, product, kind, change, stock after, reference (influx ID, cost, taken from), note

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Product (search) |  | list |
| 2 | tab | In stock (n) |  | always |
| 3 | tab | Low: 5 or fewer (n) |  | always |
| 4 | tab | Out of stock (n) |  | always |
| 5 | tab | All (n) |  | always |
| 6 | button | Change stock (per row) | opens the product's forms | always |
| 7 | button | Back to all products |  | a product picked |
| 8 | input | What happened (Intake / Return / Outtake / Damage) |  | picked |
| 9 | input | Quantity |  | always |
| 10 | input | Reference |  | always |
| 11 | input | Unit cost (₹) |  | intake |
| 12 | input | Batch / lot no. |  | intake |
| 13 | input | Expiry date |  | intake |
| 14 | input | Arrived cold? | Yes / No: refuse it | cold item intake |
| 15 | input | Note (record) |  | always |
| 16 | button | Record |  | always |
| 17 | input | Counted |  | picked |
| 18 | input | Note (count) |  | always |
| 19 | button | Save count |  | always |

Count: 4 buttons · 0 links · 11 inputs · 4 tabs

### Console · Partner · Team  (`Partner-Team.dc.html`)
- Route: `/partner/team`
- Files: `apps/admin/src/app/partner/team/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop"). Adding: the shop's owners only; a shop's owners are added by the company owner (Console 2 People).
- Sections, in order:
  1. Head with a link to Delivery partners
  2. Add a staff member (owners): mobile, name, Add; done / error line
  3. Your team table: name (· you), phone, role (Owner/Staff), added, Remove

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Delivery partners (in the head) | opens Delivery partners | always |
| 2 | input | Mobile number |  | owner |
| 3 | input | Name |  | owner |
| 4 | button | Add | adds staff (number already a rider/staff/support: refused) | owner |
| 5 | button | Remove (per person) | asks first | owner on staff, or admin |
| 6 | button | Dialog: OK / Cancel |  | always |

Count: 3 buttons · 1 links · 2 inputs · 0 tabs

### Console · Partner · Delivery partners  (`Partner-Delivery.dc.html`)
- Route: `/partner/delivery`
- Files: `apps/admin/src/app/partner/delivery/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop"). Adding: the shop's own people (not admins); removing: anyone here.
- Sections, in order:
  1. Add a delivery partner (not for admins): mobile, name, Add; done / error
  2. Your delivery partners table: name, phone, added, Remove

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Mobile number |  | not admin |
| 2 | input | Name |  | not admin |
| 3 | button | Add |  | not admin |
| 4 | button | Remove (per person) | asks first | always |
| 5 | button | Dialog: OK / Cancel |  | always |

Count: 3 buttons · 0 links · 2 inputs · 0 tabs

### Console · Partner · Hours and pauses  (`Partner-Hours.dc.html`)
- Route: `/partner/hours`
- Files: `apps/admin/src/app/partner/hours/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. Pause taking orders: state line (paused until / closed by you / closed by RATION / open), 30 minutes, 1 hour, The rest of the day, Open now
  2. Opening hours: opens, closes, Save hours
  3. Holidays: day, note, Add holiday, coming holidays with Remove
  4. Check items before delivery: one tick

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | 30 minutes | pauses new orders | open or paused |
| 2 | button | 1 hour |  | open or paused |
| 3 | button | The rest of the day |  | open or paused |
| 4 | button | Open now | reopens | closed by the shop |
| 5 | input | Opens at |  | always |
| 6 | input | Closes at |  | always |
| 7 | button | Save hours |  | always |
| 8 | input | Day | from today | always |
| 9 | input | Note (optional) |  | always |
| 10 | button | Add holiday |  | a day chosen |
| 11 | button | Remove (per holiday) |  | always |
| 12 | input | Scan every item before an order leaves | saves at once | always |

Count: 7 buttons · 0 links · 5 inputs · 0 tabs

### Console · Partner · Alert check  (`Partner-AlertCheck.dc.html`)
- Route: `/partner/alert-check`
- Files: `apps/admin/src/app/partner/alert-check/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. 1. Test the sound: Play / Stop: I heard it, result line
  2. 2. Phone and battery settings: four steps
  3. 3. Done: last checked (when, by whom), Alert check done

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Play the new-order alert | plays the alert | not playing |
| 2 | button | Stop: I heard it | stops it and marks it heard | playing |
| 3 | button | Alert check done | records the check | heard |

Count: 3 buttons · 0 links · 0 inputs · 0 tabs

### Console · Partner · Complaints charged  (`Partner-Clawbacks.dc.html`)
- Route: `/partner/clawbacks`
- Files: `apps/admin/src/app/partner/clawbacks/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop")
- Sections, in order:
  1. One card titled with the amount to be deducted (or "Nothing to be deducted")
  2. Each charge: order number, items, date and note, status (To be deducted / Waived by RATION / Deducted), amount
  3. Empty state

_No controls on this page (it only shows information)._

Count: 0 buttons · 0 links · 0 inputs · 0 tabs

### Console · Partner · Shop settings  (`Partner-Settings.dc.html`)
- Route: `/partner/settings`
- Files: `apps/admin/src/app/partner/settings/page.tsx`
- Who: shop owner and shop staff (role partner, members of the shop); admins working in the shop ("View as: B2B shop"). Orders, time to confirm and who delivers: admins only.
- Sections, in order:
  1. Taking orders: Open for orders (or closed by RATION), Minimum order
  2. Contact and billing: Shop phone, GSTIN (required; warning when missing)
  3. How the shop works: the rules in words (partners) or three settings (admins)
  4. Save settings with Saved / error

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Open for orders |  | not closed by RATION |
| 2 | input | Minimum order (₹) |  | always |
| 3 | input | Shop phone |  | always |
| 4 | input | GSTIN (required) | 15 characters | always |
| 5 | input | Orders (Shop confirms each order / Accepted at once) |  | admins |
| 6 | input | Time to confirm an order (hours) | 5 minutes to 24 hours | admins, confirm mode |
| 7 | input | Who delivers (The shop / RATION riders) |  | admins |
| 8 | button | Save settings |  | always |

Count: 1 buttons · 0 links · 7 inputs · 0 tabs

## Owner (Console 2)

### Shell: Console 2 (the owner's Console = Console 1 + the Owner extension)
- Files: `apps/admin/src/components/shell.tsx (ADMIN_NAV_WITH_EXTENSION), ration-owner/console/src/index.tsx (nav, accountantNav, pages, canUse)`
- Who: the company owner (admin and public.is_owner, checked by Console 2's service); the company's accountant (role accountant) sees only the Books
- Parts:
  - Left menu: the whole admin menu with two groups added before Admin: OWNER (Create or simulate, Simulations, Voided orders, Owner log, People used, Rider tabs, People and money, Push plans) and BOOKS (Months and CA pack, Sales register, GST summary, Payments and settlements, Purchases, Stock value, Rider pay, Company and payment accounts). The brand shows a gold "Owner" tag.
  - Mockups fold the long Console 1 groups (Console 33 pages, Ops 6, Buying 5, Reports 11, Admin 7, Support 4 with the Approvals badge) to one line each and keep Owner and Books open: a proposal for the 82-link menu
  - Top bar (admins): View as, Turn on sounds / Sounds on, Receive tickets, Receive deliveries, Store picker; banners: SOS, backup copy, cold-wait alerts (Console 1)
  - The accountant: menu BOOKS only (8 links), no top bar tools; "The Books are in Console 2" page when opened outside Console 2
  - Console 2's pieces inside Console 1 pages: the Owner card on an order, the Real numbers filter on the dashboard and 8 reports, the people-list reminder on the dashboard, People tools, Settings cards (mocked here as Owner · Order panel, Real numbers, People tools, Settings)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Menu: 82 links (Console 1 66 + Owner 8 + Books 8) |  | always |
| 2 | button | Log out |  | always |
| 3 | input | View as |  | always |
| 4 | button | Turn on sounds |  | until on |
| 5 | button | Receive tickets: on/off |  | always |
| 6 | button | Receive deliveries: on/off |  | always |
| 7 | input | Store (All stores / one) |  | always |
| 8 | link | Accountant menu: 8 Books links |  | accountant |

### Console 2 · Owner · Create an order  (`Owner-Create.dc.html`)
- Route: `/x/orders/new (Create)`
- Files: `ration-owner/console/src/new-order.tsx`
- Who: the company owner only (Console 2; the service checks public.is_owner). Production: Console 2 only creates orders.
- Sections, in order:
  1. Head: Create / Simulate
  2. 1. Customer and address: used before, search, results, chosen customer with Change, delivery address
  3. 2. Section and location: 10 min / 2 day / B2B, the location (serves this address, GSTIN, closed), delivery slot (2-day), GSTIN problems
  4. 3. Items: search by name or item ID, results with free stock and Add, lines with qty, price, Remove, items total
  5. 4. Payment and notes: payment, already paid (online), customer note, tip
  6. Create card: alerts, skip the shop's stock check (B2B), stock note, your note, Create order (opens the new order)
  7. Owner log link

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | tab | Create | create mode | always |
| 2 | tab | Simulate | simulate mode | always |
| 3 | button | Used before (per person, up to 8) | picks a customer Console 2 used before | no search typed |
| 4 | input | Search customers (name or phone) |  | always |
| 5 | button | Search result (per person) | picks the customer | search typed |
| 6 | button | Change (customer) | back to the search | customer chosen |
| 7 | input | Delivery address |  | customer chosen |
| 8 | input | Section (10 min / 2 day / B2B radio chips) | resets the location and items | always |
| 9 | input | Dark store / Godown / Shop | the one serving the address is chosen until you pick | always |
| 10 | input | Search products (name or item ID) |  | location chosen |
| 11 | button | Add (per product) | adds or adds one more | always |
| 12 | input | Qty (per line) |  | always |
| 13 | input | Price (per line, empty = location's) |  | always |
| 14 | button | Remove (per line) |  | always |
| 15 | input | Payment (Pay on delivery / UPI / card / net banking) |  | always |
| 16 | input | Note from the customer |  | always |
| 17 | input | Tip (₹) |  | always |
| 18 | link | Owner log |  | always |
| 19 | input | Delivery slot (First open slot / a slot) |  | 2-day, create |
| 20 | input | The customer has already paid |  | online payment |
| 21 | input | Send alerts to the customer, rider and shop | starts from Settings | always |
| 22 | input | Skip the shop's stock check |  | B2B |
| 23 | input | Your note (Console 2's record only) |  | always |
| 24 | button | Create order | places it and opens the order | ready |

Count: 6 buttons · 1 links · 15 inputs · 2 tabs

### Console 2 · Owner · Simulate an order  (`Owner-Simulate.dc.html`)
- Route: `/x/orders/new (Simulate)`
- Files: `ration-owner/console/src/new-order.tsx, simulation.tsx (SimulationProgress), books.tsx (PeopleReminder)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Head and what a simulation is
  2. 1 to 3 as on Create (no slot: the simulation picks one)
  3. 4. Payment and notes: payment, how the customer pays the rider (pay on delivery), note, tip
  4. Simulation card: delivered by (B2B), rider or shop person (online now note), speed (instant / adjustable n times / realistic), how it ends, alerts, delays, stock note, Start simulation
  5. After start: live progress with Stop, the people-list reminder, Simulate another

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | tab | Create | create mode | always |
| 2 | tab | Simulate | simulate mode | always |
| 3 | button | Used before (per person, up to 8) | picks a customer Console 2 used before | no search typed |
| 4 | input | Search customers (name or phone) |  | always |
| 5 | button | Search result (per person) | picks the customer | search typed |
| 6 | button | Change (customer) | back to the search | customer chosen |
| 7 | input | Delivery address |  | customer chosen |
| 8 | input | Section (10 min / 2 day / B2B radio chips) | resets the location and items | always |
| 9 | input | Dark store / Godown / Shop | the one serving the address is chosen until you pick | always |
| 10 | input | Search products (name or item ID) |  | location chosen |
| 11 | button | Add (per product) | adds or adds one more | always |
| 12 | input | Qty (per line) |  | always |
| 13 | input | Price (per line, empty = location's) |  | always |
| 14 | button | Remove (per line) |  | always |
| 15 | input | Payment (Pay on delivery / UPI / card / net banking) |  | always |
| 16 | input | Note from the customer |  | always |
| 17 | input | Tip (₹) |  | always |
| 18 | link | Owner log |  | always |
| 19 | input | Customer pays the rider by (Cash / UPI) |  | pay on delivery |
| 20 | input | Delivered by (RATION delivery / The shop's own people) |  | B2B |
| 21 | input | RATION rider / Shop's delivery person |  | always |
| 22 | input | Speed (Instant / Adjustable / Realistic) |  | always |
| 23 | input | Times faster | 1 to 500 | always |
| 24 | input | How it ends |  | always |
| 25 | input | Send alerts to the chosen customer and rider |  | always |
| 26 | input | Add realistic delays and surprises |  | always |
| 27 | button | Start simulation |  | ready |
| 28 | link | Order #n (progress) | opens the order | started |
| 29 | button | Stop (simulation) | asks first | running |
| 30 | button | Dialog: OK / Cancel |  | always |
| 31 | button | Download the list of company people |  | new people used |
| 32 | button | Simulate another |  | started |

Count: 10 buttons · 2 links · 18 inputs · 2 tabs

### Console 2 · Owner · Simulations  (`Owner-Simulations.dc.html`)
- Route: `/x/simulations`
- Files: `ration-owner/console/src/pages.tsx (SimulationsPage), simulation.tsx`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Head with Simulate an order
  2. Running now: each running simulation's live progress with Stop
  3. Void the simulated orders (test system): count, Void all simulated orders
  4. Simulated orders table: order (link while live), section, status, total, when, voided / gone / from before Console 2
  5. Earlier simulations: started, order, ending, speed, result

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Simulate an order | opens Create or simulate | always |
| 2 | link | Order #n (running) |  | running |
| 3 | button | Stop (per running simulation) | asks first | running |
| 4 | button | Dialog: OK / Cancel (stop) |  | always |
| 5 | button | Void all simulated orders | asks first | test system, none running |
| 6 | button | Dialog: OK / Cancel (void all) |  | always |
| 7 | link | Order (per simulated order) | opens the order | still live |
| 8 | link | Order (per earlier simulation) |  | has an order |

Count: 4 buttons · 4 links · 0 inputs · 0 tabs

### Console 2 · Owner · Voided orders  (`Owner-Voided.dc.html`)
- Route: `/x/orders/voided`
- Files: `ration-owner/console/src/pages.tsx (VoidedOrdersPage)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Tabs: Orders (n), Simulated orders (n)
  2. Note on stock
  3. Table: order, status then, total, placed, voided (before Console 2), by, reason, Bring back
  4. Owner log link

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | tab | Orders (n) |  | always |
| 2 | tab | Simulated orders (n) |  | always |
| 3 | button | Bring back (per order) | asks first; returns it everywhere | test system |
| 4 | button | Dialog: OK / Cancel |  | always |
| 5 | link | Owner log |  | always |

Count: 2 buttons · 1 links · 0 inputs · 2 tabs

### Console 2 · Owner · Owner log  (`Owner-Log.dc.html`)
- Route: `/x/log (and /x/log?view=real)`
- Files: `ration-owner/console/src/pages.tsx (OwnerLogPage, RealChangeRow), log-entry.tsx`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Head with Show (kind of action)
  2. Tabs: Every action, Real orders changed
  3. Entries: action, order link, person, by whom, when; changed fields from → to; flags; stock lines and raises; ticket; note; error; tags (from before Console 2, not applied, confirmed after a restart)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Show (kind of action, 13) |  | Every action |
| 2 | tab | Every action |  | always |
| 3 | tab | Real orders changed |  | always |
| 4 | link | Order #n (per entry) | opens the order | entry has a live order |

Count: 0 buttons · 1 links · 1 inputs · 2 tabs

### Console 2 · Owner · People used  (`Owner-PeopleUsed.dc.html`)
- Route: `/x/participants`
- Files: `ration-owner/console/src/pages.tsx (ParticipantsPage), books.tsx (PeopleReminder)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. What the private list is
  2. The reminder with Download the list of company people (always shown here)
  3. Customers, Delivery partners, Stores: name, first used, last used, times, last action

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Download the list of company people | downloads it and resets the reminder | always |

Count: 1 buttons · 0 links · 0 inputs · 0 tabs

### Console 2 · Owner · Rider tabs  (`Owner-RiderTabs.dc.html`)
- Route: `/x/tabs`
- Files: `ration-owner/console/src/pages.tsx (RiderTabsPage)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Stats: Earned from Console 2's orders, Pending
  2. Riders table: rider, earned (amount · count), pending, Show orders / Close
  3. Open rider: order, how it came (Created here / Simulated / Pushed), when, status (Earned / Pending / Not counted, struck through), km, pay, tip, total

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Show orders / Close (per rider) | opens the rider's lines | always |
| 2 | link | Order number (per line) | opens the order | rider open |

Count: 1 buttons · 1 links · 0 inputs · 0 tabs

### Console 2 · Owner · People and money  (`Owner-Money.dc.html`)
- Route: `/x/money`
- Files: `ration-owner/console/src/money.tsx (MoneyPage, WriteOff)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Overall: n orders and the six kinds, open, written off; Write off everything open
  2. The write-off note (opens from any Write off)
  3. Per push: Created in Console 2, Simulated, Push #n with Write off each
  4. People involved: person (roles, orders, how they came), sums, Show/Close and Write off; open person: each item (what, order, how it came, when, amount, written off when/by/note) with Write off

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Write off everything open | opens the note | something open |
| 2 | input | Note (why) |  | writing off |
| 3 | button | Write off ₹n | records the write-off | a note typed |
| 4 | button | Cancel (write-off) |  | writing off |
| 5 | button | Write off (per push) |  | push has open money |
| 6 | button | Show / Close (per person) |  | always |
| 7 | button | Write off (per person) |  | person has open money |
| 8 | link | Order (per item) | opens the order | person open |
| 9 | button | Write off (per item) |  | item open |

Count: 7 buttons · 1 links · 1 inputs · 0 tabs

### Console 2 · Owner · Push plans  (`Owner-PushPlans.dc.html`)
- Route: `/x/push-plans`
- Files: `ration-owner/console/src/money.tsx (PushPlansPage, PushNow, SwitchLines, PushRunView, PushReceipt)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Busy line (the PC runs another push or restore)
  2. One card per plan: title (push number and frame), Approve this plan / Approved by / Pushed; stores, orders fitted, deliveries made, when made; orders that could not be fitted; orders table; deliveries the push makes
  3. Push now box (approved plan of the next push): Push now; the confirmation list with Yes, push now / Cancel; the running view (steps, output); a failed run (message, what was switched, What the push said, Try Push now again); the receipt

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Approve this plan (per plan) |  | not approved |
| 2 | button | Push now / Try Push now again | opens the confirmation | approved, the next push, PC not busy |
| 3 | button | Yes, push now | starts the push on the PC | confirming |
| 4 | button | Cancel (confirmation) |  | confirming |
| 5 | button | What the push said (details) | opens the output | failed run |

Count: 5 buttons · 0 links · 0 inputs · 0 tabs

### Console 2 · Books · Months and CA pack  (`Owner-Books.dc.html`)
- Route: `/x/books`
- Files: `ration-owner/console/src/books.tsx (BooksHomePage)`
- Who: the company owner, and the company's accountant (role accountant: read and download only). The accountant's menu is BOOKS only (Months and CA pack and the 7 books).
- Sections, in order:
  1. Links to the 7 books
  2. Done / error line
  3. Months: month (under way), filed (when, by whom, note) or Not filed, Download CA pack, Mark filed / Open again
  4. Filing log
  5. What filing means

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Book links (7) | Sales register … Company and payment accounts | always |
| 2 | button | Download CA pack (per month) | a zip of every book | always |
| 3 | button | Mark filed (per month) | asks for a note | not filed, not the current month |
| 4 | button | Open again (per month) | asks why | filed, owner |
| 5 | input | Dialog: note / why |  | always |
| 6 | button | Dialog: OK / Cancel |  | always |

Count: 4 buttons · 1 links · 1 inputs · 0 tabs

### Console 2 · Books · one book (Sales register)  (`Owner-Book.dc.html`)
- Route: `/x/books/sales (gst, payments, purchases, stock, riders)`
- Files: `ration-owner/console/src/books.tsx (BookPage)`
- Who: the company owner, and the company's accountant (role accountant: read and download only)
- Sections, in order:
  1. Head with Books link; Month, Location, Download Excel
  2. Filed month notice
  3. Notes on the book
  4. Sheet tabs with row counts
  5. The sheet (first 500 rows)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Books (crumb) | back to the months | always |
| 2 | input | Month (filed months marked) |  | always |
| 3 | input | Location (All locations / one) |  | not Company |
| 4 | button | Download Excel |  | always |
| 5 | tab | Sheet tabs (per sheet, e.g. Invoices, Credit notes, By day, By location) |  | always |

Count: 1 buttons · 1 links · 2 inputs · 1 tabs

### Console 2 · Books · Company and payment accounts  (`Owner-BooksCompany.dc.html`)
- Route: `/x/books/company`
- Files: `ration-owner/console/src/books.tsx (BooksCompany); apps/admin/src/components/company.tsx (CompanyPanel, the Console 1 Company page)`
- Who: the company owner, and the company's accountant (role accountant: read and download only) (read only)
- Sections, in order:
  1. Head with Books link and Download Excel
  2. Company and contacts (12 lines; Edit)
  3. Brand and licences: trademark, FSSAI applied for
  4. Registrations (Add, Correct or end, the form)
  5. FSSAI licence of each location (Edit per location)
  6. Payment accounts (Add, End today, the form)
  7. Changes

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Books (crumb) |  | always |
| 2 | button | Download Excel |  | always |
| 3 | button | Edit (company and contacts) | turns the lines into fields | owner |
| 4 | input | Company fields (12: legal name … grievance officer's phone) |  | editing |
| 5 | button | Save / Cancel (company) |  | editing |
| 6 | input | Trademark (Not applied for / Applied for / Registered) | saves at once | owner |
| 7 | input | The company's FSSAI licence is applied for | saves at once | owner |
| 8 | button | Add (registration) | opens the form | owner |
| 9 | button | Correct or end (per registration) |  | owner |
| 10 | input | Kind |  | form |
| 11 | input | Number |  | form |
| 12 | input | From |  | form |
| 13 | input | Until / Expires on |  | form |
| 14 | input | Note (optional) |  | form |
| 15 | button | Add or Save / Cancel (registration) |  | form |
| 16 | button | Edit (per location FSSAI) |  | owner |
| 17 | input | FSSAI licence number |  | editing |
| 18 | input | Expires on |  | editing |
| 19 | button | Save / Cancel (FSSAI) |  | editing |
| 20 | button | Add (payment account) |  | owner |
| 21 | input | Gateway |  | form |
| 22 | input | Merchant ID |  | form |
| 23 | input | Mode (test / live) |  | form |
| 24 | input | From (payment account) |  | form |
| 25 | button | Add / Cancel (payment account) |  | form |
| 26 | button | End today (current account) | asks first | owner |
| 27 | button | Dialog: OK / Cancel |  | always |

Count: 12 buttons · 1 links · 14 inputs · 0 tabs

### Console 2 · on an order: the Owner card  (`Owner-OrderPanel.dc.html`)
- Route: `/orders/[id] (Console 1 order page, right column, after the door and retrip cards)`
- Files: `ration-owner/console/src/order.tsx (OrderPanel, VoidOrderButton), money.tsx (OrderCount), simulation.tsx, log-entry.tsx`
- Who: the company owner only (Console 2; the service checks public.is_owner); never the accountant
- Sections, in order:
  1. Owner card: the order's hidden count; tags (Created in Console 2 / Simulated / Pushed); Edit anything on this order; Void order (reason, Void, Keep it); production note; stock added back; the rider-tab line with Rider tabs link; people-list reminder; only-you note
  2. Ride simulation (a simulated order): live progress with Stop
  3. Console 2's record: the order's log entries

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Edit anything on this order | opens /x/orders/edit/<id> | test system |
| 2 | button | Void order | opens the void box | test system |
| 3 | input | Reason |  | voiding |
| 4 | button | Void | voids and opens Voided orders | voiding |
| 5 | button | Keep it |  | voiding |
| 6 | link | Rider tabs |  | on a rider's tab |
| 7 | button | Download the list of company people |  | created or simulated, new people used |
| 8 | link | Order #n (ride simulation) |  | simulated |
| 9 | button | Stop (ride simulation) | asks first | running |
| 10 | button | Dialog: OK / Cancel |  | always |

Count: 6 buttons · 3 links · 1 inputs · 0 tabs

### Console 2 · Edit an order  (`Owner-EditOrder.dc.html`)
- Route: `/x/orders/edit/<order id>`
- Files: `ration-owner/console/src/order.tsx (EditOrderPage, EditOrderPanel)`
- Who: the company owner only (Console 2; the service checks public.is_owner), test system only (production: "Orders cannot be edited here.")
- Sections, in order:
  1. Head: Owner › Order #n link, title, status tag, Back to the order
  2. Status, location, rider / delivery person, delivery address
  3. Items: lines (qty, price, Remove), add an item by name or item ID
  4. Money: delivery fee, handling fee, tip, discount, total, payment method, payment status
  5. Times: placed, promised, delivered, cancelled, slot start and end; customer note; cancellation reason
  6. Timeline: each event's time and note
  7. Tell the customer and rider (orders in progress), notes, your note, Save changes, Cancel

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | link | Order #n (crumb) |  | always |
| 2 | link | Back to the order |  | always |
| 3 | input | Status (12 statuses) |  | always |
| 4 | input | Location |  | always |
| 5 | input | Rider / delivery person (Nobody / riders / shop people) |  | always |
| 6 | input | Delivery address (keep / another saved one) |  | always |
| 7 | input | Qty (per item) |  | always |
| 8 | input | Price (per item) |  | always |
| 9 | button | Remove (per item) |  | more than one item |
| 10 | input | Add an item (name or item ID) |  | always |
| 11 | button | Search result (per product) | adds the line | search typed |
| 12 | input | Delivery fee (₹) |  | always |
| 13 | input | Handling fee (₹) |  | always |
| 14 | input | Tip (₹) |  | always |
| 15 | input | Discount (₹) |  | always |
| 16 | input | Total (₹) |  | always |
| 17 | input | Payment method |  | always |
| 18 | input | Payment status (Leave / Mark paid / Mark unpaid) |  | always |
| 19 | input | Placed at |  | always |
| 20 | input | Promised by |  | always |
| 21 | input | Delivered at |  | always |
| 22 | input | Cancelled at |  | always |
| 23 | input | Slot starts |  | always |
| 24 | input | Slot ends |  | always |
| 25 | input | Customer note |  | always |
| 26 | input | Cancellation reason |  | always |
| 27 | input | Timeline time (per event) |  | always |
| 28 | input | Timeline note (per event) |  | always |
| 29 | input | Tell the customer and rider when I change the status or rider |  | order in progress |
| 30 | input | Your note (Console 2's record only) |  | always |
| 31 | button | Save changes | saves and opens the order | always |
| 32 | link | Cancel | back to the order | always |

Count: 3 buttons · 3 links · 26 inputs · 0 tabs

### Console 2 · Real numbers filter (dashboard and reports)  (`Owner-RealNumbers.dc.html`)
- Route: `/ (and /control-room, /reports/margin, /reports/usage, /reports/payments, /reports/forecast, /buying/suggestions, /orders/failed, /inventory/registers)`
- Files: `ration-owner/console/src/stats.tsx (StatsFilter, useStatsSource), books.tsx (HomeBanner)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Beside the page title: the Real numbers button (gold when on, says what is left out); its panel
  2. Dashboard only: the people-list reminder above the tiles
  3. The page's numbers come from Console 2's service while the filter is on (kept in this browser, for every report)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Real numbers / Real numbers: … left out | opens the panel | always |
| 2 | input | Leave out orders created in Console 2 (n) |  | panel open |
| 3 | input | Leave out simulated orders (n) |  | panel open |
| 4 | input | Orders pushed from the test system (Keep them in / Leave them out / Show only them) |  | panel open |
| 5 | link | see them with their before and after values | opens Owner log, Real orders changed | real orders were changed |
| 6 | button | Show everything | clears the filter | filter on |
| 7 | button | Close |  | panel open |
| 8 | button | Download the list of company people |  | dashboard, new people used |

Count: 4 buttons · 1 links · 3 inputs · 0 tabs

### Console 2 · People: the owner's tools  (`Owner-PeopleTools.dc.html`)
- Route: `/people (Console 1 People page: above the list and a last column)`
- Files: `ration-owner/console/src/people.tsx (PeopleTools, AboveList, AddPerson, PersonTools)`
- Who: the company owner only (Console 2; the service checks public.is_owner); the database refuses role changes from anyone else
- Sections, in order:
  1. Company owner card
  2. Add person: mobile, name, role, retailer or location, at the shop, Add person; how they log in; done / error
  3. On each row: location chips with × (store staff), role, Remove

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Mobile number |  | always |
| 2 | input | Name |  | always |
| 3 | input | Role (7) |  | always |
| 4 | input | Retailer / Location |  | partner / store staff |
| 5 | input | At the shop (Staff / Owner) |  | partner |
| 6 | button | Add person |  | always |
| 7 | button | × (per location chip) | takes them off that location (asks first) | store staff |
| 8 | input | Role (per person) | changes at once | not partners |
| 9 | button | Remove (per person) | asks first | not yourself |
| 10 | button | Dialogs: OK / Cancel |  | always |

Count: 4 buttons · 0 links · 6 inputs · 0 tabs

### Console 2 · Settings: the owner's cards  (`Owner-Settings.dc.html`)
- Route: `/settings (after the Console's own cards)`
- Files: `ration-owner/console/src/settings.tsx (SettingsCards)`
- Who: the company owner only (Console 2; the service checks public.is_owner)
- Sections, in order:
  1. Creating orders (Console 2): 2 options
  2. Editing orders (test system): 1 option
  3. Voiding orders (test system): nothing to set
  4. Simulations: 2 options, speed for 10-minute orders, speed for 2-day and B2B, how many times faster

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Send alerts to the customer, rider and shop | saves at once | always |
| 2 | input | Skip the shop's stock check |  | always |
| 3 | input | Tell the customer and rider when I change the status or rider |  | test system |
| 4 | input | Send alerts to the chosen customer and rider |  | always |
| 5 | input | Add realistic delays and surprises |  | always |
| 6 | input | Speed for 10-minute orders |  | always |
| 7 | input | Speed for 2-day and B2B orders |  | always |
| 8 | input | How many times faster | saves when you leave the box | always |

Count: 0 buttons · 0 links · 8 inputs · 0 tabs

## Delivery app

### Shell: the delivery app (RationMart Delivery)
- Files: `apps/rider/src/app/_layout.tsx, (tabs)/_layout.tsx, components/OfferAlert.tsx, NetworkBar.tsx, AppUpdate.tsx, PermissionPrompt.tsx`
- Who: delivery partners: RATION riders (role rider) and a shop's own delivery partners; a signed-in non-rider sees Not a partner
- Parts:
  - Bottom tab bar on the tab screens: Deliveries, Route, Available, History, My tab, Account
  - App-wide, over any screen (mocked on Rider · Alerts): New order for you (full screen, countdown), the network bar (offline red / slow gold), update notices (never during a delivery), Please update (blocks the app), the permission sheet before Android asks
  - Pull down to refresh on every list screen

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | tab | Tab bar: 6 tabs |  | tab screens |
| 2 | button | Accept order / Check if it is still yours |  | an offer |
| 3 | button | Decline (offer) |  | an offer |
| 4 | button | Update notice: Not now |  | always |
| 5 | button | Update notice: Restart now / Update |  | always |
| 6 | button | Please update: Update |  | required update |
| 7 | button | Permission sheet: Allow / Open settings |  | always |
| 8 | button | Permission sheet: Not now |  | always |

### Delivery app · Login  (`Rider-Login.dc.html`)
- Route: `(auth)/index`
- Files: `apps/rider/src/app/(auth)/index.tsx`
- Who: anyone signed out (only registered partner numbers get a code)
- Sections, in order:
  1. Dark green hero: FOR DELIVERY PARTNERS, RationMart Delivery, what you earn
  2. Sheet: Partner login, Mobile number (+91), error line, Continue, I already have a code, terms and privacy links

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Mobile number | 10 digits, +91 shown | always |
| 2 | button | Continue | sends the code (human check), opens Enter the code | always |
| 3 | button | I already have a code | opens Enter the code without sending a new one | always |
| 4 | link | terms of use | opens Terms | always |
| 5 | link | privacy notice for delivery partners | opens Privacy notice | always |

Count: 2 buttons · 2 links · 1 inputs · 0 tabs

### Delivery app · Enter the code  (`Rider-Otp.dc.html`)
- Route: `(auth)/otp`
- Files: `apps/rider/src/app/(auth)/otp.tsx`
- Who: signed out, after Continue
- Sections, in order:
  1. ‹ Change number
  2. Enter the code, sent to the number
  3. Six boxes (one hidden field: typing, paste and SMS autofill)
  4. Error / notice
  5. Verify
  6. Resend code (30 s countdown)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | ‹ Change number | back to the number | always |
| 2 | input | 6-digit code | checks itself at 6 digits | always |
| 3 | button | Verify |  | 6 digits |
| 4 | button | Resend code | a new code | after 30 s |

Count: 3 buttons · 0 links · 1 inputs · 0 tabs

### Delivery app · Deliveries  (`Rider-Deliveries.dc.html`)
- Route: `(tabs)/index`
- Files: `apps/rider/src/app/(tabs)/index.tsx; components/PhoneChecks.tsx, CashCard.tsx, TodayCard.tsx, OrderTile.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider)
- Sections, in order:
  1. Top bar: Hello, name; You are online / offline (Going online…); keep-the-app-open line; the online switch; problem card (location consent, blocked, other)
  2. Phone checks: Notifications are off; Turn off fake-location apps; Get orders with the phone locked (battery)
  2a. Cash (cash build, 0171; only when there is something): “You are paused from new orders” (when an admin paused them: when, the reason, cash held and the limit, orders already with them carry on, talk to the admin); “Confirm your cash handovers”: each handover the store recorded (amount, store, when, received by) with Yes, that's right / Not right (amount handed over, At the store switch, note, Send to the admin, Back)
  3. Today: Delivered today, Tips today, Collected today
  4. Next stop and Cash today (fixed sentences, no AI; read aloud)
  5. Your deliveries (n in hand): order tiles (number, collect or prepaid, status, for-someone-else tag, address, items, tip, time)
  6. Empty, offline and error states

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | input | Online switch | online (location notice first) / offline (refused while holding orders: a popup says why) | always |
| 2 | button | Read and continue / Open Settings / Try again | by the problem | going online failed |
| 3 | button | Turn on notifications |  | notifications off |
| 4 | button | Open battery settings |  | Android, online, not done |
| 5 | button | Done (battery) |  | Android, online |
| 6 | button | Next stop row | opens that order | a next stop |
| 7 | button | Read aloud (next stop) | speaks it | the phone can speak |
| 8 | button | Read aloud (cash today) |  | the phone can speak |
| 9 | button | Order tile (per delivery) | opens the order | always |
| 10 | button | Go online |  | offline, nothing in hand |
| 11 | button | Try again |  | load error |
| 12 | button | Yes, that's right (per handover) | confirms the store's amount and store | a handover to confirm |
| 13 | button | Not right (per handover) | opens the amount, store and note | a handover to confirm |
| 14 | input | Amount you handed over (₹) |  | Not right open |
| 15 | input | At the store switch |  | Not right open |
| 16 | input | Note (optional) |  | Not right open |
| 17 | button | Send to the admin | shows as "Doesn't match" for an admin; nothing changes by itself | Not right open |
| 18 | button | Back |  | Not right open |

Count: 14 buttons · 0 links · 4 inputs · 0 tabs

### Delivery app · Route  (`Rider-Route.dc.html`)
- Route: `(tabs)/route`
- Files: `apps/rider/src/app/(tabs)/route.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider) (2-day orders)
- Sections, in order:
  1. Top bar: Route, 2-day deliveries, n stops
  2. Your shifts: slot, godown, pick-up time, stops and first arrival (or "stops come the evening before")
  3. One card per slot and godown: slot, stops, collect in all, planned; Open whole route in Google Maps; each stop (number, name, collect/prepaid, address, order, status, arrival) with Navigate and Open order
  4. Empty and error

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Open whole route in Google Maps (per slot) |  | a route |
| 2 | button | Navigate (per stop) | opens maps | always |
| 3 | link | Open order (per stop) | opens the order | always |
| 4 | button | Try again |  | load error |

Count: 3 buttons · 1 links · 0 inputs · 0 tabs

### Delivery app · Available  (`Rider-Available.dc.html`)
- Route: `(tabs)/pool`
- Files: `apps/rider/src/app/(tabs)/pool.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider)
- Sections, in order:
  1. Top bar: Available for pickup, why the list is what it is, n orders waiting
  2. Error card; “You are paused from new orders” (cash build, 0171: an admin paused them for cash above the limit; the reason; talk to the admin), with no orders offered
  3. Each order: pick up from (kind), distance, store, drop distance, pincode, time, order, items, tip, collect or prepaid; Accept delivery (no customer details)
  4. Farther orders count; empty; error

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Accept delivery (per order) | takes it and opens the order | online |
| 2 | button | Try again |  | load error |

Count: 2 buttons · 0 links · 0 inputs · 0 tabs

### Delivery app · History  (`Rider-History.dc.html`)
- Route: `(tabs)/history`
- Files: `apps/rider/src/app/(tabs)/history.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider)
- Sections, in order:
  1. Top bar: History, pay and deliveries in the period
  2. Period chips: Today, 7 days, 30 days, 90 days
  3. Totals: deliveries, distance, pay; tips and not-delivered note
  4. Totals per day or per week (not for Today)
  5. Deliveries: order · store, delivered or not at the door, when, items, km, pay, tip

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | tab | Today |  | always |
| 2 | tab | 7 days |  | always |
| 3 | tab | 30 days |  | always |
| 4 | tab | 90 days |  | always |
| 5 | tab | Per day |  | not Today |
| 6 | tab | Per week |  | not Today |
| 7 | button | Try again |  | load error |

Count: 1 buttons · 0 links · 0 inputs · 6 tabs

### Delivery app · My tab  (`Rider-MyTab.dc.html`)
- Route: `(tabs)/tab`
- Files: `apps/rider/src/app/(tabs)/tab.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider) (RATION riders; shop partners see a note)
- Sections, in order:
  1. Top bar: My tab, owed to you
  2. RationMart owes you: balance, earned, tips, bonus, deductions, paid; pending
  3. Rates for the vehicle and how pay works
  4. Deliveries (last 30 days): order, pending, when, km, drop + km pay, minimum, tip, amount
  5. Payments: kind, method, day, note, amount

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Try again |  | load error |

Count: 1 buttons · 0 links · 0 inputs · 0 tabs

### Delivery app · Account  (`Rider-Account.dc.html`)
- Route: `(tabs)/account`
- Files: `apps/rider/src/app/(tabs)/account.tsx; components/RiderHelp.tsx, CompanyDetails.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider)
- Sections, in order:
  1. Top bar: name, Delivery partner, phone, rating
  2. Lifetime deliveries, cash today, rating line
  3. Try again when the numbers did not load
  4. Need help?: Call store, Call support, Emergency: hold to call (alerts the admins with the location and dials 112)
  5. Settings list: Battery settings, Privacy notice, Terms of use, Delete my account, Log out (asks first; refused while holding deliveries)
  6. How pay works
  7. Company details (Console > Company)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Could not load your numbers. Try again |  | load error |
| 2 | button | Call store |  | store number known |
| 3 | button | Call support |  | support number known |
| 4 | button | Emergency: hold to call | a tap explains; holding alerts the admins and dials the emergency number | always |
| 5 | button | Battery settings (orders with the phone locked) | opens Android's battery list | always |
| 6 | link | Privacy notice for delivery partners |  | always |
| 7 | link | Terms of use |  | always |
| 8 | link | Delete my account | opens Delete my account | always |
| 9 | button | Log out | asks first | always |
| 10 | button | Dialog: Cancel / Log out |  | always |

Count: 7 buttons · 3 links · 0 inputs · 0 tabs

### Delivery app · A delivery (pay on delivery, at the door)  (`Rider-Order.dc.html`)
- Route: `order/[id] (out for delivery, pay on delivery)`
- Files: `apps/rider/src/app/order/[id].tsx; components/DoorCard.tsx, RiderAssistant.tsx (NotAnswering), ReportAi.tsx, ProblemCard.tsx, RiderHelp.tsx, MapOrFallback.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider) (the order's rider)
- Sections, in order:
  1. Top bar: back, status and time, Order #n, distance and minutes to the customer (to the store before pickup)
  2. Cold items banner
  3. Hand to: name, masked phone, Call
  4. Deliver to: address, landmark, customer note, notes from the store, Navigate
  5. Payment and items: collect or prepaid, item lines, tip
  6. At the door: Arrived; after arriving: when and how far, Call customer (n of m), when Customer not answering opens, note, Customer not answering, Customer refused
  7. How did they pay? Cash / UPI (pay on delivery)
  8. Away from the pin / Delivery code
  9. Assistant (AI): command, mic, Next stop, Cash today, Not answering, the confirm card (AI tag, Report), the not-answering script panel
  10. Map (or distance fallback)
  11. Pick up from (after pickup): store, Open in maps
  12. Report a problem (after pickup)
  13. Need help?
  14. Bottom bar: the one next step (Delivered · ₹n by cash), done or error line
- AI: Assistant: "AI read this. Check before you confirm." with Report; nothing changes until the rider taps Yes / Cash / UPI (the app's own step, logged as the rider). Next stop and Cash today are fixed sentences, not AI.

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | ‹ Back |  | always |
| 2 | button | Call <first name> | logs the call at the door, then dials | a phone |
| 3 | button | Navigate (customer) | opens maps | always |
| 4 | button | Arrived | records arrival within the pin radius | out for delivery, not arrived |
| 5 | button | Call customer (n of m) | logged, then dials | arrived |
| 6 | input | Note for support (door) |  | arrived |
| 7 | button | Customer not answering | asks first; opens a support ticket | after the wait and the calls |
| 8 | button | Customer refused | asks first; opens a ticket | arrived |
| 9 | button | Dialogs (door): Keep trying / Yes, not answering; Cancel / Yes, refused |  | always |
| 10 | input | How did they pay? (Cash / UPI) |  | pay on delivery, last step |
| 11 | input | Why here? | reason when away from the pin | away |
| 12 | input | Delivery code | 4 digits | code needed |
| 13 | input | Assistant: command | say or type | assistant on |
| 14 | button | Assistant: mic (speak / stop listening) |  | the phone can listen |
| 15 | button | Assistant: Next stop | speaks it | always |
| 16 | button | Assistant: Cash today |  | always |
| 17 | button | Assistant: Not answering | opens the script panel | picked up or out for delivery |
| 18 | link | Assistant: Report (AI) | opens the report box | the AI read it |
| 19 | input | Report: reason (5 chips) |  | Report |
| 20 | input | Report: Tell us more |  | Report |
| 21 | button | Report: Send report |  | Report |
| 22 | button | Report: Cancel |  | Report |
| 23 | button | Assistant: Yes / Cash / UPI | runs the step as the rider | a card |
| 24 | button | Assistant: No / Not yet | nothing changes | a card |
| 25 | button | Not answering: Close × |  | panel open |
| 26 | button | Not answering: Call (n) |  | always |
| 27 | button | Not answering: Message (SMS) |  | always |
| 28 | button | Not answering: WhatsApp |  | always |
| 29 | button | Not answering: Read the script aloud |  | always |
| 30 | input | Not answering: Note for support |  | always |
| 31 | button | Ask support (failed delivery) | opens a ticket | always |
| 32 | button | Open in maps (store) |  | after pickup |
| 33 | button | Report a problem | opens the choices | picked up or out for delivery |
| 34 | input | What happened? (7 choices) |  | opened |
| 35 | input | Note for support (problem) | needed for Something else | opened |
| 36 | button | Send to support |  | a choice |
| 37 | button | Cancel (problem) |  | opened |
| 38 | button | Call store |  | open order |
| 39 | button | Call support |  | open order |
| 40 | button | Emergency: hold to call |  | open order |
| 41 | button | Delivered · ₹n by cash/UPI (bottom) | asks first, then completes | out for delivery |
| 42 | button | Dialog: Not yet / Yes, delivered |  | always |
| 43 | button | Try again / Back to deliveries |  | load error / not yours |

Count: 32 buttons · 1 links · 10 inputs · 0 tabs

### Delivery app · A delivery for someone else (ready at the store)  (`Rider-OrderOther.dc.html`)
- Route: `order/[id] (for someone else, ready for pickup, prepaid)`
- Files: `apps/rider/src/app/order/[id].tsx (for_whom, forOthersApi contacts)`
- Who: delivery partners: RATION riders and shop delivery partners (role rider) (the order's rider)
- Sections, in order:
  1. Top bar: back, Ready · by time, Order #n, distance to the store
  2. Gold banner: For someone else, hand it to the receiver
  3. Pick up from (first, before pickup): store, Ready note, Navigate to the dark store
  4. Hand to: receiver (masked), Call Ravi; Ordered by Lakshmi, Call Lakshmi (only if the receiver does not pick up; logged)
  5. Deliver to: address, location shared by the receiver, note, Navigate (outline before pickup)
  6. Payment and items
  7. Delivery code hint naming the orderer
  8. Assistant (when on)
  9. Map
  10. Need help?
  11. Decline delivery (before pickup)
  12. Bottom bar: Picked up from store (asks first)

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | ‹ Back |  | always |
| 2 | button | Navigate to the dark store | opens maps to the store | before pickup |
| 3 | button | Call Ravi (receiver) | logged at the door, then dials | always |
| 4 | button | Call Lakshmi (who ordered) | logged with a note, then dials | for someone else, open |
| 5 | button | Navigate (customer) |  | always |
| 6 | input | Delivery code |  | needed, last step |
| 7 | button | Call store |  | always |
| 8 | button | Call support |  | always |
| 9 | button | Emergency: hold to call |  | always |
| 10 | button | Decline delivery | asks: Keep it / Vehicle problem / Other reason | accepted, packing, ready |
| 11 | button | Dialog: Keep it / Vehicle problem / Other reason |  | always |
| 12 | button | Picked up from store (bottom) | asks first | ready |
| 13 | button | Dialog: Not yet / Yes, picked up |  | always |

Count: 12 buttons · 0 links · 1 inputs · 0 tabs

### Delivery app · Privacy notice and terms  (`Rider-Legal.dc.html`)
- Route: `legal?page=privacy|terms`
- Files: `apps/rider/src/app/legal.tsx; lib/legal.ts`
- Who: anyone (also before login)
- Sections, in order:
  1. Top bar: back, Last updated, title
  2. Draft note
  3. Sections (heading and paragraphs), with the grievance officer from the Company page

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | ‹ Back |  | always |

Count: 1 buttons · 0 links · 0 inputs · 0 tabs

### Delivery app · Location notice  (`Rider-LocationNotice.dc.html`)
- Route: `location-notice`
- Files: `apps/rider/src/app/location-notice.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider), before going online the first time
- Sections, in order:
  1. Icon, title, the background-location sentence (Google Play's prominent disclosure)
  2. Used even when the app is closed
  3. Four points: tracking, the door checks, when it runs, who sees it
  4. What the phone asks next
  5. Agree and continue (records consent, goes online), Not now, Read the privacy notice

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Agree and continue | records consent and goes online | always |
| 2 | button | Not now | back, nothing asked | always |
| 3 | link | Read the privacy notice |  | always |

Count: 2 buttons · 1 links · 0 inputs · 0 tabs

### Delivery app · Delete my account  (`Rider-DeleteAccount.dc.html`)
- Route: `delete-account`
- Files: `apps/rider/src/app/delete-account.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider)
- Sections, in order:
  1. Top bar: back, Delete my account
  2. Deleted / Kept as the law requires
  3. How the request works
  4. Why are you leaving?
  5. Ask to delete my account (asks first)
  6. Waiting state with Keep my account; console or shop account note; error with Try again

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | ‹ Back |  | always |
| 2 | input | Why are you leaving? (optional) |  | always |
| 3 | button | Ask to delete my account | asks first | can delete, nothing waiting |
| 4 | button | Dialog: Cancel / Ask to delete |  | always |
| 5 | button | Keep my account | cancels the request | request waiting |
| 6 | button | Try again |  | load error |

Count: 5 buttons · 0 links · 1 inputs · 0 tabs

### Delivery app · Not a partner  (`Rider-NotPartner.dc.html`)
- Route: `not-partner`
- Files: `apps/rider/src/app/not-partner.tsx`
- Who: signed in, not a rider
- Sections, in order:
  1. Icon, Not a partner account yet (or Could not load your account)
  2. Partner access is not on yet (after a check)
  3. Check again / Try again, Log out

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Check again / Try again | reloads the profile | always |
| 2 | button | Log out |  | always |

Count: 2 buttons · 0 links · 0 inputs · 0 tabs

### Delivery app · App-wide alerts  (`Rider-Alerts.dc.html`)
- Route: `over any screen (_layout.tsx)`
- Files: `apps/rider/src/components/OfferAlert.tsx, NetworkBar.tsx, AppUpdate.tsx (UpdateBanners, UpdateRequired), PermissionPrompt.tsx`
- Who: delivery partners: RATION riders and shop delivery partners (role rider)
- Sections, in order:
  1. New order for you: countdown, store, order, items, collect or prepaid, Accept order (or Check if it is still yours), Decline
  2. Network bar: no internet / slow
  3. Update notice: An update is ready (Restart now) / A new version is available / ready (Update), Not now
  4. Please update (required): Update, your version
  5. Permission sheet: why, Allow (or Open settings when blocked), Not now

| # | Kind | Control | What it does | Shown when |
|---|---|---|---|---|
| 1 | button | Accept order / Check if it is still yours |  | an offer |
| 2 | button | Decline (offer) |  | an offer |
| 3 | button | Not now (update notice) |  | always |
| 4 | button | Restart now / Update (notice) |  | always |
| 5 | button | Update (required) | opens the download | required |
| 6 | button | Allow / Open settings |  | a permission is needed |
| 7 | button | Not now (permission) |  | always |

Count: 7 buttons · 0 links · 0 inputs · 0 tabs

## Seen in the code (looked broken, dead or worth a decision)

- Partner Dashboard: the tiles "Waiting on the customer" and "Being packed or delivered" link to /partner, which always opens on the New tab (the tab is not in the address), not on Waiting for customer / To pack/deliver.
- Console 2 Books (/x/books): "Mark filed" is shown to the accountant too (only "Open again" checks who === owner), while the page tells the accountant they read and download only. Check that the service refuses it, or hide the button.
- Console 2 Books: Mark filed and Open again share one loading state, so every row's button spins together while one month is being filed.
- Console 2 Simulations: the "Earlier simulations" table links every order, also voided ones (the "Simulated orders" table checks o.live first); a voided one opens "Order not found".
- Console 2 Rider tabs: the stats grid has three columns for two stats (an empty third place).
- Many confirmations are browser dialogs (confirm / prompt: Not available quantity, Clear all with CLEAR, Replace with REPLACE, Remove person, Mark filed note, Void all, Stop simulation): outside the Console look; the mockups show them as small "Asks first" boxes.
- The owner's menu has 82 links in one sidebar (Console 1 66 + Owner 8 + Books 8); the mockups fold the Console 1 groups to one line each.
- Listing and prices: AI price suggestions (Accept / Edit / Reject) show only to admins working in a shop; shop owners never see them.
- Delivery app order screen: "Customer not answering" exists twice (the door card, gated by the wait and the calls, and the assistant's Not answering panel with "Ask support (failed delivery)"), with different rules.
- No dead routes found: every Partner page is in the Partner menu; Console 2's /x/orders/edit/<id> is reached only from the Owner card on an order (by design).

## Totals (page controls, all mockups)

280 buttons · 51 links · 201 inputs · 38 tabs across 46 mockups.
