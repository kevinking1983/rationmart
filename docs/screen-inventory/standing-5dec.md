# Standing orders seen ahead (5 Dec 2026, standing build, sunproj 0173)

What the standing build added, taken from the code. Not drawn on any board yet, so it goes into the next mockups.
Built once in Console 1 (`apps/admin`), so Console 2 has all of it.

| Screen | Before | Now |
|---|---|---|
| Console › Ops › **Standing orders** (`/ops/standing`, new, admins) | – | Head with a **Settings** link; a cream card while standing orders are off (with a **Settings** link); 4 stats (Running, Coming in 7 days, Next 7 days estimate, Evening message and cut-off); filters **Shop ▾** (all shops or one), **Day ▾** (any day or Monday to Sunday), **Status ▾** (Running, Paused by the business, Paused: standing orders are off, Stopped); tabs **Standing orders** / **Coming days (8 weeks)**; the estimate note; the list (shop, business, days, delivery time, how it pays, status tag, next date, next amount "About ₹… (estimate)"); the coming days by date (orders, not coming, the day's amount), each row's business, delivery time, items, amount ("About ₹… (estimate)" or "₹… (bill)" with the evening's estimate under a bill), status tag and the order's number (a link to the order) |
| Console › Partner › **Standing orders** (`/partner/standing`, new, the shop's owner and staff) | – | The same for the shop picked in the header (no Shop filter, no shop column, the order number without a link) |
| Console › Settings › Orders and delivery › **Standing orders** (new card, admins) | – | On or Off, last changed by whom and when, how many set up and from how many businesses, **See them** (to Ops › Standing orders), **Turn off** / **Turn on** (each asks first, in the Console's dialog), Last changes (log label "Standing orders (on or off)") |
| Console › Settings › Business orders | text: "The bill uses the delivery day's prices" | text: the evening estimate; the bill is made just before the order leaves the shop; other business orders billed when ordered |
| Menus | – | Ops › **Standing orders** (admins); the shop partner's first group › **Standing orders** (after Photo orders) |
| App and website › Account › Standing orders | each day "₹… at today's prices"; "the bill can differ if prices change" | each day "About ₹… (estimate)" until billed, then "₹… (bill)"; a sent day says the bill is made when it leaves; a cream note while standing orders are off, and no **Set up a standing order** then; the change sheet "Estimate at today's prices: ₹…" |
| App and website › standing order setup | Prepaid online "from the evening message; if unpaid by delivery, pay at the door" | Prepaid online "when the bill is made as it leaves the shop, or pay at the door"; the prices note says the amounts are estimates |
| App and website › Order page (a prepaid standing order on its way, billed) | – | Card "Your bill: ₹…", the line "The bill was made as your standing order left the shop. Pay online now, or at the door (cash or UPI).", **Pay now · ₹…** |
| Messages (the business's phone) | 7 pm "Monday's order: ₹18,420" | 7 pm "Monday's order: about ₹18,420", "Estimate at today's prices; the bill uses the prices when it leaves the shop."; new: the bill of a prepaid one ("Your bill: ₹…"), "Standing orders are paused", "Standing orders are back" |

Inventory: Ops › Standing orders 2 links · 3 inputs · 2 tabs (and the order links); Partner › Standing orders 2 inputs
· 2 tabs; the Settings card 2 buttons · 1 link; the order page card 1 button.
