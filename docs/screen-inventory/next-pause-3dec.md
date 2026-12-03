# Inventory, 3 Dec 2026 set: the screens the decisions of 30 Nov to 3 Dec add or change

Drawn on the mockup boards of the 3 Dec set (first board: `WhatChanged-3Dec.dc.html`). New screens are listed in full;
changed screens list only what is added or reworded (everything else on them is unchanged and stays in the other
inventory files). **Bold** = a control (button, link, field, tab). Counts as drawn on each board.

## Menu (Console 1 = Console 2; admin menu)

New links (shown on the new boards with a NEW tag; the shell section in `console-operations.md` lists them too):

| Group | New link | Route (proposed) | Who |
|---|---|---|---|
| Main, first | **Morning page** (admins land here after logging in; Dashboard one click below) | `/morning` | admins |
| Main, after Sections | **Area waitlist** | `/waitlist` | admins |
| Ops | **Morning deliveries** | `/ops/morning` | admins; store staff for their stores |
| Ops | **Morning pick list** | `/ops/morning/pick-list` | admins; store staff for their stores |
| Reports, after Profit by location | **Store scorecard** | `/reports/scorecard` | admins |
| Reports | **What-if** | `/reports/what-if` | admins (Console 2: the owner) |
| Admin, after Words, plan and freshness | **Notifications** | `/notifications` | admins |
| Admin | **Pricing and margins** | `/pricing` | admins |

The menu drawn on the new boards is the code's menu today (it includes All orders, Throw out and Freshness and wastage,
which the 28 Nov boards did not show) plus these links.

## Console · Admin · Notifications (`/notifications`) · boards `Console-Notifications-*.dc.html`

Who: admins. **Tabs (9):** Overview, What it knows, Serving now, What it has learnt, Outside its boundary, Add a topic,
Phrase library, Rules, Admin messages.
- **Overview:** **From**, **To**, **Store**, **Topic**; stats (sent, opened, bought after, customers in a window, phones
  that can get them, admin messages); By topic table (kind: we start / they wait for); By store table (held for store
  hours); sent each day line; **How these figures are worked out ▾**.
- **What it knows:** Topics table (its boundary): topic, when it applies, what it may mention, approved phrases (count and
  one example), where a tap opens, status, sent · opened · bought; per row **Pause** / **Switch on**, **Edit**; card
  action **Add a topic**. Messages customers wait for (Back in stock, order updates; read only).
- **Outside its boundary:** the list of what it never does (read only).
- **Serving now:** **day and store** select; stats (windows open, scheduled today, sent today, held for store hours);
  table of what goes next (time, topic, store, customers, items, phrase, status). Counts only, no names.
- **What it has learnt (AI label):** totals only: stats, table per item group (habits learnt, usual gap, windows open,
  bought in the window, stopped, learnt again). No search by customer, no download.
- **Add a topic:** **Topic name**, **When it applies**, **From**, **To**, **Time of day**, **Where a tap opens**, what it
  may mention (6 **checkboxes**), **First phrases** (section 8 check shown), **Save topic (starts paused)**, **Cancel**.
  Suggestions (AI label): each with **Accept** (off when the phrase fails the check), **Edit**, **Reject**; link
  **See the log**.
- **Phrase library:** **Find a phrase**, **topic** select, **status** select; table (phrase, topic, kind, section 8,
  added by, sent, opened) with **Edit**, **Retire**; Add a phrase: **Phrase**, **Topic**, **Kind**, **Check against
  section 8**, **Add to the library** (off until the check passes); link **Design guide, section 8 ›**.
- **Rules:** The window (**A habit needs at least**, **Window opens before**, **Habit changed after**, **Adjust the gap
  for pack size**); Pacing (**Messages per occasion, at most**, **Least time between two messages**, **Never the same
  hook twice in a row**, **Group a customer's items**); When it may send (**Only while the store is open**, **Morning
  occasion**, **Weekend occasion**, **Month: first days**, **Festival: days before**); each card **Last changes ▾** and
  **All changes to this setting ›**; Where a tap opens (read only); **Save rules**, **Cancel**.
- **Admin messages:** Audience (**segmented**: all, a store's area, a section, buyers of a category; **Store's area**,
  **Section**, **Category**), **Message**, **A tap opens** (two selects), When (**Send now / Later**, **Date**,
  **Time**), preview; **Review and send**, **Save draft**, **Cancel**; the confirmation box (**Go back**, **Yes,
  schedule it** / **Yes, send now**); sent and scheduled table with **Cancel** on a scheduled one.

## Console · Morning page (`/morning`) · `Console-Morning.dc.html`
Who: admins (Console 2 with its real figures). Store buttons **All stores**, **Madhapur dark store**, **Kondapur dark
store**, **Gachibowli godown**; nine number tiles (red with one line when past the owner's level); Needs you today (each
line a link: **Approvals**, **Roster (2 day)**, **Purchase orders**, **Low-stock levels**, **Failed deliveries**,
**Morning pick list**); Per store table (**Open ›** per store); **Levels in Settings ›**. Counts: 4 buttons · 10 links.

## Console · Reports · Store scorecard (`/reports/scorecard`) · `Reports-StoreScorecard.dc.html`
Who: admins. **Weeks**, **Stores**; **Targets in Settings ›**; one card per store (7 measures, colour dot, 8-week line,
last week) with **This store's orders and log ›**. Counts: 0 buttons · 4 links · 2 inputs.

## Console · Reports · What-if (`/reports/what-if`) · `Reports-WhatIf.dc.html`
Who: admins; Console 2 the owner. Change type chips (one control); **Section**, **Stores**, **Delivery fee**, **Free
delivery from**, **Small cart fee**, **Minimum order**, **Or type it** (AI reads it into the fields), **Simulated
weeks**, **Try it**; results (AI label, ranges) with **Save this result**, **Use this value…**, **Try another**; the
confirmation box (**Go back**, **Yes, change them**); Assumptions table (**Edit** on each assumption), **Save
assumptions**, **Back to the test set's patterns**; Saved ideas (a **checkbox** each), **Compare the ticked ones**,
**Delete**. Counts: 14 buttons · 14 inputs.

## Console · Admin · Pricing and margins (`/pricing`) · `Console-PricingMargins.dc.html`
Who: admins. Sections 10-minute, 2-day, B2B, Morning deliveries, Shared values; each card **Change** (opens it for
editing: each value a field, **Save**, **Cancel**), **Add a store override**, **Last changes ▾**, **All changes to this
setting ›**; each value tagged "to review". The What-if banner (**Use these values…**, **Not now**) only when What-if
sent a value. Counts as drawn: 17 buttons · 5 links (fields appear when editing).

## Console · Ops · Morning deliveries (`/ops/morning`) · `Console-MorningDeliveries.dc.html`
Who: admins; store staff for their stores. Stats; Bookings: **store** select, **status** select, **Phone or booking
number**, **Download CSV**, table (no cancel: paid upfront); Per store (links **Tomorrow's pick list ›**, **Morning
settings ›**); Items on the morning list (**Remove** each, **Add a product**, **Add**). Counts: 8 buttons · 2 links · 4 inputs.

## Console · Ops · Morning pick list (`/ops/morning/pick-list`) · `Console-MorningPickList.dc.html`
Who: admins; store staff. **Day**, **Store**, **Print the bag labels**, **Download CSV**; stats; Totals table (short
items in red); Bags by round and door (**round** segmented). Counts: 2 buttons · 3 inputs.

## Console · Area waitlist (`/waitlist`) · `Console-Waitlist.dc.html`
Who: admins. Stats (incl. "We're now open" queued); **Find an area or pincode**, **Download all (CSV)**, table per area
with **Download** each; Joined today with **Delete** (confirm); Daily limit: **Numbers a phone or computer may add a
day**, **Save**, **Last changes ▾**, **All changes to this setting ›**.

## Customer app and website

- **Phone notifications** (`Phone-Notifications.dc.html`): no controls of ours; the notification itself opens what the
  topic says. No Fewer/Stop buttons.
- **Morning deliveries · Booking** (app `Morning-Booking`, website `WebMorning-Booking`): **Back**; how many (1 day,
  3 days, 7 days, 10+; one control); which days (pattern, one control; day **chips**); **Starts**; each item **− / +**
  or **ADD**; the fee line; **Continue to pay** (app) / **Pay** with **UPI / Card / Netbanking** (website).
- **Morning deliveries · Calendar** (app `Morning-Calendar`, website `WebMorning-Calendar`): month calendar (days
  tappable); for the picked day **Skip this day**, **Add items**, **More of an item**, **Switch pattern** (website also
  **Add an extra day**); More of an item (**− / +**, **Pay ₹…**); An extra day (**Day**, **Add …**); Switch pattern
  (pattern control, **Switch to …**).
- **Account › Morning deliveries** (app `Morning-Account`; website `WebMorning-Calendar` right side): **Open the
  calendar**, **Change items**, **See the photo ›**, **Something missing or not fresh?**, **Book again**. The Account
  boards gain a **Morning deliveries** row in Your shopping.
- **Morning deliveries · Payment** (`Morning-Payment`): **Back**; **UPI / Card / Netbanking**; **Pay ₹…**; after
  paying **See the calendar**.
- **Join the list without a login** (app `Waitlist-App`, website `Waitlist-Web`): **Your name**, **Mobile number**,
  **Your area**, human check (website), **Privacy notice** link, **Join the list**; messages for joined, already on the
  list, a wrong number, the daily limit.
- **Order tracking** (`Track-Order`): **Back**, **Re-centre**, **Tap to open the map**, **Call**; lines "About 6 min ·
  1.8 km by road" (or "1.2 km away"), "1 stop before yours", "Last updated location 4:58 pm".
- **Shared view** (app `Track-Shared-App`; website `Track-Shared-Web` without a login): **Back** (app), the map with
  **Re-centre**, status, progress, lines; **Shop on RationMart**; website keeps **Open in the app**.

## Delivery app · Morning round · `Rider-MorningRound.dc.html`
**Back**; route map; the door in hand: **Take the photo at the door**, **Navigate**, **Can't reach the door**; bottom
**Done · door N** (on after the photo).

## Changed screens (only the additions)

- **Search** (app and website): the "Ready for you" row with **ADD** when opened from a message.
- **For you**: the smart monthly list (each item **− / +**, **See all**, **Add back**, **Add** for the season extras,
  **Approve and add to cart**, **Edit**); the first card reworded.
- **Home** (app light and dark, website): wording; the Opening soon strip (**Join the list**); the Morning deliveries
  card (**Book**).
- **Cart / checkout** (app and website): **Carry bags · ₹5** checkbox (ticked by default); bill lines Delivery (free
  from ₹349), Carry bags, Small cart fee; minimum order message.
- **Cook tonight**: one line reworded.
- **Order page** (`Orders-Order`): bill line "Carry bags" (was "Handling fee"); new card **Money on this order**
  (admins only, no controls).
- **Profit by location** (`Reports-Margin`): True profit per order card: **sort** select, **Download CSV**, an order
  link per row, **Show 50 more**. Counts now 3 buttons · 5 links · 4 inputs.
- **Settings › 2. Orders and delivery**: the Morning deliveries card (**Delivery window from**, **… to**, **Changes
  close at**, **Orders and pick list made at**, 3 store **checkboxes**, end-message **checkbox**, links to the item list
  and Pricing and margins, **Save**, **Last changes ▾**, **All changes to this setting ›**). Counts now 12 buttons · 9
  links · 22 inputs.
- **Riders › Delivery rules**: the penalty text names the carry-bag charge (no control change).
- **Delivery app · A delivery**: the line "No bags: hand over from the box" when bags were unticked (no control).
