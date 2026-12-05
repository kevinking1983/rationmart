# Inventory, 3 Dec 2026: Business (B2B) to the highest level

Drawn on the mockup boards of the B2B set (first board: `WhatChanged-B2B.dc.html`). New screens: the business details
form, the Business Home, standing orders (set up and the weeks ahead), the B2B checkout, the GST tax invoice with
"Download tax invoice" on the order page, and "No business delivery here yet". Updated in place (only the changed
parts, originals kept in `p32/before`): `Rider-Order`, `Reports-WhatIf`, `Reports-StoreScorecard`. **Bold** = a
control (button, link, field, tab). App and website have the same controls unless noted; light and dark are the same
screen. Never credit: online when ordering or at delivery.

| Board | Size | New / updated |
|---|---|---|
| `WhatChanged-B2B` | 1280 × 3950 | new |
| `B2B-Home`, `B2B-HomeDark` | 390 × 7030 | new |
| `WebB2B-Home`, `WebB2B-HomeDark` | 1280 × 6820 | new |
| `B2B-Business` / `WebB2B-Business` | 390 × 2060 / 1280 × 1180 | new |
| `B2B-StandingSetup` | 390 × 1940 | new |
| `B2B-StandingWeek` | 390 × 2050 | new |
| `WebB2B-Standing` | 1280 × 1750 | new |
| `B2B-Checkout` / `WebB2B-Checkout` | 390 × 2780 / 1280 × 1330 | new |
| `B2B-Invoice` | 1280 × 1070 | new |
| `B2B-NotHereYet` / `WebB2B-NotHereYet` | 390 × 1480 / 1280 × 840 | new |
| `Rider-Order` | 390 × 5270 (was 4460) | updated |
| `Reports-WhatIf` | 1280 × 2730 (was 1990) | updated |
| `Reports-StoreScorecard` | 1280 × 1630 (was 1240) | updated |

## Business details (B2B-Business, WebB2B-Business)

Before: the business name and the GSTIN. Now, in one card (opens from the Business gate the first time, the checkout's
"Your business" **Change**, and Account › **Business details**):

- Fields: **Business name**, **GSTIN**, **Legal name, as on the GST certificate**, **Type of business** (must fill; 9
  choices: Kirana / general store, Restaurant or hotel, Tiffin centre, mess or canteen, Bakery or sweet shop, Tea stall
  or cafe, Caterer, Hostel or PG, Office pantry, Other), billing address (**Same as the delivery address**, **Shop,
  building and street**, **City**, **PIN code**, **State ▾**), receiving hours (day chips **Mon** to **Sun**, **from ▾**,
  **to ▾**, **+ Add another time**).
- Button: **Save**. Messages: "Saved.", "Choose your type of business.", the GSTIN/state mismatch, "Add at least one day
  and time to receive deliveries."
- Inventory: app 3 buttons · 12 inputs; website 2 buttons · 12 inputs.

## The Business Home (B2B-Home, B2B-HomeDark, WebB2B-Home, WebB2B-HomeDark)

Before: the shop picker, then the shop's categories and products. Now the intelligent Home for a business (sample: a
tiffin centre in Kondapur). Places by the type of business, then by the business's own buying:

| # | Place | Decided by | Controls |
|---|---|---|---|
| 1 | Header: WHOLESALE FROM the shop, business name, receiving hours; switch; search; category strip | ours, by type | **Shop ▾** (eyebrow), **10 min / 2-day / Business** switch (Business on), search field (hint "Search for 'idli rava 25 kg'", changing), **List**, **Lens**, voice; category strip tabs; kept "Shopping at … **Change shop**"; website also **For you**, **Account**, **Cart** |
| 2 | Standing order card | its own order | **Change**, **Skip this one**, **See the week ›** (none yet: **Set one up**) |
| 3 | Hero by type "Fresh stock for breakfast kitchens." | by type | 4 tile links, **Take a look**, **All ›** |
| 4 | Side card "Fresh in today." | ours, per business | 3 item links, **Shop fresh ›** |
| 5 | Chips | by type | **Bulk packs**, **Rava and dals**, **Oil tins**, **Parcel packing**, **Cleaning**, **Sankranti** |
| 6 | Categories grid | by type, per business | one link per tile; **See all categories ›** |
| 7 | "Kitchen basics, a tap away." (Buy again, Business orders only) | per business | **See all ›**, 3 group links, **Add to cart** (Rava, urad dal and oil), **ADD** per card |
| 8 | "Bulk packs for kitchens." | by type, per business | **See all ›**, **ADD** per card |
| 9 | "Popular with Kondapur kitchens this week." | the area, by type | **See all ›**, **ADD** per card |
| · | Order your way (kept) | ours | **How it works ›**, **Snap your list**, **Paste any text**, **Talk to us**, **Find by photo** |
| 10 | Banner "A tax invoice with every order." | ours | **See a sample** |
| 11 | "New on the shelves." | per business | **See all ›**, **ADD** per card |
| 12 | "Good value this week." | per business | **See all ›**, **ADD** per card |
| 13 | "Brands in bulk." | per business | **See all ›**, a link per brand |
| 14 | Banner "Til, jaggery and oil tins for festival orders." | ours (festival weeks) | **See the list** |
| · | Console banners for the Business section (kept, while one is live) | ours | the banner's button |
| 15 | End "That's the whole shelf for today." | ours | **Back to top**, **Browse all categories**, **Request it**; floating **View cart** (with the shop's minimum); app bottom bar unchanged |

Notes on the board: the hero words for all 9 types; a strip with the bakery and kirana variants (words, tiles, chips,
grid order, row titles); a new business starts from a starting estimate per type (admins edit, marked "estimate");
left out on purpose (household only): morning deliveries, dishes, combos, the family cart, the monthly lists, the
savings card.

## Standing orders (B2B-StandingSetup, B2B-StandingWeek, WebB2B-Standing)

New. Opens from the Home card (**Set one up** / **See the week ›**), Account › **Standing orders**, and a past order's
**Repeat it**.

- Set up: day chips **Mon** to **Sun**; how often **Every week** / **Every 2 weeks** / **Monthly on a date**; **Same
  list each day** / **A list per day** (tabs **Monday**, **Thursday**); per item **−**, **+**, **×**; **+ Add items**,
  **Copy from a past order**; **Delivery time ▾** (inside the receiving hours), **Change hours**; **First order ▾**;
  payment **Pay at delivery** (cash or UPI at the door) or **Prepaid online** (UPI, card or netbanking, from the
  evening message; unpaid by delivery means pay at the door); "Never on credit."; **Start the standing order**.
- The weeks ahead: the lock-screen message "Monday's order: ₹18,420 · Change or skip by 9 pm."; the next order
  **Change this week**, **Skip this one**, **Undo skip**, **Edit for good**; each day's **Change**; the change dialog
  **Only this Monday** / **Every Monday**, **Save**, **Cancel**; **Pause** (dialog **Pause**, **Cancel**), **Stop**
  (dialog **Yes, stop it**, **Keep it**); delivered orders **Tax invoice ›**.
- It comes unless skipped; each order is made at that day's prices with that day's bill. (5 Dec 2026, standing build:
  the amounts are estimates until the bill is made just before the order leaves the shop, and the message reads
  "Monday's order: about ₹18,420"; see `standing-5dec.md`.)
- Inventory: set up 27 buttons · 2 links · 6 inputs · 2 tabs; the weeks 14 buttons · 3 links · 2 inputs; website 37
  buttons · 3 links · 7 inputs · 2 tabs.

## B2B checkout (B2B-Checkout, WebB2B-Checkout)

Kept: **Share cart**, the shop line, items (**Save for later**, **−**, **+**), Goes well with your cart (**See
them**), Your business (**Change**), delivery instructions (voice note, **Avoid calling**, notes), the bill,
Delivering to (**Change**), **Pay using**, **Send to the shop ›**. New:

- "Kitchen basics, a tap away." (Buy again from Business orders): **See all ›**, **ADD** per card.
- Delivery time inside the receiving hours: slot buttons, **Change hours**.
- Offers and coupons: applied coupon, **See all ›**.
- Bill lines for the coupon and the RationMart wallet; "Cancelling and refunds" note.
- Pay sheet: **Use RationMart wallet**; Pay online now **UPI**, **Debit or credit card**, **Netbanking**; Pay at
  delivery **Pay on delivery** (cash or UPI); **Done**. No credit option.
- Inventory: app 18 buttons · 11 links · 6 inputs; website 14 buttons · 10 links · 5 inputs.

## GST tax invoice (B2B-Invoice)

The order page (app and website) gains **⤓ Download tax invoice** (off, "Tax invoice after delivery", until
delivered). **Order these again** now fills the Business cart at that shop (was: the 10-minute store, a bug). Kept:
**Get help**, the shop's bill photo **View ›**, Standing order **See the week ›**. The invoice is a PDF (no controls):
number, date, seller and buyer GSTIN and legal names, billing address, place of supply, HSN, taxable value,
CGST/SGST (or IGST), totals, a tax summary per rate. Inventory: 5 buttons · 2 links.

## No business delivery here yet (B2B-NotHereYet, WebB2B-NotHereYet)

New. The Business section where no wholesale shop delivers; before the login and GSTIN gate, no login needed.
Fields **Your name**, **Mobile number**, **Business name (optional)**, **Type of business (optional) ▾**, **Your area ▾**
(website also the human check); **Privacy notice**; **Tell me when**; **Shop 10 min ›**; **Change location**. Messages:
"You're on the list for business delivery in Kondapur.", "You're already on the list", the one message "Business
delivery is open in Kondapur." Inventory: app 1 button · 3 links · 5 inputs · 3 tabs; website 1 button · 3 links · 6
inputs.

## Updated screens (only the changed parts)

| Screen | Before | Now |
|---|---|---|
| Rider-Order (delivery app) | address card: address, note, from the store, **Navigate** | every order: the line "3rd floor, no lift, 7 kg" (floor and lift from the address form, the weight from the items); a business drop (#B-2210): business name, **B2B** label, **Call shop**, "Receiving 6:00 to 9:30 am, Mon to Sat", due time, "Ground floor, 72 kg", Collect ₹6,190. +1 button (33 buttons · 1 link · 10 inputs) |
| Reports › What-if | Try a change without B2B | chip "B2B: minimum, delivery, prices, standing orders"; a B2B block (**Section**, **Shops**, **Minimum**, **Delivery**, **Oils in tins**, **Standing orders' share**); 4 B2B assumptions; saved idea F. +4 buttons, +7 inputs (18 buttons · 21 inputs) |
| Reports › Store scorecard | stores only | **Stores** select "All stores and B2B shops, side by side"; a "B2B shops" section, one card per shop: Confirm time, Fill rate, On time in receiving hours, Standing orders that came, Cancelled by the shop; **This shop's orders and log ›**. +2 links (6 links · 2 inputs) |

## Listed, not redrawn

Account (app and website): **Business details** and **Standing orders** rows; Account › Notifications gains the
Business messages. Console › Area waitlist: a **Business** tag and the type of business on "Tell me when" entries.
Console orders and the partner's Orders: **Standing** tag, receiving hours, the chosen time, the invoice link. Delivery
app lists: the **B2B** label and the floor/lift/weight line. Console › Notifications: Business topics. Not drawn: the
Console page for the starting profiles per type of business, and what a business sees while its GSTIN is checked.
