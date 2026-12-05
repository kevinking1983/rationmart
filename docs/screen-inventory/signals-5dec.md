# Signals and real figures (5 Dec 2026, signals build, sunproj 0181)

What the signals build added (review points 214 and 215), taken from the code. Not drawn on any board yet, so it goes
into the next mockups. Built once in Console 1 (`apps/admin`), so Console 2 has all of it; Console 2's real-figures
filter also sits beside the real figures (Pricing and margins, Business Home).

| Screen | Before | Now |
|---|---|---|
| Console › Reports › **Speed** | targets, report pages, slow questions, the refresh state | + card **Signals: when to build the next upgrade** (after the targets): one row each for Report pages (point 23), Repeated searches (point 27) and Place-order's share of checkout (point 26 B), with what is measured, this week's figure, the trigger line, a tag (Time to build this upgrade / Under the line / Too little data to judge yet) and the open alert (since when, seen); link **Lines in Settings ›** |
| Console › Settings › Reports › **Speed targets** | targets, report-page limit, purge alert minutes | + 3 fields: Repeated searches: line (%), Place-order's share of checkout: line (%), Fewest samples before a signal counts (same **Save** / **Cancel**, logged under "Speed (report pages, catalogue purge alert, signal lines)") |
| Console › **Dashboard** › Alerts (admins) | low stock, login codes, payments, store ops, cash | + speed-signal alerts: "Time to build this upgrade: …", the figure and its line, **Seen**, a link to Reports › Speed. Closes by itself once the signal is back under its line |
| Console › Admin › **Pricing and margins** | the sections' values | under Morning stop cost and Bags' cost: a **Guess** / **Real figure** tag, "Guess ₹20, real average from 34 delivered morning doors in the last 40 days: ₹26" (or how far the data is from enough) and **Use the real figure** (asks first in the Console's dialog); + card **Bag purchases** (Bought on, Bags, Paid (₹), Note, **Add**; the list with **Remove** (asks first); Last changes); Console 2: the real-figures filter in the head |
| Console › Settings › **Business Home** (`/settings/business-home`) | item rows: Item, Words, Usual amount, At the shop now | under each Usual amount: the Guess / Real figure tag, "Guess 25 kg every 7 days, real middle from 3 businesses of this type in the last 90 days: 50 kg every 10 days" and **Use the real figure**; Console 2: the real-figures filter in the head |
| Console › Settings › Stock and freshness › **Shelf life by kind** | Kind, Days (Save), Where it comes from, Reviewed, Remove | under each row's days: the Guess / Real figure tag, "Guess 180 days, real middle from 5 batches received in the last 40 days: 110 days" and **Use the real figure** |
| Console › Settings › Reports › **Real figures** (new card) | – | Stop cost and shelf life: days looked back; Business profiles: days looked back; Fewest orders for a real cost; Fewest businesses for a real profile item; Fewest batches for a real shelf life; **Save**, **Cancel**, Last changes |
| Reports (admins) | – | a cream **Uses a guess** line, with links, while an estimate is not the real figure: Morning page (Per store, yesterday: bags' cost), Morning deliveries (Per store: break-even from the stop cost), the order's True profit card (bags' cost), Profit by location (bags' cost), What-if Assumptions (stop cost, bags' cost), Freshness and wastage and Supplier scorecard (shelf-life rows) |

Inventory: Speed's Signals card 1 link; Speed targets + 3 inputs; each alert 1 button · 1 link; each real figure 1
button; Bag purchases 4 inputs · 1 button and 1 button a row; Real figures 5 inputs · 2 buttons.
