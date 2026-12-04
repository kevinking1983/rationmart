# Inventory, 4 Dec 2026: what the builds of 3-4 Dec 2026 added (as built)

The builds of the approved mockups 10 and 11 and next-level points 18 to 26 (migrations 0148 to 0156, phone safety,
then the review's 0159). The boards are in `home-3dec.md`, `household-3dec.md` and `b2b-3dec.md`; this file lists
what the code now has, taken from each builder's before/after table, and where it differs from the boards. **Bold** =
a control (button, link, field, tab). No control was removed from any screen: every builder checked its pages
against this folder. App and website have the same controls unless noted; light and dark are the same screen.

**Not drawn on any board, so it goes into the next mockups: Console › Settings › Business Home** (the starting
profiles per type of business, section 6 below). It follows the look of the other Settings pages.

Also not drawn (no mockups were planned for the speed and checkout builds; they follow the Console's existing look):
Reports › Speed, the Speed targets card, the late-refresh banner, the "Orders without a rider" card and alerts, the
Business orders settings card, the Heavy orders card and the shop's Tax invoice card.

## 1. The intelligent Home (0148; boards `WhatChanged-Home`, `HomeFinal`, `WebHome`)

| Screen | Before | Now |
|---|---|---|
| Home (household, app and website) | the controls listed in `home-3dec.md` | every one kept, in the places of `home-3dec.md`. New: **List** (**Say it**, **Write it**, **Photo**; website **List ▾**), the hero's tiles, the side card's items, the chips, the categories grid copy with **See all categories**, **See all ›** on every row, **Shop 2-day**, **Browse all categories**, the floating **Back to top** pill, **Start a list** (new customers, opens `/monthly-list`) |
| Row page `/row/[kind]` (new, app and website) | – | the row's items with **ADD**; opened by each **See all ›** |
| View cart bar (app) / pill (website) | **View cart** | the same, plus the free-delivery line and bar (text) |
| Console › Settings › Home rows | 8 switches | 12 switches named after the places; new numbers (days a product counts as new, big-pack minimum, festival week days, backstop minutes); word lists (regional, different, big-pack departments); **the hero by the day** (words and tiles per kind of day); the package status; **Rebuild Home now**; Last changes |

Differences from the boards: the regional and "something different" rows come from the Settings word lists and hide
when nothing matches; the big packs' "2-day" tag shows only in 2-day; the savings card no longer says "Nice!" (it is
shared, so also on For you and Business).

## 2. A first monthly list in one minute (0149; boards `FirstList-App`, `FirstList-Web`)

| Screen | Before | Now |
|---|---|---|
| App · the questions `/monthly-list` (new) | – | **Back**; people **1 to 5**, **6+** (and a number up to 20); **Rice / Wheat / Both**; **Veg / Egg / Non-veg**; **Monthly budget (₹)** (optional); **Make my list** |
| App · Your monthly list | as in `household-3dec.md` | all kept; + **Mostly** and **Food at home** chips; **Add all to the 2-day cart** (was Add all to cart); + **Choose / Change location** (only with no store) |
| Website · `/account/plan` | Monthly budget, People at home, Suggest, − / +, Add all to cart, Save this list, Back to top | all kept; + the questions (visitors and customers with no list); + the two chip rows; **Add all to the 2-day cart**; + **Choose / Change location**; + **Switch to …** (a saved list of another section) |
| App cart · website checkout | – | one line: "14 items from your monthly list are in your 2-day cart." (text) |
| Console › Words, plan and freshness › Monthly ration plan: staples | Pause/Use, Remove per row; the add form | all kept; + **Edit** per row; + **For**, **Rice or wheat line**, three amounts; **Save changes** / **Cancel** while editing |

## 3. Heavy items to the door and the Console menu (0150; boards `Address-App`, `Address-Web`, `Console-Menu`, `Rider-Order`)

| Screen | Before | Now |
|---|---|---|
| App · Save / Edit address | as in `household-3dec.md` | + **Floor** (Ground, 1st … 30th) and **Lift in the building?** **Yes / No** (hidden for Ground) |
| Website · location box › Save address; Account › Addresses › Edit | as in `household-3dec.md` | + **Floor** (a list) and **Lift** (Yes / No) |
| Saved address lines (app: location, account, cart, order; website: location box, account, checkout, order) | the address | + "3rd floor, no lift" (text; nothing for old addresses) |
| Delivery app · order card, Deliver to | address, landmark, notes, **Navigate** | + "3rd floor, no lift, 32 kg" (gold when heavy) |
| Console · Riders › Vehicles and work | **10 min** greyed for autos and vans | **10 min** can be ticked for every vehicle |
| Console · Riders › Delivery rules | 5 cards + 3 own cards | + card **Heavy orders** (**Heavy order above (kg)**) |
| Console menu (every page, Console 1 and 2) | a folded group: title and one line of all its links | a folded group: title and **Show N ›**; open: the links as a list and **Show less**; every link kept |

Differences from the boards: the lift message "Choose Yes or No for the lift." is the builder's wording.

## 4. B2B ordering (0151; boards `B2B-Business`, `B2B-StandingSetup`, `B2B-StandingWeek`, `WebB2B-Standing`, `B2B-Checkout`, `B2B-NotHereYet`, `Rider-Order`)

| Screen | Before | Now |
|---|---|---|
| Business gate and Account › **Business details** (new row) | Business name, GSTIN, Save | + **Legal name**, **Type** (9 chips, must fill), **Same as the delivery address**, **Shop/building/street**, **City**, **PIN code**, **State**, days **Mon to Sun**, from / to, **+ Add another time**, **✕**; **Save** |
| Checkout "Your business" card | the name and GSTIN form | a summary with **Change** (the form when nothing is saved) |
| Account › **Standing orders** (new row; hidden in Easy mode and with B2B off) | – | opens the weeks ahead |
| Standing order set up (new) | – | day chips; **Every week / Every 2 weeks / Monthly on a date**; **Same list each day / A list per day**; − / + / × per item; **+ Add items** (**Find an item at this shop**, **Copy my Business cart**, **Copy order #…**); delivery time chips, **Change hours**; first order chips; **Pay at delivery / Prepaid online**; **Start the standing order** / **Save for good**; **Choose a shop** |
| The weeks ahead (new) | – | **Set up a standing order**, **Change**, **Skip**, **Undo skip**, **Change for good**, **Only this Monday / Every Monday / Cancel**, **Pause until**, **Start again now**, **Stop** (**Yes, stop it / Keep it**), **See the order ›** |
| B2B checkout | items, Your business, instructions, bill, address Change, Pay using, Send to the shop | all kept; + delivery time chips and **Change hours**; + Buy again row (**See all ›**, **ADD**); + coupons; + **Use RationMart wallet**; + **Pay online now** (only where the shop accepts at once); + the cancelling note |
| Order page (app, website) | **Order these again** (went to the current store) | it now fills the Business cart at that shop; + "Delivery time"; + "From your standing order" with **See the week ›** |
| "No business delivery here yet" (new) | – | **Your name**, **Mobile number**, **Business name** (optional), **Type** (optional, chips), **Your area**, the consent tick, **Privacy notice**, human check (website), **Tell me when**, **Shop 10 min ›** / **Shop 2-day ›**, **Change location** |
| Account › Notifications | – | "Business messages: Always on" (text, when a business is saved) |
| Delivery app · order screen and order tile | – | Business drop card (text); a **B2B · name** badge on the tile |
| Console › Settings › Orders and delivery › **Business orders** (new card) | – | message time, cut-off, lead minutes, days ahead, **Save**, Last changes |
| Console orders, order page, All orders, partner Orders | – | **Standing** tag, "Deliver …", "Receiving …" (text) |
| Console › Area waitlist | per area: download, queue | per area and tag: download, queue ("Business delivery is open" for business lists); **Business** tag; a Business column in Joined today |

Differences from the boards: on "No business delivery here yet" the type of business is chips (the board drew a
list) and "Your area" is a text field filled in with the place's name (the board drew a list).

## 5. Speed, phone safety and checkout (0152, phone safety, 0156; no boards)

| Screen | Before | Now |
|---|---|---|
| Console menu, Reports | its links | + **Speed** |
| Console › Reports › Speed (new) | – | each target green or red with this week's slowest 5% and the trend; the morning page and scorecard rows ("Report totals: time to build" when slow); the refresh state; the slow-question list with **Take the list now**; links to the two report pages and **Targets in Settings** |
| Console › Settings, Reports section | Morning levels, Scorecard targets | + card **Speed targets**: one field per target, the report-page limit, the alert minutes, **Save**, **Cancel**, a link to Reports › Speed, 2 × Last changes |
| Every Console page (admins) | the backup banner | + the late-refresh banner (only when a catalogue refresh is late), linking to Reports › Speed |
| Website · product page | a spinner while loading | the saved photo, brand, name and description with "Getting the price and stock at your store" while loading; every control as before once loaded |
| App · Account › Sign out (confirm) | **Cancel** / **Sign out** | the same buttons; the text names searches and saved photos and says language and theme stay |
| Website · Account › Sign out | the button | the same button; its tooltip updated |
| Website · cart drawer | lines, + / −, Remove, suggestions, **Go to checkout** | the same; + the busy line; **Go to checkout** greyed while riders are busy |
| Website checkout · app cart | as before | the same; while busy the line "All our riders are busy right now. Try again in about 10 minutes. Your cart is saved." and Place order greyed |
| Console · Control room | waiting orders, item cards, estimates | + red card "N orders without a rider" (order links, a link to the alert time) |
| Console · Dashboard › Alerts | low stock, codes, road map, cold waits | + the no-rider list with **Seen** |
| Console · Riders › Delivery rules › Riders | 4 rules | + **Alert when an order has no rider for (min)** |
| Console ringer | cold wait, road map | + "No rider yet" |

## 6. The Business Home (0154; boards `B2B-Home`, `B2B-HomeDark`, `WebB2B-Home`, `WebB2B-HomeDark`)

| Screen | Before | Now |
|---|---|---|
| Business Home (app, website) | the shop picker, then the old shared Home | the places on the boards; every old control kept or moved, as in the builder's table: header + the business name, the receiving line, the type's hint and **List**; the standing order card (**Change**, **Skip this one**, **See the week ›** / **Set one up**); the hero by type (4 tiles, **Take a look**, **All ›**); chips by type; side card "Fresh in today." (3 items, **Shop fresh ›**); the categories grid (**See all categories ›**); "Kitchen basics, a tap away." (**See all ›**, 3 group links, In one tap **Add to cart**, **ADD**); "Bulk packs for kitchens.", "Popular with … this week.", "New on the shelves.", "Good value this week.", "Brands in bulk." (each **See all ›**, **ADD**); the tax invoice banner (**See a sample**); the festival banner (**See the list**); **Back to top**, **Browse all categories**, the floating **Back to top**; **View cart** with the shop's minimum line |
| Console › Settings › Customers | Home rows, … | + card **Business Home** (six fields, **Save**, **Open the starting profiles ›**, Last changes) |
| **Console › Settings › Business Home** `/settings/business-home` (new; **not drawn: next mockups**) | – | a shop select; one card per type of business (tagged Estimate) with **Edit** (fields, chips and tiles boxes, item rows with **Remove** and **Add an item**, **Save**, **Cancel**); Changes |
| Console › Notifications › What it knows | topics with **Pause / Switch on**, **Edit** | + a **Business** tag; the editor gains **Who it reaches** for topics an admin made |

Left out on purpose (the board says household only): dishes, combos, Cook tonight and Family cart tiles, the
savings card, morning deliveries. Not on the B2B boards and not built: "Goes well with …" and "Recently viewed" (a
question for the owner). Not built: Account › Notifications "Business messages" row.

## 7. The GST tax invoice, What-if and the scorecard with B2B (0155; boards `B2B-Invoice`, `Reports-WhatIf`, `Reports-StoreScorecard`)

| Screen | Before | Now |
|---|---|---|
| Order page (app, website), B2B orders | – | **⤓ Download tax invoice** (app: opens a 5-minute link in the browser; website: saves the file) |
| Console › Order page | the bill and all actions | + a "Tax invoice" card with **⤓ Download tax invoice** (off until delivered), the number and date |
| Console › Shop settings | all cards | + a "Tax invoice" card: **Legal name**, **Invoice prefix**, this year's series, **Save** |
| Console › Orders history | all filters | the same; the store and B2B view can also come from the page address |
| Console › Reports › What-if | Fees, Riders, New store, Prices; typed question; results; Use this value; compare; Assumptions | + **B2B** tab; B2B result rows; **Use this value** for the B2B minimum and fee; four B2B assumptions |
| Console › Reports › Store scorecard | the store select; store cards; definitions | + B2B shops in the select; a "B2B shops" section (one card per shop, a link to its B2B orders); the B2B definitions |
| Console › Settings › Reports levels | 9 morning and 7 scorecard target rows | + 5 B2B target rows |
| Terms and privacy notice (app, website) | all sections | + one B2B section in each, marked as a draft for the lawyer |

## 8. The reviews (0157, 0158, 0159)

The three reviews changed no screen and no control: their fixes are in the database, one server function
(cloudflare-purge) and the two memory screens' refresh (no new control).
