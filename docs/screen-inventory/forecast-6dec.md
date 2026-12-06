# 6 Dec 2026, build "forecast" (0188; points 144 and 147), as built

Console 1 only (Console 2 shows the same pages for the owner, its Real figures filter on Reports › Forecast and What
to buy as before). No new page and no new menu link. Not drawn on any board yet, so it goes into the next mockups.

| Screen | Before | Now |
|---|---|---|
| Console › Reports › Forecast, the AI frame | method (day-of-week and smoothing over 56 days), as of | + the method's name (ses_dow_cal_v2) and a sentence with the Settings values: "N% more on days 1 to D of the month and F% more of a festival's own items on the B days before it, until it has learned the real lift from orders" |
| Console › Reports › Forecast, Items table | Item, Next 7 / 14 days, A day, Error, Bias, Days out, Looked for while out | + under the item: **More expected: month start, Diwali** (gold) when its next 14 days are lifted |
| Console › Reports › Forecast, the item card | Next 7 days, Error, Bias, By weekday | + **Month start (days 1 to 5): ×1.09, learned from this location** and **Diwali on 2026-11-08: ×1.50 on the days before it, from Settings** (learned from this item / this location / from Settings) |
| Console › Buying › What to buy | table Item, Supplier, Available, On order, …; reason line | + a line "N falling short before the supplier can deliver · N with morning deliveries already booked (counted)" with **Only what falls short** / **Show all lines**; + column **Booked** (units booked for morning deliveries in the lead time and cover) with a red **N short** under it; the reason adds "; N booked for morning deliveries (M more than usual)" and "; N short before the supplier can deliver". Opens filtered from `?view=short&store=` |
| Console › Morning page › Needs you today, Stock | low stock, supplier orders due, transfers | + **N items falling short before the supplier can deliver** with up to five lines "Item at HYD01, 12 short"; Open → What to buy at the store with the most, on Only what falls short |
| Console › Settings › Stock and freshness | … Low-stock levels | + card **Forecast: month start and festivals** (AI mark): Month start: days 1 to (5), Month start: more by % (30), Festival: days before it (3), Festival: more by % (50), Learn the month start after (90 days), Learn festivals after (365 days); Save / Cancel; the settings log under it. +6 inputs |
