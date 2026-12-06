# Unfinished parts of approved points (6 Dec 2026, leftovers build, sunproj 0185)

What the leftovers build added or changed on screens, taken from the code. Not drawn on any board, so it goes into
the next mockups. Built once in Console 1 (`apps/admin`), so Console 2 has all of it.

| Screen | Before | Now |
|---|---|---|
| App › cart › "Who is this for?" sheet (someone else, a point chosen or answered) | the point and the receiver | + **Floor** (Ground, 1 to 30) and, above the ground floor, **Lift? Yes / No**; a point answered with a floor fills them in |
| Website › checkout › Who is this for? (someone else, a point chosen) | the point and the receiver | + the same **Floor** and **Lift** (must-fill before paying: "Choose the floor (Ground if it is a house)." / "Choose Yes or No for the lift.") |
| App and website › "Ask them for their location" page (`/where/…`, the receiver's) | the point, the landmark, share my phone | + **Floor** and **Lift**; saved with the point and copied onto the one-time address |
| Delivery app › Pool | the tile's distance and money | + the order's weight row ("About 24 kg", "(some items without a weight)") and, for a heavy order, "· heavy order: for an auto or a van first" in gold; a bike's claim of a heavy order while an auto or a van is free nearby says why it was refused |
| Console › Riders › re-trip check card | the check | + "(some items without a weight)" and a note when a heavy order is on a bike |
| Console › Orders › **All orders** › Export CSV | the order columns | + **Standing order**, **Deliver from (India time)**, **Deliver to (India time)** (filled for business orders) |
| App and website › a delivered Business order (not a standing one) | – | **Repeat it** (website: **Repeat it as a standing order**) opens the standing order setup with that order's items (from the same shop; another shop's items are not carried over and it says so) |
| App and website › Account › Notifications (a business) | Order updates, Offers, "Business messages always on" | + **Business messages** switch (season and festival orders, new stock at your shop); the line says the standing order's evening estimate and order updates always come |
| App and website › Business Home › "See a sample" | a sheet listing the invoice's parts | opens the sample tax invoice PDF (`/sample-tax-invoice.pdf`, a made-up shop) in the browser |
| App and website › Account › Refer a friend; the share message | a discount on the friend's first order | "{reward} in your RationMart wallet for both of you once their first order is delivered" (the amount from Settings › Referral reward) |
| Console › Settings › Referral reward | the amount fields | + a preview of the invite the customer shares, with the saved amount |
| Console › Dashboard › Alerts | – | the late catalogue refresh is an alert ("Catalogue pages: N changed pages have not been cleared at Cloudflare…", a **Reports › Speed** link, **Seen**), opened and closed by the minute job; the banner on top of every Console page is gone |
| App › first monthly list | three lines named "Spices" | **Tamarind**, **Chilli powder**, **Turmeric**; the answers are kept through the login (on the phone, one day) |

Inventory: the address parts 2 inputs each (Floor, Lift); Notifications 1 switch; the order page 1 button (app) or 1
link (website); the Referral reward card's preview no control; Alerts card rows as the other alerts (Seen).
