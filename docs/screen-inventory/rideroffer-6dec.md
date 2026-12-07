# The rider's offer shows the distance and the pay (6 Dec 2026, build rideroffer, 0197, point 219; not drawn: next mockups)

The full-screen offer a rider gets when RATION gives them an order automatically ("New order for you", with the
accept timer) now says how far the trip goes and what it pays, as My tab counts pay. Worked out on the server
(rider_my_offers) and shown from memory only: the phone keeps nothing. The drop's area name only, never the address,
the customer's name or phone. Fixed rules (the rider pay rates in Riders › Delivery rules), nothing AI. The Console's
rider pages are unchanged (the same in Console 1 and Console 2).

| Screen | Before | Now |
|---|---|---|
| Delivery app › New order for you (offer) | card: PICK UP FROM, the store, #order · N items, Collect ₹… / Prepaid | + under a thin line: **To {area} · {km} km** (no area: "{km} km to the drop"); **You earn ₹{pay} (₹{drop} + ₹{km pay} for {km} km)** or **You earn ₹{pay} (the minimum)**; **+ ₹{tip} tip, all yours** when the customer gave a tip. A shop's own delivery partner (no tab) sees the distance and the tip, no pay line. Read aloud as one line by the screen reader |

Totals: 0 new pages, 0 new buttons, 3 new lines on one card; 0 new menu links.
