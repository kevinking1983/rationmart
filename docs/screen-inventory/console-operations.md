# Group a: screen inventory (Operations, orders, riders, support, other)

Read from the code of `/home/user/sunproj` (main checkout, 28 Nov 2026). Paths are under `apps/admin/src/`. Every control the page can show is listed, with when it shows. Counts are distinct controls: a row action repeated on every row counts once; a button whose label changes with its state (Speak/Stop, Show all/Show fewer) counts once. Browser confirm and prompt dialogs are listed on the control that opens them, not counted. The shell (menu, header, banners) is listed once, below, and not counted per screen.

## Totals

| Screen | Route | Buttons | Links | Inputs | Tabs |
|---|---|---|---|---|---|
| Console · Dashboard | `/` | 4 | 7 | 0 | 0 |
| Console · Orders · Board | `/orders` | 3 | 2 | 1 | 0 |
| Console · Orders · Order page | `/orders/[id]` | 30 | 5 | 16 | 2 |
| Console · Orders · All orders | `/orders/history` | 5 | 4 | 8 | 0 |
| Console · Orders · Failed deliveries | `/orders/failed` | 1 | 3 | 3 | 0 |
| Console · Orders · At the door | `/orders/door` | 6 | 5 | 1 | 0 |
| Console · Orders · Check items log | `/orders/checks` | 0 | 2 | 3 | 0 |
| Console · Ops · Photo orders | `/ops/photo-orders` | 16 | 2 | 12 | 0 |
| Console · Ops · Cash and UPI | `/ops/cash` | 12 | 1 | 13 | 0 |
| Console · Ops · Packing | `/ops/packing` | 0 | 2 | 0 | 0 |
| Console · Ops · 2-day plan | `/ops/two-day` | 2 | 4 | 4 | 0 |
| Console · Ops · 2-day slots | `/ops/two-day/calendar` | 1 | 5 | 2 | 0 |
| Console · Ops · Shelf guide | `/ops/shelves` | 7 | 2 | 16 | 2 |
| Console · Riders · Riders and tabs | `/riders` | 12 | 8 | 21 | 2 |
| Console · Riders · Roster (2 day) | `/riders/roster` | 5 | 2 | 4 | 0 |
| Console · Riders · Delivery rules | `/riders/rules` | 20 | 6 | 55 | 0 |
| Console · Reports · Control room | `/control-room` | 0 | 3 | 0 | 0 |
| Console · Store support · Tickets | `/store-support` | 0 | 3 | 0 | 0 |
| Console · Store support · Ticket | `/store-support/[id]` | 1 | 2 | 2 | 0 |
| Console · Store support · Report a problem | `/store-support/new` | 1 | 1 | 4 | 0 |
| Console · Support · Inbox | `/support` | 0 | 2 | 2 | 4 |
| Console · Support · Ticket | `/support/[id]` | 30 | 9 | 36 | 2 |
| Console · Support · New ticket | `/support/new` | 1 | 1 | 6 | 0 |
| Console · Support · Approvals | `/support/approvals` | 2 | 2 | 2 | 2 |
| Console · Support · Agents | `/support/agents` | 1 | 0 | 5 | 0 |
| Console · Assistant (AI) | `/assistant` | 20 | 2 | 9 | 0 |
| Console · Login | `/login` | 7 | 0 | 5 | 0 |
| Console · Extension pages (/x/…) | `/x/[...slug]` | 0 | 0 | 0 | 0 |
| **All 28 screens** | | **173** | **84** | **218** | **14** |

## The shell (on every Console page; `components/shell.tsx`, `alert-ringer.tsx`, `door.tsx`, `cloud-server.tsx`)

Drawn on every mockup (menu and header) and, for the banners, once on the Dashboard mockup. Not counted per screen.

**Left menu** (dark green in the code; white in the approved mockup style). Which menu depends on the role:

- **Admin (“View as: Admin”):** untitled group: Dashboard, Orders, Failed deliveries, At the door, Check items log, Inventory, Registers, Low-stock levels, Default lists, Stock register, Batches and expiry, Stock checks, Products, To review, Sizes, Loose stock leeway, Product links, Product requests, Categories, Dishes, Festivals, Coupons, Banners, Stores, Store open/close and busy log, Shop clawbacks, Sections, People, Wallet credit, Account deletions, Riders and tabs, Roster (2 day), Delivery rules · **Ops:** Photo orders, Cash and UPI, Packing, 2-day plan, 2-day slots, Shelf guide · **Buying:** Reorder suggestions, Purchase orders, Suppliers, Supplier claims, Supplier scorecard · **Reports:** Control room, Profit by location, Stock health, Unmet customer demand, Usage and returning customers, Payments, Login codes, Ask your data (AI), Assistant (AI), Forecast (AI), Alerts (AI) · **Admin:** Company, AI features, AI scorecard, AI reports, Words, plan and freshness, Settings, Settings changes · **Support:** Inbox, New ticket, Approvals (gold badge with the number waiting), Agents. In Console 2 the Owner and Books groups come before Admin.
- **New links, 3 Dec 2026 set (mock31):** Main › **Morning page** (first; admins land on it), Main › **Area waitlist** (after Sections), Ops › **Morning deliveries**, Ops › **Morning pick list** (both also for store staff, their stores), Reports › **Store scorecard**, Reports › **What-if**, Admin › **Notifications**, Admin › **Pricing and margins**. Details: `next-pause-3dec.md`.
- **5 Dec 2026, standing build:** new link Ops › **Standing orders** (0173, admins). Details: `standing-5dec.md`.
- **6 Dec 2026, search build:** new link Reports › **Search quality** (0191, admins; after Unmet customer demand). Details: `search-6dec.md`.
- **4 Dec 2026 build:** new link Reports › **Speed** (0152). A folded group now shows its title and **Show N ›**; open, its links are a list with **Show less**; the page's group always open; an opened group stays open in that browser; Console 2's Owner and Books stay open (0150). New banner for admins when a catalogue refresh is late (0152); the ringer also rings "No rider yet" (0156). Details: `built-4dec.md`.
- **Store staff:** Dashboard, Orders, Photo orders, Cash and UPI, Store support, Assistant (AI), Packing, 2-day plan, 2-day slots, Shelf guide. (They may also open any /orders/… address and /ops/…, /store-support/…, /assistant.)
- **Support agent:** Inbox, New ticket, Orders (= /orders/history), At the door, Assistant (AI). (They may also open any /orders/[id] address.)
- Menu footer: name (or phone), role, **Log out** (button; an agent goes offline first).
- Below 768 px the menu becomes a row of chips at the top of the header (same items).

**Header bar:**

1. **View as** (select, admins): Admin / Store staff (all locations) / Support agent / B2B shop (owner); switching goes to that role’s home.
2. **Shop** picker (select, admins viewing as a shop; partners with more than one shop). Not on group a screens.
3. **Turn on sounds** (gold button; then a “Sounds on” tag): for admins, store staff and partners.
4. **Receive tickets: on/off** (button, admins; in the support view: “Online: on” / “Appear offline”).
5. **Receive deliveries: on/off** (button, admins: get deliveries in the RATION Delivery app).
6. **Store** (select, admins “All stores”, staff “All my locations”): the location every page works on. Not in the support view.
7. Agents (and admins receiving tickets): **Online** tag with “Customer 3/8 · Store 1/5”; **Offline (hidden)** tag in the support view when appearing offline.

**Banners under the header (each only when it applies):**

1. Admin working as a shop: cream line “You are working in this shop with admin rights…”.
2. **Emergency** (admins, a rider pressed SOS): rider name, phone link (tel:), time, order link, **Live location** link, **Where they pressed it** link, “What was done (optional)” input, **Mark handled** button.
3. **Backups** (admins, the owner’s PC has not copied a backup for N days): text, **Cloud server** link (→ /settings#cloud-server).
4. **Alert pop-ups** question (once, admins and store staff): **Turn on pop-ups**, **No thanks** buttons.
5. **Ringing alerts** (cold items waiting, road map off): title, text, **Open** link, **Alerts** link (→ /), **×** button (closes it on this page); a line when browser pop-ups are blocked.

**Gate screens** instead of a page (drawn on the Login mockup): “Business accounts only”, “No location assigned yet”, “No B2B shops yet / No shop linked yet” (Back to Admin or Log out), “The Books are in Console 2” (accountant), each with **Log out**; two-step login for admins and accountants.

## Console · Dashboard

- **Route:** `/`  ·  **Mockup:** `Dashboard-Home.dc.html`
- **Files:** app/page.tsx; components/console-controls.tsx (AlertsCard), components/store-ops.tsx (StoreOpsAlerts); shell banners: components/door.tsx (SosBanner), cloud-server.tsx (BackupCopyBanner), alert-ringer.tsx
- **Who opens it:** Admin, store staff (their locations). Support agents land on the inbox; shop partners on /partner/dashboard.
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 4 buttons · 7 links · 0 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: “Dashboard”, sub line; Console 2 puts its Real numbers filter in the actions (owner only).
2. Console 2 owner banner (owner only).
3. Six number tiles: Active orders (mint when any), Orders today, Revenue today, Delivered today, Low stock lines (cream when any; 5 or fewer left), Customers. Skeletons while loading. Refreshes every 30 s.
4. Failed deliveries today line (when the figures include it): count, value served with no income; link for admins.
5. Alerts card (admins and store staff, only while alerts are open): login-code alerts (admins), road-map engine off, cold items waiting (order links), low-stock items (name, size, store code, left, level). Each closes itself; Seen marks it read. Cash (cash build, 0171; admins): a rider's handover not done or not confirmed in time, a rider above the cash limit, a store above its alert amount; a “Cash and UPI” link; Seen on each.
6. Live orders card: the 8 newest active orders (order number, status, items · address, total, time). Refreshes every 15 s. Empty state.

**Buttons (4):**

1. “Seen”: marks the login-code alert as seen *(shown when: a login-code alert is open (admins))*
2. “Seen”: marks the road-map alert as seen *(shown when: the road map is off/down for a 2-day plan)*
3. “Seen”: marks a cold-items-waiting alert as seen *(shown when: a packed cold order waits past the setting)*
4. “Seen”: marks a low-stock line as seen (then shows “seen”, faded) *(shown when: an item is at or below its level)*

**Links (7):**

1. “Failed deliveries”: → /orders/failed *(shown when: admins, when the failed-deliveries figure is in the stats)*
2. “Low-stock levels”: card action → /inventory/levels *(shown when: admins)*
3. “Login codes”: → /reports/login-codes *(shown when: in a login-code alert)*
4. “2-day plan”: → /ops/two-day *(shown when: in a road-map alert)*
5. “#RT2611284821”: cold alert: → the order page *(shown when: cold alert)*
6. “Open board”: Live orders card action → /orders
7. “#RT2611284830”: each live order → its order page

**Console 2 adds here (owner only, from ration-owner):**

- Real numbers filter beside the title (owner).
- Owner banner above the tiles (owner).

## Console · Orders · Board

- **Route:** `/orders`  ·  **Mockup:** `Orders-Board.dc.html`
- **Files:** app/orders/page.tsx; components/order-receiver.tsx (ReceiverLine)
- **Who opens it:** Store staff (their locations), admins (all; Store picker in the header). Not support agents (they read /orders/history).
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 3 buttons · 2 links · 1 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Orders, title “Orders board”, sub; action link “All orders: search and export”.
2. New-order strip (red): count of unacknowledged new 10-minute orders, sound hint, Acknowledge. The page rings (useAlertSound) and the tab title counts them.
3. Four columns: New (placed) · Preparing (accepted, packing) · Ready (ready, picked up) · Out for delivery; each with its count and an empty state that explains it.
4. Order card: order number link, promised time (red when late; card border red), items with quantities (2 lines), address, receiver line for family/someone else (tag, receiver name, “Ordered by”), status badge, total and COD/paid, rider select, next-status button, Cancel.
5. Live: realtime on the orders table + polling every 20 s (background too).

**Buttons (3):**

1. “Acknowledge”: stops the ringing for the orders shown now *(shown when: unacknowledged new 10-minute orders)*
2. “→ Store is preparing”: moves the order to its next status (→ Store is preparing / Packing / Ready / Picked up / On the way / Delivered) *(shown when: a next status exists)*
3. “Cancel”: asks “Cancel order #…?” then cancels it (“Cancelled by store”) *(shown when: status New, accepted or packing)*

**Links (2):**

1. “All orders: search and export”: → /orders/history
2. “#RT2611284830”: order number → the order page

**Inputs (fields, selects, checkboxes, radios, text areas, files) (1):**

1. “Assign rider…”: select: assigns (or clears) the rider *(shown when: status ready / picked up / out for delivery, or a rider is set)*

## Console · Orders · Order page

- **Route:** `/orders/[id]`  ·  **Mockup:** `Orders-Order.dc.html`
- **Files:** app/orders/[id]/page.tsx; components/packer-assistant.tsx, check-items.tsx, substitute.tsx, order-bill.tsx, order-notes.tsx, door.tsx (OrderDoorCard), riders-app.tsx (OrderRetripCard), home-rows.tsx (OrderFeedbackCard), order-receiver.tsx; Console 2: ExtensionOrderPanel
- **Who opens it:** Store staff and admins act; support agents read (Notes and rating for them too). Partners: no.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 35 buttons · 5 links · 14 inputs · 2 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Orders, title “Order #…”, tags: status, Failed delivery (when), For someone else / For their family (when), Placed date.
2. Failed-delivery banner (when): reason, goods, approved time, value, money given back, ticket link, note.
3. Packer assistant (AI, while packing, staff, feature on): progress line, pick list (rack, name, size × qty, weigh tag, batch to take first, near expiry), command box, heard line (AI badge when the AI read it), message, confirm card, Substitutes (AI) and Stock check (AI) suggestions.
4. Items: each line with rack (packing), cold tag (“pick last”), weigh tag (loose), Can’t find / Out of stock?, ticket-change pill, line total; call panel under a line (out of stock while packing: call the customer, record what they said; checkout build, 0176); “changed through a ticket” box with Original order; the packing hint (the store calls the customer first, no swap without a call).
5. Check items (staff, when required or B2B): mode, camera, scan box, items without barcode, answer line, each line with checked/qty, cold bag tick, short pick, recount.
6. Bill (as the customer sees it): header, items, charges, total, savings, payment, refunds and credits, GST by rate, notes, seller.
7. Timeline: each status with time and note.
8. Right column: Who receives it / Customer (receiver block, customer page link for admins, phones, address, note) · Notes (private) · Customer’s rating (delivered) · Actions (staff) · At the door · Re-trip for a heavy load · Console 2 Owner card.

**Buttons (35):**

1. “Undo”: pick list: Picked / Undo ticks the line on this device *(shown when: packer)*
2. “Toor Dal”: pick list line: reads that item aloud (goTo) *(shown when: packer)*
3. “Speak”: starts/stops the microphone (red “Stop” while listening) *(shown when: packer, where the browser can listen)*
4. “Send”: sends the typed command (fixed rules or AI read it) *(shown when: packer)*
5. “Read item”: reads the current item aloud *(shown when: packer)*
6. “Yes”: confirm card: runs the normal action as the packer and records the decision *(shown when: after a command that changes something)*
7. “No”: confirm card: cancels (recorded as rejected) *(shown when: confirm card)*
8. “Close”: Substitutes (AI): closes them, nothing recorded (the suggestion recorded as rejected) *(shown when: after out of stock)*
9. “Accept: they chose this”: Substitutes (AI): the customer chose the first suggestion on the call; asks “Record it” / “Back”, then records the call (staff_packing_out_of_stock) as the packer *(shown when: Substitutes)*
10. “They chose this instead”: Substitutes (AI): another suggestion chosen on the call (recorded as edited) *(shown when: Substitutes, 2nd+ option)*
10a. “Refunded” / “No answer”: Substitutes (AI): the customer wants their money back / did not answer: the item is left out and refunded (suggestion rejected) *(shown when: Substitutes)*
11. “Accept: send to store support”: Stock check (AI): opens the store ticket “Stock shown is wrong” as the packer (“Send edited” when changed) *(shown when: a count that differs)*
12. “Reject”: Stock check (AI): no ticket *(shown when: Stock check)*
13. “Can't find”: asks to confirm, reports the item to Stock checks (stock unchanged); then “Reported” *(shown when: packing, staff)*
14. “Out of stock?”: opens the call panel under the line (step 1: call the customer, the phone is a tel: link; step 2: record what they said) *(shown when: packing, staff, line not already substituted)*
15. “Replace with this”: call panel: the customer chose this item in stock on the call *(shown when: call panel, an item to offer)*
15a. “Refunded”: call panel: the customer wants their money back *(shown when: call panel)*
15b. “No answer”: call panel: left out and refunded *(shown when: call panel)*
15c. “Record it”: call panel: records the answer picked, logged under the executive: flags the item for a recount (Stock checks), replaces it (staff_substitute_item) or leaves it out (staff_short_pick, a prepaid order’s money back at once) *(shown when: an answer picked)*
15d. “Back”: call panel: picks another answer *(shown when: an answer picked)*
16. “Record short pick”: call panel: only some on the shelf: records how many were found (1 to one less than ordered); prepaid difference refunded *(shown when: call panel, more than one ordered)*
17. “Close”: closes the call panel *(shown when: call panel)*
18. “Original order”: shows/hides the order as placed (“Hide”) *(shown when: a ticket changed the order)*
19. “Use the camera”: opens the camera scanner (“Hide camera”) *(shown when: check items, browser reads barcodes)*
20. “Check”: checks the scanned/typed code *(shown when: check items)*
21. “Close camera”: closes the camera scanner *(shown when: camera open)*
22. “One unit”: counts one unit of the chosen item without barcode (“Set the count” in count mode) *(shown when: items without barcode remain)*
23. “Missing: short pick”: asks to confirm, takes the missing units off the order (prepaid gets money back) *(shown when: line short, order not yet ready)*
24. “Recount”: clears the line’s count *(shown when: line has a count)*
25. “Add note”: adds the private note
26. “Mark Ready for pickup”: moves to the next status (Mark …); locked until every line matches for pick-up and later *(shown when: staff, next status exists)*
27. “Cancel order”: asks to confirm, cancels and refunds *(shown when: staff, not delivered/cancelled/refunded)*
28. “Deliver without the code”: asks to confirm, lets the rider deliver without the code (logged under the admin) *(shown when: admins, open order, no override yet)*
29. “Clear the flag”: clears the away-from-pin flag with the reason *(shown when: flagged, not cleared)*
30. “Ask for a re-trip”: asks an admin for a re-trip *(shown when: heavy load, staff, none asked yet)*

**Links (5):**

1. “Orders”: crumb → /orders
2. “ticket”: failed banner → the support ticket *(shown when: failed delivery)*
3. “Page of the customer who ordered”: → /people/[user] (“Customer page” for own orders) *(shown when: admins)*
4. “map”: door event → map at that point *(shown when: event has a location)*
5. “Dues”: penalty line → /orders/door *(shown when: a penalty exists)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (14):**

1. “English”: packer language select *(shown when: more than one language offered (hidden today: English only))*
2. “Speak”: packer: read aloud on/off (checkbox) *(shown when: packer)*
3. “only 2 here”: packer command box (placeholder “Type or say a command”) *(shown when: packer)*
5. “Packer counted 2”: Stock check (AI): the ticket text, editable *(shown when: Stock check)*
7. “How many … were found”: call panel: only some on the shelf: how many were found *(shown when: call panel, more than one ordered)*
8. “Barcode or item code”: scan box (scanner types + Enter) *(shown when: check items)*
9. “Count”: units counted *(shown when: count mode)*
10. “Items without a barcode”: select of lines without barcode *(shown when: lines without barcode)*
11. “Packed in the insulated bag?”: cold line tick *(shown when: cold line)*
12. “Add a note…”: note text
13. “Show to rider”: note also shown in the delivery app
14. “No rider assigned”: rider select (assigns/clears) *(shown when: staff)*
15. “Reason”: door: reason for override / clearing *(shown when: admin open order or flagged)*
16. “Note (optional)”: re-trip note *(shown when: re-trip form)*

**Tabs and view switches (2):**

1. “One scan per unit”: check mode
2. “Scan once, type the count”: check mode

**AI items (all labelled AI on screen):**

- Packer assistant command read (AI badge on “Heard … read”).
- Substitutes (AI): Accept / Use this instead (edit) / Reject all.
- Stock check (AI): Accept (send) / edit the text (“Send edited”) / Reject.

**Console 2 adds here (owner only, from ration-owner):**

- Owner card: Edit anything on this order, Void order (reason, Void / Keep it), Ride simulation, Console 2’s record (owner only).

## Console · Orders · All orders

- **Route:** `/orders/history`  ·  **Mockup:** `Orders-All.dc.html`
- **Files:** app/orders/history/page.tsx; lib/console-a.ts (searchOrders, allOrders), lib/csv.ts
- **Who opens it:** Support agents (menu “Orders”), store staff (their locations) and admins (from the board’s “All orders” link; no menu item for them).
- **Mockup drawn for:** a support agent (the support menu)
- **Counts:** 5 buttons · 4 links · 8 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Orders, title “All orders”, sub; actions Live board, Export N to CSV.
2. Filter card: Search (+ Search), Status, Section, Location, Payment, From (day), To (day), Failed deliveries only, Clear filters, note on India time.
3. Table: Order (+ section), Placed, Location, Status (+ Failed delivery), Customer (+ phone), Items (units), Payment, Total.
4. Pager: Newer, “1–50 of N”, Older (or “N orders.”). Empty state.

**Buttons (5):**

1. “Export 1,284 to CSV”: downloads every matching order as orders-YYYY-MM-DD.csv (23 columns) *(shown when: disabled with no match)*
2. “Search”: applies the search text
3. “Clear filters”: clears every filter
4. “Newer”: previous page *(shown when: more than 50)*
5. “Older”: next page *(shown when: more than 50)*

**Links (4):**

1. “Orders”: crumb → /orders
2. “Live board”: → /orders (support agents cannot open it: they are sent back to the inbox)
3. “#RT2611284830”: order page
4. “Lakshmi N”: customer → /people/[id] *(shown when: admins)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (8):**

1. “Search”: order number, customer name or phone
2. “Status”: select
3. “Section”: select
4. “Location”: select (All locations / All my locations)
5. “Payment”: select
6. “From (day)”: date
7. “To (day)”: date
8. “Failed deliveries only”: checkbox

## Console · Orders · Failed deliveries

- **Route:** `/orders/failed`  ·  **Mockup:** `Orders-Failed.dc.html`
- **Files:** app/orders/failed/page.tsx; components/definitions.tsx
- **Who opens it:** Admins only (others see “Only admins see this report.”).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 1 buttons · 3 links · 3 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Orders, title, sub; Console 2 Real numbers filter; filters From, To, Location on the right (also from the URL).
2. Five stat cards: Failed deliveries (red when any), Served no income, Money given back (online · wallet), Goods back in stock, Goods lost (units · value at cost).
3. Three cards: Reasons, By location, By rider (count · value, lost).
4. Table: Order, When, Location, Rider, Reason (+ note), Goods (+ units lost), Order value, Given back, Ticket; empty state.
5. How these figures are worked out (disclosure with the fixed definitions).

**Buttons (1):**

1. “How these figures are worked out”: disclosure: opens the definitions

**Links (3):**

1. “Orders”: crumb → /orders
2. “#RT2611274712”: order page
3. “RTT260000131”: ticket → /support/[id]

**Inputs (fields, selects, checkboxes, radios, text areas, files) (3):**

1. “From”: date
2. “To”: date
3. “Location”: select: All locations or one

**Console 2 adds here (owner only, from ration-owner):**

- Real numbers filter beside the title (owner).

## Console · Orders · At the door

- **Route:** `/orders/door`  ·  **Mockup:** `Orders-Door.dc.html`
- **Files:** app/orders/door/page.tsx; components/riders-app.tsx (MockFlagsCard)
- **Who opens it:** Admins (act); support agents (read; it is in their menu). Store staff can reach the address (no menu item).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 6 buttons · 5 links · 1 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Orders, title, sub with link Delivery rules.
2. New: three number cards (fake location to check, away from the pin open, open dues): from the lists below.
3. Dues card: select Open/Paid/Waived/All; table When, Customer, Order (+ reason), Penalty (+ from refund; hover shows lines), Owed, Status (+ how paid, by, note), actions; footer line.
4. Fake location at the door (admins): explanation; table When, Order (+ store, failed), Rider, Steps, Status (To check / Genuine/Not confirmed · by · note), actions.
5. Delivered away from the pin: table When, Order (+ store, total, cash/prepaid), Rider, Distance, Reason (+ without the code), Status (Open / Cleared by …); hint; empty state.
6. Dialogs: browser prompts asking for the reason (waive, paid in cash, genuine, not confirmed).

**Buttons (6):**

1. “Paid in cash”: prompt “Where and to whom?”, records the dues paid in cash *(shown when: admins, open dues)*
2. “Waive”: prompt “Why waive …?”, waives the dues *(shown when: admins, open dues)*
3. “Genuine”: prompt, marks the fake-location flag genuine (penalty applies) *(shown when: admins, unchecked flag)*
4. “Not confirmed”: prompt, no penalty *(shown when: admins, unchecked flag)*
5. “Show checked too”: fake-location list: all / “To check only” *(shown when: admins)*
6. “Show cleared too”: away-from-pin list: all / “Open only”

**Links (5):**

1. “Orders”: crumb → /orders
2. “Delivery rules”: sub → /riders/rules
3. “#RT2611274712”: dues: order page
4. “#RT2611284655”: fake location: order page
5. “#RT2611284826”: away from pin: order page

**Inputs (fields, selects, checkboxes, radios, text areas, files) (1):**

1. “Open”: dues select: Open / Paid / Waived / All

## Console · Orders · Check items log

- **Route:** `/orders/checks`  ·  **Mockup:** `Orders-Checks.dc.html`
- **Files:** app/orders/checks/page.tsx
- **Who opens it:** Admins (others reaching the address see “Only admins see the check items log.”).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 0 buttons · 2 links · 3 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Orders, title, sub.
2. Filters: Days (1, 7, 30, 90), Location (all or one), Show every scan.
3. Summary: lines and typed by hand (now as two stat cards; was one line).
4. Table: When, Order (link), Location code, Item, How (Scanner, Camera, Typed by hand, From the list, Insulated bag, Started again), Code, Result (Matched, Wrong item (beeped), One too many, Item code for a branded item, Count set, Cleared), By. Wrong items red.

**Links (2):**

1. “Orders”: crumb → /orders
2. “#RT2611284826”: order → its page

**Inputs (fields, selects, checkboxes, radios, text areas, files) (3):**

1. “Days”: select: Last 1 / 7 / 30 / 90 days
2. “Location”: select: All locations or one
3. “Show every scan”: checkbox: every scan, not only typed and wrong

## Console · Ops · Photo orders

- **Route:** `/ops/photo-orders`  ·  **Mockup:** `Ops-PhotoOrders.dc.html`
- **Files:** app/ops/photo-orders/page.tsx; components/photo-orders.tsx (PhotoQueue, RequestPanel, PhotoViewer, SuggestedCart, CallPanel), components/listing.tsx (ListingSearch)
- **Who opens it:** Store staff (their dark stores and godowns), admins (any). Retailers bill theirs in the Partner area.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 16 buttons · 2 links · 12 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Ops, title, sub; Location select (dark stores and godowns).
2. “Bill sent” message (after a bill).
3. Queue: three cards Call now / Waiting for a call back / Confirmed: send the bill, each with its count and the lists (time, minutes ago, section, photos, call state, note); the first to work on opens by itself.
4. The open list: header “Handwritten list from … · store”, section, payment, slot asked; tags Call to confirm: always, Received N min ago.
5. Three panels: the customer’s photo (zoom, rotate, AI boxes, full size, photo switcher, note) · Suggested cart (AI first read; Written, Product, Qty, How sure, Remove; removed lines with Undo; autosave line) · Call the customer + bill (Call now, message, replies, how the call went, call at, what you agreed, save; note to customer, bill total, Send bill).

**Buttons (16):**

1. “6:37 pm”: queue item: opens that list
2. “Zoom in”: photo zoom in (to 3×)
3. “Zoom out”: photo zoom out *(shown when: disabled at 1×)*
4. “Rotate”: turns the photo 90°
5. “Photo 1”: switches photo *(shown when: more than one photo)*
6. “Read the photo”: asks the AI to read the photo *(shown when: photo reading on, not read yet)*
7. “+ Add a line”: adds an empty line you fill
8. “Change”: line: pick another product
9. “Keep Ajwain”: line: keep the product picked before *(shown when: while changing a picked product)*
10. “Remove”: line: removes it (an AI line moves to “Removed”)
11. “Undo”: brings a removed AI line back *(shown when: removed lines)*
12. “Call now”: logs the call, then dials (tel:)
13. “Send a message”: opens the message box
14. “Send”: sends the message to the customer’s list in the app *(shown when: message box open)*
15. “Save how the call went”: records the outcome, agreed text and call-back time *(shown when: an outcome is chosen)*
16. “Send bill to customer”: saves the lines and sends the bill (customer accepts in the app) *(shown when: disabled until confirmed)*

**Links (2):**

1. “Full size”: opens the photo in a new tab
2. “Stores”: empty state button → /stores *(shown when: no dark store or godown)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (12):**

1. “Location”: select: dark store or godown
2. “As written”: Written box for a line you added *(shown when: lines added by hand)*
3. “Search the listing by name”: product search (picks from the listing with stock) *(shown when: line without product or changing)*
4. “Qty”: quantity 1–99
5. “Hello from RationMart”: message text (500 max) *(shown when: message box open)*
6. “Confirmed the list with the customer”: radio
7. “No answer: try again in 10 minutes”: radio (minutes from Settings)
8. “Asked to call later”: radio
9. “Confirmed by message”: radio *(shown when: the customer replied to the latest message)*
10. “Call at”: date-time *(shown when: Asked to call later)*
11. “What you agreed”: text
12. “Note to the customer (optional)”: text on the bill

**AI items (all labelled AI on screen):**

- Suggested cart: the AI’s first read (AI badge; How sure tags Clear / Check / Unclear: ask; “AI suggested: …” when changed). Every line is the executive’s; keep, change or remove = accept, edit, reject.
- Read the photo (AI) button.

## Console · Ops · Cash and UPI

- **Route:** `/ops/cash`  ·  **Mockup:** `Ops-Cash.dc.html`
- **Files:** app/ops/cash/page.tsx; components/cash.tsx (cash build, 0171)
- **Who opens it:** Store staff (their locations), admins.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 12 buttons · 1 links · 13 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Ops, title, sub.
2. Filter card: Location (All or one), Day (up to today); hint when handovers cannot be recorded. New: three totals as stat cards (from the table’s total row).
3. “Handover recorded” message.
4. Table per rider: Rider (+ phone), Orders, Cash, UPI, Handed over, Still due (colour), action; an open row shows the handover form; Total row. Empty state.

New (cash build, 0171, review point 128; not in the mockup):

5. “Needs a look” (admins, only when there is something): handovers the rider answered differently (“Doesn't match”: the store's amount and store against the rider's, with the rider's note), each with Mark checked; and handovers not confirmed by the rider yet (red when older than the rider's handover time). Nothing changes by itself.
6. On each handover in the rider's day list: the rider's answer as a badge (Waiting for the rider / Confirmed by the rider / Doesn't match), with the rider's amount and note, and the check note when an admin marked it checked.
7. “Cash at the stores” (staff for their locations, admins for all): per store, Received from riders, Handed to the admin (with what is not confirmed yet), Still at the store (red above the alert amount; no time limit since the money build, 0189); the form “Handed to the admin” for the chosen location; the list of the store's records with their badge (Waiting / Confirmed / Doesn't match) and the admin's answer (a waiting one stays until an admin confirms it, never “late”); admins confirm with “I took it” (another amount needs a note). The person who recorded it cannot confirm it.
8. “Riders' cash now” (admins): each rider's cash held, the part older than the handover time, above the limit (red), paused (by whom, why); Pause (only above the limit, with a reason the rider sees) and Unpause; a link to the limits on Delivery rules.
9. “Rider cash” (admins, money build 0189; the same card as Settings › Prices and money › Rider cash): Rider cash limit, Rider hands cash to a store within (hours, 24 to start), Alert when a store's uncollected cash passes; Change, Save/Cancel; Last changes. Not shown while a “Needs you today” filter is on.

**Buttons (9):**

1. “Record handover”: row: opens the handover form (then “Close”) *(shown when: today’s sheet at one location)*
2. “Record handover”: form: records the cash handed over *(shown when: form open)*
3. “Mark checked” / “Close”: Needs a look: opens the note *(shown when: admins, a mismatch)*
4. “Mark checked”: saves what was found *(shown when: note open)*
5. “Record handed to the admin”: Cash at the stores *(shown when: one location chosen)*
6. “I took it” / “Close”: opens the admin's confirmation *(shown when: admins, not answered, recorded by someone else)*
7. “Confirm”: saves the amount taken *(shown when: confirmation open)*
8. “Pause” / “Unpause” / “Close”: Riders' cash now: opens the reason *(shown when: admins; Pause only above the limit)*
9. “Pause” / “Unpause”: saves it *(shown when: reason open)*
10. “Change”: Rider cash: opens the values *(shown when: admins; money build, 0189)*
11. “Save”: Rider cash: saves the values *(shown when: editing)*
12. “Cancel”: Rider cash *(shown when: editing)*

**Links (1):**

1. “Limits and times”: → /riders/rules *(Riders' cash now)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (13):**

1. “Location”: select (All locations or one)
2. “Day”: date (max today)
3. “Amount (₹)”: defaults to what is due *(shown when: form open)*
4. “Note”: text *(shown when: form open)*
5. “What you found”: Mark checked note *(shown when: note open)*
6. “Handed to the admin (₹)”: placeholder what is at the store *(shown when: one location chosen)*
7. “Note”: handed to the admin *(shown when: one location chosen)*
8. “I took (₹)”: defaults to the store's amount *(shown when: confirmation open)*
9. “Note (needed if the amount differs)” *(shown when: confirmation open)*
10. “Reason (the rider sees it)” / “Note (optional)”: pause or unpause *(shown when: reason open)*
11. “Rider cash limit (₹)” *(Rider cash, editing)*
12. “Rider hands cash to a store within (hours)” *(Rider cash, editing)*
13. “Alert when a store's uncollected cash passes (₹)” *(Rider cash, editing)*

## Console · Ops · Packing

- **Route:** `/ops/packing`  ·  **Mockup:** `Ops-Packing.dc.html`
- **Files:** app/ops/packing/page.tsx
- **Who opens it:** Store staff (their locations), admins.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 0 buttons · 2 links · 0 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Ops, title, sub (mentions the packer assistant (AI) when it is on).
2. To pack (N): orders New / accepted / packing, earliest promised first: order link, status, items and units, promised time (red when late), Pack. Empty state.

**Links (2):**

1. “#RT2611284830”: order page
2. “Pack”: order page (packing happens there)

## Console · Ops · 2-day plan

- **Route:** `/ops/two-day`  ·  **Mockup:** `Ops-TwoDayPlan.dc.html`
- **Files:** app/ops/two-day/page.tsx; components/plan-map.tsx, route-colours.ts
- **Who opens it:** Store staff at godowns, admins.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 2 buttons · 4 links · 4 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Ops, title, sub with links Roster (2 day) and 2-day slots.
2. Godown and Slot selects (slot: time, orders, riders, reason).
3. Plan card: draft/released/no plan text, departure, travel method, road-map-off warning, note; Make the plan now/again, Release to riders now.
4. Message line.
5. Map of the routes (no controls).
6. A card per rider route: name · vehicle, colour; stops, drops, kg, km, last stop; table Stop, Arrives, Order, Area, Weight, Move to rider.
7. On no route (or the slot’s orders before a plan) with Move to rider.
8. Empty / nobody rostered / no godown states.

**Buttons (2):**

1. “Make the plan again”: makes the plan now (“Make the plan now” without one) *(shown when: plan not released)*
2. “Release to riders now”: sends the plan to the riders *(shown when: draft made with the road map)*

**Links (4):**

1. “Roster (2 day)”: → /riders/roster
2. “2-day slots”: → /ops/two-day/calendar
3. “#RT2611290012”: route stop → order page
4. “#RT2611290021”: no route → order page
5. “Pick list”, “Bag labels”, “Load sheets” (opsreports build, 0179): plan card → /ops/two-day/print *(shown when: the plan is made and has routes; details `opsreports-5dec.md`)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (4):**

1. “Godown”: select
2. “Slot”: select
3. “Move to rider…”: route stop: move the order to another rostered rider *(shown when: a plan exists)*
4. “Move to rider…”: no route: give the order to a rider *(shown when: a plan exists)*

## Console · Ops · 2-day slots

- **Route:** `/ops/two-day/calendar`  ·  **Mockup:** `Ops-TwoDaySlots.dc.html`
- **Files:** app/ops/two-day/calendar/page.tsx; lib/store-ops.ts (twoDayCalendar)
- **Who opens it:** Store staff at godowns, admins.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 1 buttons · 5 links · 2 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link 2-day plan, title, sub with links Roster (2 day) and 2-day plan.
2. Godown and Days (7, 14, 21) selects; note when slots do not follow the roster.
3. A card per day; a cell per slot: time, Open / reason tag, fill bar, used of capacity, orders and riders rostered, plan state, rostered riders, Show orders and the order links.
4. Empty / no godown states.

**Buttons (1):**

1. “Show orders”: shows/hides the slot’s orders (“Hide orders”) *(shown when: the slot has orders)*

**Links (5):**

1. “2-day plan”: crumb → /ops/two-day
2. “Roster (2 day)”: sub → /riders/roster
3. “2-day plan”: sub → /ops/two-day
4. “#RT2611290010”: slot order → order page *(shown when: orders shown)*
5. “Stores”: empty state button → /stores *(shown when: no slots)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (2):**

1. “Godown”: select
2. “Days”: select 7 / 14 / 21

## Console · Ops · Shelf guide

- **Route:** `/ops/shelves`  ·  **Mockup:** `Ops-ShelfGuide.dc.html`
- **Files:** app/ops/shelves/page.tsx; components/setting-changes.tsx
- **Who opens it:** Admins (review and accept, plus what staff see), store staff at dark stores (the accepted lists).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 7 buttons · 2 links · 16 inputs · 2 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Ops, title, sub (admin or staff wording); Dark store select (more than one).
2. Tabs (admins): Review (AI) · What staff see. Drawn side by side.
3. Review: Guide select, Make this week’s guide now, message; AI suggestion frame (basis, who made it, decision state) with Accept all / Accept with N changes, Reject, Note; Find an item; four list cards with each item’s reasons, list select and cold select; Show all; footnote; off state.
4. Settings card: 8 numbers, Save settings, saved line, Last changes.
5. What staff see: week line; per list card: Done tick for the list, this week’s changes (with Done ticks), the other items in two columns, heavy/fridge/freezer tags, Show all.

**Buttons (7):**

1. “Make this week's guide now”: makes the guide now (otherwise every Monday 03:17)
2. “Accept with 1 change”: accepts the guide (“Accept all” with no changes): staff then see it *(shown when: guide waiting)*
3. “Reject”: rejects; staff keep the lists accepted before *(shown when: guide waiting)*
4. “Show all 42”: review list: show all / Show fewer *(shown when: over 50 in a list, no filter)*
5. “Save settings”: saves the 8 settings (from the next guide)
6. “Last changes”: disclosure: the setting’s last changes (admins)
7. “Show all 41”: staff list: show all / Show fewer *(shown when: over 30 unchanged items)*

**Links (2):**

1. “AI features”: → /ai *(shown when: guide switched off)*
2. “All changes to this setting”: inside Last changes → /settings/log?setting=shelf_guide

**Inputs (fields, selects, checkboxes, radios, text areas, files) (16):**

1. “Dark store”: select *(shown when: more than one dark store)*
2. “Guide”: select of guides (week · status · made) *(shown when: guides exist)*
3. “Note (optional)”: decision note *(shown when: guide waiting)*
4. “Find an item or category”: filters the lists
5. “Easy reach (AI)”: item list select (Edit) *(shown when: guide waiting)*
6. “Cold: guess”: item cold select: guess / Shelf / Fridge / Freezer (from the next guide)
7. “Weeks of picks counted”: number
8. “Easy reach covers this share of picks”: number
9. “Middle covers the next share”: number
10. “Heavy from (grams)”: number
11. “A store with fewer orders starts from the average”: number
12. “Average of the stores in”: text
13. “Bought together: move nearer from this share of orders”: number
14. “Peak: forecast this much above the last weeks”: number
15. “Done (Ravi Teja)”: staff: list Done tick
16. “Done”: staff: a change’s Done tick

**Tabs and view switches (2):**

1. “Review (AI)”: admins
2. “What staff see”: admins

**AI items (all labelled AI on screen):**

- Shelf guide (AI): Accept / Edit (change an item’s list, then “Accept with N changes”) / Reject, with a note; decided under the admin.

## Console · Riders · Riders and tabs

- **Route:** `/riders`  ·  **Mockup:** `Riders-Tabs.dc.html`
- **Files:** app/riders/page.tsx; components/riders-app.tsx (RetripsCard, RiderHistoryCard), rider-work.tsx (RiderWorkCard), setting-changes.tsx
- **Who opens it:** Admins (menu). Others: the database refuses.
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 12 buttons · 8 links · 21 inputs · 2 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Riders, title, sub.
2. Riders table: Rider (+ phone), Bike select (or “Shop’s own partner now”), Pending, Earned, Paid, Owed now (colour), Last paid, Open tab; total “Owed to all riders”. Empty state.
3. A rider’s tab (when open): six figures, rule line with Cash and UPI link, message, Record a payment/bonus/deduction form, From/To, Deliveries table, Payments/bonuses/deductions table with Cancel….
4. Re-trips for a heavy load (only while some wait): Asked, Order, Rider, Weight, Pay, Approve/Reject.
5. Pay rates: explanation; own bike / RATION bike × per drop, per km, minimum; road factor; last changed; Change rates; Last changes.
6. Vehicles and work: links Delivery rules, Roster; table Rider, Vehicle, 10 min, 2 day, Per trip kg, Drops per 3 hours.
7. History and ratings: Rider, Period, Per day/Per week; ratings table; the chosen rider’s totals, per day/week table and per order table.

**Buttons (12):**

1. “Open tab”: opens the rider’s tab below (“Close”)
2. “Record”: records the payment, bonus or deduction
3. “Cancel…”: opens the reason box on an entry *(shown when: entry not cancelled)*
4. “Cancel entry”: cancels the entry with the reason *(shown when: reason box open)*
5. “Keep”: closes the reason box *(shown when: reason box open)*
6. “Approve”: approves the re-trip (bonus on the tab) *(shown when: re-trips waiting)*
7. “Reject”: prompt “Why is this re-trip rejected?” *(shown when: re-trips waiting)*
8. “Change rates”: opens the rates for editing
9. “Save rates”: saves *(shown when: editing)*
10. “Cancel”: leaves editing *(shown when: editing)*
11. “Last changes”: disclosure (admins)
12. “Satish K”: ratings table: picks that rider for the history

**Links (8):**

1. “Cash and UPI”: → /ops/cash
2. “RT2611284821”: tab delivery → order page
3. “#RT2611284826”: re-trip → order page
4. “Delivery rules”: → /riders/rules
5. “Roster”: → /riders/roster
6. “#RT2611284821”: history row → order page
7. “All changes to this setting”: inside Last changes
8. “People”: empty state button → /people *(shown when: no riders)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (21):**

1. “Own bike”: Bike select per rider (Own bike / RATION bike) *(shown when: rider has a tab)*
2. “What”: Paid to rider / Bonus / Deduction
3. “Amount (₹)”: number
4. “How”: payment method *(shown when: payment)*
5. “Date”: date (max today)
6. “Note (optional)”: note (“Why”, needed for bonus/deduction)
7. “From”: date
8. “To”: date
9. “Why (e.g. recorded twice)”: cancel reason *(shown when: reason box open)*
10. “20.00”: own bike per drop
11. “6.00”: own bike per km
12. “35.00”: own bike minimum
13. “15.00”: RATION bike per drop
14. “3.00”: RATION bike per km
15. “25.00”: RATION bike minimum
16. “Road factor”: number
17. “Bike”: Vehicle select: Bike / Auto / Van
18. “10 min”: checkbox (bikes only)
19. “2 day”: checkbox
20. “Rider”: history: choose a rider
21. “Period”: Last 7 / 30 / 90 days

**Tabs and view switches (2):**

1. “Per day”: history grouping
2. “Per week”: history grouping

**Console 2 adds here (owner only, from ration-owner):**

- Console 2 has its own Rider tabs page in the Owner menu (not on this page).

## Console · Riders · Roster (2 day)

- **Route:** `/riders/roster`  ·  **Mockup:** `Riders-Roster.dc.html`
- **Files:** app/riders/roster/page.tsx
- **Who opens it:** Admins only (the shell sends store staff and support home; the page also reads “admin” for its changes).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 5 buttons · 2 links · 4 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Riders, title, sub with link Riders and tabs.
2. Godown select; Previous week, This week, Next week.
3. Card: Slots at this godown follow the roster (admins can tick).
4. Grid: a row per active slot window (time, cap) × 7 days: rostered riders (vehicle, “not 2-day”), × to take off, Add rider…, slot line (takes N drops · booked; Full or the reason).
5. Weekly pattern (admins): Weeks, Copy this week forward.
6. Message / error lines.

**Buttons (5):**

1. “Previous week”: week before
2. “This week”: back to this week
3. “Next week”: week after
4. “×”: takes the rider off that slot and day *(shown when: admins, today or later)*
5. “Copy this week forward”: copies this week to the next N weeks *(shown when: admins)*

**Links (2):**

1. “Riders”: crumb → /riders
2. “Riders and tabs”: sub → /riders

**Inputs (fields, selects, checkboxes, radios, text areas, files) (4):**

1. “Godown”: select
2. “Slots at this godown follow the roster”: checkbox *(shown when: admins can change)*
3. “Add rider…”: adds a rider to that slot and day *(shown when: admins, today or later, riders free)*
4. “Weeks”: number 1–12 *(shown when: admins)*

## Console · Riders · Delivery rules

- **Route:** `/riders/rules`  ·  **Mockup:** `Riders-Rules.dc.html`
- **Files:** app/riders/rules/page.tsx; components/busy.tsx (BusyRulesCard), door.tsx (DoorRulesCard), riders-app.tsx (RiderRulesCard), cash.tsx (CashRulesCard, cash build), setting-changes.tsx
- **Who opens it:** Admins only (the shell sends store staff and support home).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 20 buttons · 6 links · 56 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Riders, title, sub with last changed; Last changes; Change rules.
2. Five cards under one Change rules: Vehicles, Weight and bulky orders, 2-day slots, 2-day plan, 10-minute grouping (with its on/off tick); Save rules, Cancel, saved/error line.
3. When riders are busy (own Change): explanation with busy log link, on/off tick, 6 numbers, Save/Cancel, last changed, Last changes.
4. At the door (own Change): B2B code tick; groups Arriving and waiting, Delivery code, Penalty and cash on delivery, Rider help; Save/Cancel; last changed; Last changes.
5. Riders (own Change, admins only): 4 numbers with hints; Save/Cancel; last changed; Last changes.
6. Layout change: the three own-Change cards sit in a second column.
7. Rider cash (cash build, 0171; own Change, admins; the same card as Settings › Prices and money › Rider cash): Rider cash limit, Rider hands cash to a store within (hours; 24 to start since 0189), Alert when a store's uncollected cash passes (₹), each with its hint (the store's time to the admin left the card in the money build, 0189); Save/Cancel; Last changes (settings log “Cash rules”).

**Buttons (20):**

1. “Change rules”: opens the five cards for editing *(shown when: admins)*
2. “Save rules”: saves them *(shown when: editing)*
3. “Cancel”: leaves editing *(shown when: editing)*
4. “Change”: busy rules: edit *(shown when: admins)*
5. “Save”: busy rules: save *(shown when: editing)*
6. “Cancel”: busy rules: leave *(shown when: editing)*
7. “Change”: door rules: edit *(shown when: admins)*
8. “Save”: door rules: save *(shown when: editing)*
9. “Cancel”: door rules: leave *(shown when: editing)*
10. “Change”: rider rules: edit *(shown when: admins)*
11. “Save”: rider rules: save *(shown when: editing)*
12. “Cancel”: rider rules: leave *(shown when: editing)*
13. “Last changes”: delivery rules log
14. “Last changes”: busy rule log
15. “Last changes”: door rules log
16. “Last changes”: rider rules log
17. “Change”: cash rules: edit *(shown when: admins)*
18. “Save”: cash rules: save *(shown when: editing)*
19. “Cancel”: cash rules: leave *(shown when: editing)*
20. “Last changes”: cash rules log

**Links (6):**

1. “Riders”: crumb → /riders
2. “busy log”: → /stores/log
3. “All changes to this setting”: delivery rules
4. “All changes to this setting”: busy rule
5. “All changes to this setting”: door rules
6. “All changes to this setting”: rider rules

**Inputs (fields, selects, checkboxes, radios, text areas, files) (55):**

1. “Bike, most weight (kg)”: number / time
2. “Bike, drops per 3 hours”: number / time
3. “Auto, most weight (kg)”: number / time
4. “Auto, drops per 3 hours”: number / time
5. “Van, most weight (kg)”: number / time
6. “Van, drops per 3 hours”: number / time
7. “Fallback weight per item (kg)”: number / time
8. “Counts as 2 drops above (kg)”: number / time
9. “Counts as 3 drops above (kg)”: number / time
10. “Orders one packer packs in an hour”: number / time
11. “Share of capacity offered (%)”: number / time
12. “Show "Few left" below (%)”: number / time
13. “Bookings close the day before at”: number / time
14. “Plan goes to riders the day before at”: number / time
15. “Riders leave the godown before the slot (min)”: number / time
16. “Minutes at each stop (min)”: number / time
17. “Area radius for grouping orders (m)”: number / time
18. “Average speed without the road map (km/h)”: number / time
19. “Road factor without the road map”: number / time
20. “Riders doing both: no 10-minute orders before a 2-day pickup (min)”: number / time
21. “Group 10-minute orders on one trip”: checkbox (saves at once; admins)
22. “Most orders on one trip”: number
23. “Most extra minutes for an order already on the trip (min)”: number
24. “Drops at most this far apart (m)”: number
25. “Same direction: within (degrees)”: number
26. “Minutes to wait for an order still packing (min)”: number
27. “Stretch and pause 10-minute orders when riders are busy”: checkbox (saves at once; admins)
28. “Longer promise over (open orders per rider)”: number
29. “Longer promise from (min)”: number
30. “Longer promise to (min)”: number
31. “Pause new orders over (open orders per rider)”: number
32. “Riders busy: try again in about (min)”: number
33. “No rider online: try again in about (min)”: number
34. “Every B2B order needs the delivery code”: checkbox (saves at once; admins)
35. “Distance from the pin (m)”: number / phone
36. “Rider's location counts for (min)”: number / phone
37. “Wait, 10-minute and 2-day orders (min)”: number / phone
38. “Calls, 10-minute and 2-day orders”: number / phone
39. “Wait, B2B orders (min)”: number / phone
40. “Calls, B2B orders”: number / phone
41. “Cash orders over (₹)”: number / phone
42. “Any order over (₹)”: number / phone
43. “Wrong codes before it locks”: number / phone
44. “Packing material per order (₹)”: number / phone
45. “Gateway fee on online payments (%)”: number / phone
46. “A penalty counts for (years)”: number / phone
47. “Support number”: number / phone
48. “Emergency number”: number / phone
49. “Available orders: stores within (m)”: whole number
50. “Seconds to accept an order given automatically (s)”: whole number
51. “Re-trip: weight above the vehicle's limit by (%)”: whole number
52. “Customers can rate a delivery for (days)”: whole number
53. “Rider cash limit (₹)” *(cash rules, editing)*
54. “Rider hands cash to a store within (hours)” *(cash rules, editing)*
55. “Alert when a store's uncollected cash passes (₹)” *(cash rules, editing)*

## Console · Reports · Control room

- **Route:** `/control-room`  ·  **Mockup:** `Control-Room.dc.html`
- **Files:** app/control-room/page.tsx; components/order-wait.tsx (WaitingOrdersCard)
- **Who opens it:** Admins only (others see “Only admins see the control room.”).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 0 buttons · 3 links · 0 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: title, sub, Updated tag; Console 2 Real numbers filter.
2. Red card “Orders nobody has accepted” (when): count, Times in Settings link, each order: store, minutes waiting, since, stage.
3. A card per problem (count, title, day, example links) or “All clear.”; refreshes every 30 s.
4. Delivery time now (estimate), AI, information only: per dark store minutes now, most within, promise, basis, average miss.

**Links (3):**

1. “Times in Settings”: → /settings#orders-nobody-accepts
2. “#RT2611284831”: waiting order → order page
3. “#RT2611284826 · Madhapur · due 6:44 pm”: problem example → its page

**AI items (all labelled AI on screen):**

- Delivery time now (estimate): served information, AI badge “information only”, no decision needed.

**Console 2 adds here (owner only, from ration-owner):**

- Real numbers filter beside the title (owner).

## Console · Store support · Tickets

- **Route:** `/store-support`  ·  **Mockup:** `StoreSupport-List.dc.html`
- **Files:** app/store-support/page.tsx; components/support.tsx
- **Who opens it:** Store staff (their locations), admins.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 0 buttons · 3 links · 0 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Store support, title, sub; action Report a problem.
2. Table: Ticket (number + status), Location, Topic, Raised by, Age; whole row opens it.
3. Empty state with Report a problem.

**Links (3):**

1. “Report a problem”: head action → /store-support/new
2. “RTT260000145”: ticket → /store-support/[id] (the row too)
3. “Report a problem”: empty state → /store-support/new *(shown when: no tickets)*

## Console · Store support · Ticket

- **Route:** `/store-support/[id]`  ·  **Mockup:** `StoreSupport-Ticket.dc.html`
- **Files:** app/store-support/[id]/page.tsx
- **Who opens it:** Store staff (their locations), admins.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 1 buttons · 2 links · 2 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Store support, ticket number, topic · date, status.
2. Conversation with support: messages (You / Store staff / RATION support, time, text, photos).
3. Reply: text, photos, Send; note when replying reopens.

**Buttons (1):**

1. “Send”: sends the reply with photos

**Links (2):**

1. “Store support”: crumb → /store-support
2. “bill photo”: photo thumbnail → full size

**Inputs (fields, selects, checkboxes, radios, text areas, files) (2):**

1. “Reply to support”: text (4000 max)
2. “Choose files”: photos (several)

## Console · Store support · Report a problem

- **Route:** `/store-support/new`  ·  **Mockup:** `StoreSupport-New.dc.html`
- **Files:** app/store-support/new/page.tsx
- **Who opens it:** Store staff (their locations), admins.
- **Mockup drawn for:** store staff (the staff menu)
- **Counts:** 1 buttons · 1 links · 4 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Store support, title, sub.
2. Form: Location, What is it about?, Details, Photos, Send to support (then opens the new ticket).

**Buttons (1):**

1. “Send to support”: creates the store ticket and opens it

**Links (1):**

1. “Store support”: crumb → /store-support

**Inputs (fields, selects, checkboxes, radios, text areas, files) (4):**

1. “Location”: select (your locations)
2. “What is it about?”: select of store topics
3. “Details”: text
4. “Photos (needed)”: files (needed or optional by topic)

## Console · Support · Inbox

- **Route:** `/support`  ·  **Mockup:** `Support-Inbox.dc.html`
- **Files:** app/support/page.tsx; components/support.tsx
- **Who opens it:** Support agents, admins.
- **Mockup drawn for:** a support agent (the support menu)
- **Counts:** 0 buttons · 2 links · 2 inputs · 4 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Support, title; action Log a call or message.
2. Tabs New and open · Waiting for customer · Waiting for approval · Resolved; kind select; Mine only.
3. Table: Ticket (number, status), From (store tag + location for store tickets, name, phone), Category, Source, Priority, Age, First reply (countdown, red when overdue, Answered), Assignee (Me / name).
4. Count line; empty state.

**Links (2):**

1. “Log a call or message”: → /support/new
2. “RTT260000142”: ticket → /support/[id] (the row too)

**Inputs (fields, selects, checkboxes, radios, text areas, files) (2):**

1. “Customer and store”: kind select: Customer and store / Customer tickets / Store tickets
2. “Mine only”: checkbox

**Tabs and view switches (4):**

1. “New and open”: 
2. “Waiting for customer”: 
3. “Waiting for approval”: 
4. “Resolved”: 

## Console · Support · Ticket

- **Route:** `/support/[id]`  ·  **Mockup:** `Support-Ticket.dc.html`
- **Files:** app/support/[id]/page.tsx; components/support-ai.tsx (TriageCard, ThreadSummary, MessageTranslation, ReplyTranslation), support.tsx, ai.tsx, wallet-switch.tsx
- **Who opens it:** Support agents and admins (admins also see Decide links and pay refunds at once).
- **Mockup drawn for:** a support agent (the support menu)
- **Counts:** 30 buttons · 9 links · 36 inputs · 2 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Support inbox, ticket number, category · source · date · rating; status and priority tags.
2. Left, Conversation: AI thread summary; messages (customer grey, agent mint on the right, internal notes cream, system lines centred) with photos and Translate to English (AI); composer: Reply to customer / Internal note, Draft a reply (AI), AI draft frame, Reply for a situation, Template language, reply translation (AI), text, photos, Send reply / Add note.
3. Right: Ticket controls (status, priority, category, assignee, Assign to me, duplicate lookup, no-cancel note) · Customer (or Raised by for store tickets; repeat-claimant warning) · Order (items with reported/refunded marks, payment, times, events) · Playbook (steps, remedy, suggested amount) · Refund · Missing items (delivered) · Failed delivery (picked up / on the way) · Refunds and requests · Stock at the location · Order changes (earlier, read only) · Triage (AI) · Audit trail.

**Buttons (30):**

1. “Summarise this thread (AI)”: asks the AI for a summary *(shown when: summary on, 2+ messages)*
2. “Helpful”: summary: marks it helpful *(shown when: summary shown)*
3. “Not helpful”: summary: marks it not helpful *(shown when: summary shown)*
4. “Translate to English (AI)”: translates a customer message *(shown when: translation on)*
5. “Helpful”: translation: helpful *(shown when: translation shown)*
6. “Correct it”: translation: opens the box to correct *(shown when: translation shown)*
7. “Wrong”: translation: marks it wrong *(shown when: translation shown)*
8. “Save correction”: saves the corrected translation *(shown when: correcting)*
9. “Cancel”: leaves correcting *(shown when: correcting)*
10. “Draft a reply (AI)”: asks for an AI draft reply *(shown when: reply drafts on, replying)*
11. “Use this draft”: puts the draft in the reply box *(shown when: draft shown)*
12. “Reject”: rejects the draft *(shown when: draft shown)*
13. “Translate (AI)”: translates your reply *(shown when: reply translation offered (hidden today))*
14. “Use it in my reply”: puts the translation in the box *(shown when: translation shown)*
15. “Reject”: rejects the translation *(shown when: translation shown)*
16. “Send reply”: sends (or “Add note” for an internal note)
17. “Aashirvaad Atta · 5 kg”: stock: picks a product from the search *(shown when: searching)*
18. “Change”: stock: pick another product *(shown when: product chosen)*
19. “Record”: stock: records the change (“Send for approval” for stock left by an agent) *(shown when: assigned agent or admin, ticket open)*
20. “Change anyway”: stock: goes below what open orders hold *(shown when: below held stock)*
21. “Use this amount”: refund: amount = items chosen *(shown when: items chosen)*
22. “Pay refund”: pays the refund (“Ask for approval” when a rule needs it) *(shown when: customer tickets)*
23. “Refund (or send for approval)”: missing items: refunds and puts back in stock (admins: “Refund and put back in stock”) *(shown when: delivered order)*
24. “Send for approval”: failed delivery: asks an admin (admins: “Cancel as a failed delivery”), asks to confirm *(shown when: order picked up / on the way)*
25. “Suggest category and urgency (AI)”: asks the AI to triage *(shown when: triage on)*
26. “Accept”: sets category and priority as you (“Accept with my changes”) *(shown when: triage shown)*
27. “Reject”: rejects the triage *(shown when: triage shown)*
28. “Assign to me”: assigns the ticket to you *(shown when: not yours)*
29. “Look up”: finds the other ticket by number *(shown when: not linked)*
30. “Close as duplicate”: asks to confirm, closes as duplicate *(shown when: found)*

**Links (9):**

1. “Support inbox”: crumb → /support
2. “what arrived”: photo → full size
3. “Open order”: → /orders/[id]
4. “RT2611284826”: stock: an order holding the product *(shown when: below held stock)*
5. “Decide”: refunds and requests → /support/approvals *(shown when: admins, one waits)*
6. “Decide”: missing items → approvals *(shown when: admins, one waits)*
7. “Decide”: failed delivery → approvals *(shown when: admins, one waits)*
8. “RTT260000139”: found ticket → it *(shown when: found)*
9. “RTT260000139”: “Duplicate of …” → that ticket *(shown when: linked)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (36):**

1. “The atta packet is not in my bag”: translation correction box *(shown when: correcting)*
2. “Reply for a situation”: select: Item missing, Late delivery, Damaged item, Refund status, Payment problem, B2B shop issue (AI draft or fixed template) *(shown when: replying)*
3. “Template language”: English / Hindi (Latin) / Telugu (Latin) *(shown when: more than English offered (hidden today))*
4. “Translate my reply into”: language select *(shown when: hidden today)*
5. “In Latin letters (as the customer types)”: checkbox *(shown when: hidden today)*
6. “Hi Lakshmi, sorry”: reply / note text
7. “Choose files”: photos (up to 5)
8. “Product”: stock: search the catalogue *(shown when: stock card)*
9. “What happened”: stock: Goods received / Returned / Damaged or expired / Sent out / Stock left / Move *(shown when: stock card)*
10. “Quantity”: stock: quantity (“Stock left (counted)”) *(shown when: stock card)*
11. “To”: stock: target location *(shown when: Move to another location)*
12. “Supplier bill no.”: stock *(shown when: Goods received)*
13. “Unit cost (₹, optional)”: stock *(shown when: admins, Goods received)*
14. “Arrived cold? (Chilled)”: stock: Yes / No: refuse it *(shown when: cold item received)*
15. “Reference (optional)”: stock *(shown when: other kinds)*
16. “e.g. Delivery from Sri Traders”: stock: what happened (needed for agents) *(shown when: stock card)*
17. “Aashirvaad Atta”: refund: quantity per item *(shown when: order has items)*
18. “Amount (₹)”: refund amount
19. “Refund to”: refund: RATION wallet (while on) / Original / Coupon / Manual transfer
20. “Bank or UPI transaction reference”: refund: transfer reference *(shown when: Manual transfer)*
21. “Outside policy”: checkbox (note needed)
22. “Note (optional)”: refund note
23. “Toor Dal”: missing items: quantity per item *(shown when: delivered)*
24. “Refund to”: missing items: destination *(shown when: delivered)*
25. “Transfer reference”: missing items *(shown when: Manual transfer)*
26. “What you checked”: missing items note *(shown when: delivered)*
27. “Why”: failed delivery reason *(shown when: picked up / on the way)*
28. “The goods”: Came back: in stock / Lost *(shown when: picked up / on the way)*
29. “e.g. Called 3 times”: failed delivery: what happened *(shown when: picked up / on the way)*
30. “Category (edit)”: triage edit *(shown when: triage shown)*
31. “Priority (edit)”: triage edit *(shown when: triage shown)*
32. “Status”: Open / Waiting for customer / Resolved / Closed
33. “Priority”: Normal / High / Urgent
34. “Category”: this queue’s categories
35. “Assigned to”: agents or Unassigned
36. “Duplicate of ticket”: ticket number *(shown when: not linked)*

**Tabs and view switches (2):**

1. “Reply to customer”: composer mode
2. “Internal note”: composer mode

**AI items (all labelled AI on screen):**

- Thread summary (Helpful / Not helpful).
- Message translation (Helpful / Correct it / Wrong).
- Draft reply and situation drafts (Use this draft = accept, then edit; Reject); recorded as accepted or edited when sent.
- Reply translation (hidden today).
- Triage (Accept / edit / Reject; applied through the ticket’s own update as the agent).

**Looks broken, dead or hidden:**

- ReplyTranslation and the Template language select never show today: TRANSLATE_LANGUAGES / OFFERED_LANGUAGES hold English only (decided 25 Nov 2026).

## Console · Support · New ticket

- **Route:** `/support/new`  ·  **Mockup:** `Support-New.dc.html`
- **Files:** app/support/new/page.tsx; components/wallet-switch.tsx
- **Who opens it:** Support agents, admins.
- **Mockup drawn for:** a support agent (the support menu)
- **Counts:** 1 buttons · 1 links · 6 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb link Support inbox, title, sub.
2. Form: mobile number, Order number, Category, Contacted us by, What they said, refund choice (wallet on) or the wallet-off line, item hint, Log ticket (opens the ticket).

**Buttons (1):**

1. “Log ticket”: creates the ticket and opens it

**Links (1):**

1. “Support inbox”: crumb → /support

**Inputs (fields, selects, checkboxes, radios, text areas, files) (6):**

1. “Customer's mobile number”: number
2. “Order number”: text (needed for item problems)
3. “Category”: customer categories
4. “Contacted us by”: Phone / WhatsApp / Email
5. “What they said”: text
6. “If a refund is due”: Not asked yet / Back to how they paid / RATION wallet / Coupon *(shown when: wallet On)*

## Console · Support · Approvals

- **Route:** `/support/approvals`  ·  **Mockup:** `Support-Approvals.dc.html`
- **Files:** app/support/approvals/page.tsx; components/door.tsx (PenaltyFacts), support.tsx
- **Who opens it:** Admins only.
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 2 buttons · 2 links · 2 inputs · 2 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Support, title, sub.
2. Tabs Pending (N) · Decided; message after a decision.
3. Pending card: ticket link, kind, amount; refund: rule tags and facts (order total, claims, refund to, outside policy, items, asked by), note; other kinds: summary, order, paid in advance, refund to, asked by, raised by, penalty facts, note; lower amount, note, what approving does, Approve / Reject (or “you asked for this”).
4. Decided card: the same facts and the decision line.

**Buttons (2):**

1. “Approve”: approves (the full or lower amount), makes it happen *(shown when: not your own request)*
2. “Reject”: rejects (note needed) *(shown when: not your own request)*

**Links (2):**

1. “RTT260000142”: ticket → /support/[id]
2. “#RT2611274712”: order → its page *(shown when: request has an order)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (2):**

1. “Approve a lower amount (₹)”: amount *(shown when: refund or missing items)*
2. “Note (required to reject)”: text

**Tabs and view switches (2):**

1. “Pending (2)”: 
2. “Decided”: 

## Console · Support · Agents

- **Route:** `/support/agents`  ·  **Mockup:** `Support-Agents.dc.html`
- **Files:** app/support/agents/page.tsx
- **Who opens it:** Admins only (the shell sends others away).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 1 buttons · 0 links · 5 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: crumb Support, title, sub (how tickets are handed out).
2. Table per agent (and admins who worked as one): name, online / last seen; Customer tick + limit; Store tick + limit; When both; Save. Empty state.

**Buttons (1):**

1. “Save”: saves the row *(shown when: the row changed)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (5):**

1. “Customer”: handles customer tickets
2. “8”: customer ticket limit 0–100
3. “Store”: handles store tickets
4. “5”: store ticket limit 0–100
5. “Customer first”: When both: Customer first / Store first

## Console · Assistant (AI)

- **Route:** `/assistant`  ·  **Mockup:** `Other-Assistant.dc.html`
- **Files:** app/assistant/page.tsx; components/admin-assistant.tsx, prices.tsx (PriceSuggestionList), ai.tsx
- **Who opens it:** Admins (everything, photos), store staff and support agents (what their role allows).
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 20 buttons · 2 links · 9 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Page head: title “Assistant (AI)”, AI tag “it suggests; you decide”, sub.
2. Ask card: question box, microphone, photo of a bill/slip/price list (admins) with its kind and Remove, Read answers aloud, Ask, example chips.
3. Turns, newest first: “You: …” and an AI answer frame (reply, how it was written, figures table, tables, notes, Open …, drafts, price suggestions, a recommendation with editable lines and Accept / Reject, links, This is right / wrong).
4. Suggestions waiting for you (stored, not yet decided).
5. Off state.

**Buttons (20):**

1. “🎤”: speak (Stop while listening) *(shown when: browser can listen)*
2. “📷 Photo of a bill, slip or price list”: picks a photo (hidden file input) *(shown when: admins)*
3. “Remove”: removes the picked photo *(shown when: photo picked)*
4. “Ask”: sends the question
5. “Daily brief”: example chip: fills the box
6. “▸ Items below level (7)”: opens a table of the answer
7. “Open Failed deliveries”: goes to the page (recorded as accepted) *(shown when: answer navigates)*
8. “Copy and use”: copies the draft (recorded) *(shown when: drafts)*
9. “Save as Aashirvaad Atta's description”: saves through the product’s own edit *(shown when: product description / names)*
10. “Not useful”: drafts: reject *(shown when: drafts)*
11. “Accept”: price suggestion: sets the price *(shown when: price suggestions)*
12. “Edit”: price suggestion: own price *(shown when: price suggestions)*
13. “Reject”: price suggestion: reject *(shown when: price suggestions)*
14. “Not useful (close this answer)”: closes a price answer *(shown when: price suggestions)*
15. “Accept: create the draft purchase orders”: runs the console’s own action as you (“Accept as edited: …”) *(shown when: recommendation)*
16. “Reject”: recommendation: opens the reason box *(shown when: recommendation)*
17. “Reject”: confirms the rejection *(shown when: reason box)*
18. “Back”: closes the reason box *(shown when: reason box)*
19. “This is right”: marks the answer right *(shown when: plain answer)*
20. “This is wrong”: marks it wrong *(shown when: plain answer)*

**Links (2):**

1. “AI features”: → /ai *(shown when: feature off, admins)*
2. “Reorder suggestions”: answer links *(shown when: answer has links)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (9):**

1. “Ask, or tell it what you need”: question (Enter sends)
2. “Supplier bill”: what the photo is *(shown when: photo picked)*
3. “Read answers aloud”: checkbox
4. “Description (en)”: draft text, editable *(shown when: drafts)*
5. “42.00”: price suggestion: your price *(shown when: editing a price)*
6. “20”: recommendation line quantities / prices *(shown when: reorder, received goods, supplier prices)*
7. “Include this group”: merge duplicates: keep a group *(shown when: merge suggestion)*
8. “Rider”: rider for an order *(shown when: rider suggestion)*
9. “Why not? (optional)”: reject reason *(shown when: reason box)*

**AI items (all labelled AI on screen):**

- Every answer is an AI frame (title · provider). Recommendations: Accept / edit lines / Reject; price suggestions: Accept / Edit / Reject; drafts: Copy and use / Save / Not useful; answers: This is right / wrong.

## Console · Login

- **Route:** `/login`  ·  **Mockup:** `Other-Login.dc.html`
- **Files:** app/login/page.tsx; components/human-check.tsx, two-step.tsx; gate screens in components/shell.tsx
- **Who opens it:** Everyone signed out. Admins and accountants then pass two-step login.
- **Mockup drawn for:** no menu (stand-alone page)
- **Counts:** 7 buttons · 0 links · 5 inputs · 0 tabs

**Sections, in order (as drawn):**

1. Login card: logo, “RationMart Business Console”, “Staff, support and partner login”, Mobile number, human check (Turnstile, when set), Send OTP, I already have a code.
2. Code step: “Enter the code”, 6-digit OTP (error “That code did not match.”), Verify, Change number.
3. Two-step (admins, accountants): Enter your authenticator code (Verify) or Set up two-step login (steps, QR, key, code, Turn on two-step login).
4. Gate screens with Log out: Business accounts only, No location assigned yet, The Books are in Console 2 (also No B2B shops yet / No shop linked yet).

**Buttons (7):**

1. “Send OTP”: sends the login code (after the human check)
2. “I already have a code”: goes to the code step without a new SMS
3. “Verify”: checks the OTP *(shown when: code step)*
4. “Change number”: back to the number *(shown when: code step)*
5. “Verify”: two-step: checks the authenticator code *(shown when: admin with an authenticator)*
6. “Turn on two-step login”: two-step setup: confirms *(shown when: admin without one)*
7. “Log out”: gate screens *(shown when: not allowed / no location / accountant)*

**Inputs (fields, selects, checkboxes, radios, text areas, files) (5):**

1. “Mobile number”: 10 digits
2. “Verify you are human”: Turnstile check *(shown when: site key set)*
3. “6-digit OTP”: code *(shown when: code step)*
4. “6-digit code”: authenticator code *(shown when: two-step)*
5. “6-digit code”: setup code *(shown when: two-step setup)*

## Console · Extension pages (/x/…)

- **Route:** `/x/[...slug]`  ·  **Mockup:** `Other-ExtensionPage.dc.html`
- **Files:** app/x/[...slug]/page.tsx; extension/index.tsx (extensionPage)
- **Who opens it:** Console 2: the owner (Owner pages) and the accountant (Books). Console 1: anyone gets the empty state; no menu reaches it.
- **Mockup drawn for:** an admin (the admin menu)
- **Counts:** 0 buttons · 0 links · 0 inputs · 0 tabs

**Sections, in order (as drawn):**

1. No page head in the code (drawn here only to name it).
2. Empty state: “This page is not available here” / “This page is not answering right now”; spinner while checking. In Console 2 the matching owner or Books page renders here.

**Looks broken, dead or hidden:**

- In Console 1 this route only ever shows the empty state (extension none.ts has no pages); no menu links to it.

## Found while reading (broken, dead, hidden, unreachable)

1. `/orders/history` (All orders) has no menu item for admins or store staff; only the board's “All orders: search and export” button reaches it (support agents have it as “Orders”).
2. On All orders, the “Live board” button sends a support agent to `/orders`, which the shell does not let support open: they are bounced back to the inbox.
3. Store staff can open `/orders/checks`, `/orders/failed`, `/orders/door`, `/orders/history` by address (STAFF_PATHS allows /orders/…) though no staff menu shows them; checks and failed then say “Only admins see …”.
4. Support agents may open any one-segment `/orders/…` address (the shell's readsOrders test), so `/orders/checks` and `/orders/failed` open for them too and say “Only admins …”.
5. Hidden while English is the only offered language (OFFERED_LANGUAGES): the packer assistant's language select, the ticket's Template language select, and the whole reply translation box (Translate my reply into, In Latin letters, Translate (AI), Use it in my reply). Coded, never shown today.
6. `/x/[...slug]` in Console 1 can only show “This page is not available here”; no menu reaches it (it exists for Console 2).
7. “Order changes (earlier)” on a ticket is read-only history from before tickets stopped changing orders.
8. Photo orders: “Bill by total” (BillByTotal) is built but only used in the Partner area (byTotal=false on /ops/photo-orders).
9. Several actions use the browser's prompt()/confirm() for reasons (dues waive / paid in cash, fake location genuine / not confirmed, re-trip reject, cancel order, can't find, short pick): plain browser dialogs, not Console dialogs.
