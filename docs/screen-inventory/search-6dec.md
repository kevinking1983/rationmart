# Search measured, and AI words for searches that find nothing (6 Dec 2026, search build, sunproj 0191)

What the search build added (review point 148), taken from the code. Not drawn on any board yet, so it goes into the
next mockups. Built once in Console 1 (`apps/admin`), so Console 2 has all of it. The customer app and the website
look the same: every add to cart now records where it came from (no control added or moved).

| Screen | Before | Now |
|---|---|---|
| Console › Reports › **Search quality** (`/reports/search-quality`, new page, menu item after Unmet customer demand) | – | Filters: Period (24 h / 7 / 30 / 90 days), Location, tabs **Customers** / **Business shops**. Stats: Searches, Found nothing (%), Found only items out of stock (%), Typed again within 2 minutes (%), Led to an add (%). Cards: Adds to cart by where they came from (Search, Home, Mira, Dishes, Lists, Elsewhere, with bars), Adds from search by position (1, 2, 3, 4 to 5, 6 to 10, 11 to 20, 21 and after), Searches that found nothing (table; link **Customer words ›**; when the AI has suggestions waiting, a link "N word suggestions"), Adds from Home by place, Searches typed again (First typed, Then typed, Times). Plain counts, no AI |
| Console › Admin › **Words, plan and freshness** › Customer words | add form, Find a word, table with Remove | + **Last changes** (logged as "Customer words": added, changed or removed, by hand or an AI suggestion accepted, under the admin) |
| Console › Admin › **Words, plan and freshness** › **AI words for searches that find nothing** (new card under Customer words) | – | line with the AI's mode (link **AI features**) and last run; link **Search quality ›**; each suggestion in the AI frame (AI badge): "“tomoto”: searched N times, found nothing", "Add tomato (English) meaning tomato", Why, method and date, **Accept**, **Edit** (→ Customer's word, Language, Means, Show as name, **Add this word**, **Cancel**), **Reject**, Note; **Show decided in the last 30 days** (accepted / edited / rejected, who and when) |
| Console › Settings › Reports › **AI words for searches that find nothing** (new card) | – | Run every (days), Searches from the last (days), Searches looked at each time, Searched at least (times), Closeness to suggest a word (%); links **Words, plan and freshness** and **AI features**; **Save**, **Cancel**, Last changes |
| Console › Admin › **AI features** | 24 features | + **Words for searches that find nothing** (runs in RATION's database, no provider to choose), Off at first |

Inventory: Search quality 0 buttons · 2 links · 2 inputs · 2 tabs; Customer words + 1 button (Last changes); AI words
card 2 links, 1 toggle button and per suggestion 3 buttons · 1 input (+ 2 buttons · 4 inputs while editing); the
Settings card 5 inputs · 2 buttons · 2 links.
