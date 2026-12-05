# 2-day sheets and the rider scorecard (5 Dec 2026, opsreports build, sunproj 0179)

What the opsreports build added (review points 142 and 143), taken from the code. Not drawn on any board yet, so it
goes into the next mockups. Built once in Console 1 (`apps/admin`), so Console 2 has all of it (the rider scorecard
with its real-figures filter). Nothing changes for customers or riders: no app screen changed.

| Screen | Before | Now |
|---|---|---|
| Console › Ops › **2-day plan** (`/ops/two-day`) | Plan card: text, Make the plan, Release to riders now | The plan card adds a line **Print:** with three link buttons **Pick list**, **Bag labels**, **Load sheets** (shown once the slot's plan is made and has routes), each to the print page |
| Console › Ops › 2-day plan › **print sheets** (`/ops/two-day/print?store=…&slot=…&sheet=pick\|labels\|load`, new; godown staff and admins) | – | Head (crumb link 2-day plan; godown, slot, when the plan was made, when riders leave) with **Print**; tabs **Pick list** / **Bag labels** / **Load sheets**; a red "Check before loading" box when an order of the slot is on no route (no bag label), an order on the plan is cancelled or in another slot (left off), or a route's stop arrives before the one before it. Pick list: Shelf, Item, Size, Pick, Orders, an empty Picked box (shelf order, no shelf last). Bag labels: one box per bag: order number, Route n · rider's first name, Stop n, **Bag 1 of 2**, godown and day (no phone number, no address). Load sheets: one card per route (route, rider, vehicle; stops, bags), Load, Stop, Order, Bags, Weight, Arrives, an empty Loaded box, last stop first; each route on its own printed page. Printing shows the sheet only |
| Console › Reports › **Rider scorecard** (`/reports/riders`, new, admins) | – | Head (sub with a **Settings** link). Card **Per rider**: **Week ▾** (this week and the 11 before), Console 2's filter; table Rider (link to the person), Offers sent, Missed, Waiting at the store (average, pickups, total minutes), Deliveries, On time (n of n, %), Rating (average, count), an "All riders" row; the definitions; a red box **Picked up without the rider's tap** with each order (link) and rider. Card **Online log**: **Day** (date), **Dark store ▾** (when more than one), Console 2's filter; 24 rows Hour, Riders online, On average, Orders in, with two thin bars (riders green, orders gold); the definitions and when the record began |
| Console › Settings › Orders and delivery › **2-day bags and the rider report** (new card, admins; also on Riders › Delivery rules) | – | A bag holds (kg), Reached the store within (m); **Change** / **Save** / **Cancel**; last changed by whom; a link to Reports › Rider scorecard; Last changes (log label "2-day bags and the rider report (bag size, reached the store)") |
| Menus | – | Reports › **Rider scorecard** (after Store scorecard). The print page is reached from Ops › 2-day plan (store staff and admins) |

Inventory: the 2-day plan card +3 links; the print page 1 button · 1 link (crumb) · 3 tabs (and the order numbers as
text); Reports › Rider scorecard 3 inputs (Week, Day, Dark store) · rider and order links · 2 Console 2 filters; the
Settings card 3 buttons · 2 inputs · 1 link.
