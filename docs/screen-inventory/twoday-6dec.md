# 2-day: change the slot, deliver again, and the delivery window (6 Dec 2026, build twoday, 0194, points 217 and 218; not drawn: next mockups)

2-day orders only. Point 217 (change the slot once; deliver in another slot when nobody was home) is built and Off
until the owner turns on the switch in Riders › Delivery rules › 2-day customers (it is on Built, waiting for you).
Point 218 (the delivery window from the released plan) is always on. Fixed rules the owner sets, nothing AI. Read from
the server each time (the phone keeps nothing). The Console's parts are built once in Console 1, so Console 2 has them.

| Screen | Before | Now |
|---|---|---|
| App › Order `/order/[id]` (2-day) | status card "Delivery slot: …"; the map while active | status card **Arriving Sat, 7 Dec, 8:30 – 9:30 am** and "From the delivery plan for your area…" (or "The plan for your area changed, so this time moved.") once a plan is released, until pickup; no released plan: the slot as before. The map shows only after pickup (live rider; never a straight-line guess). Switch On: card **Change delivery slot** ("You can change the slot once, until 8 pm, Fri 6 Dec.") → the free slots ("Few left") → **Move to this slot** (confirm) / **Cancel**; after: "Slot changed. It was …". Nobody home: card **We couldn't reach you**, "Choose another slot by … Redelivery fee ₹40, paid at the door.", "If you don't choose, the failed-delivery charge applies.", the slots, **Deliver in this slot · ₹40** (confirm); after: "We'll bring your order again: …" |
| Website › Account › Order `/account/orders/[id]` (2-day) | the same as the app | the same as the app (confirm dialogs in the browser) |
| App › Account › Messages, website › Account › Messages | | + messages "Your delivery time" (at the 10 pm release: "Your RationMart order comes tomorrow between 8:30 am and 9:30 am."), "New delivery time" (once, when a released plan moves it), "We couldn't reach you" (the redelivery offer); kind Order update |
| Console › Order `/orders/[id]` (2-day) | | + card **2-day delivery**: the slot, the window told to the customer (or "No released plan yet", or "Picked up: live map"), the slot change (from → to, when), the redelivery offer (fee, state, time to choose) |
| Console › Riders › Delivery rules `/riders/rules` | right column cards | + card **2-day customers** (`#two-day-customers`): the switch, the fee (₹), the time to choose (hours), the window width (minutes), **Change** → **Save** / **Cancel**, the setting's changes |
| Console › Support ticket, Failed delivery | | while the customer can still choose: "The customer can still choose another slot (redelivery). File the failed delivery once that time has passed." |
| Console › Home, Built, waiting for you | | + "2-day: change the slot once, and deliver again" (opens the card above) |
| Rider app › Order | Collect ₹… for COD | a prepaid order delivered again: Collect the redelivery fee |

Totals: 0 new pages, 2 new Console cards, 2 new customer cards (app and website, each), 1 new Settings card line on
Built, waiting for you; 0 new menu links.
