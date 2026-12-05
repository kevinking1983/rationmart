# Vegetarian home (5 Dec 2026, veg build, sunproj 0180, review point 136)

What the veg build added, taken from the code. Not drawn on any board yet, so it goes into the next mockups.
Built once in Console 1 (`apps/admin`), so Console 2 has it too.

| Screen | Before | Now |
|---|---|---|
| App › Account › What RationMart remembers | – | New card **Vegetarian home** (before "Items never to replace"): switch **My home is vegetarian** with "For Home, categories, search, suggestions, reminders and your smart monthly list."; when on: **Non-veg items** **At the bottom** / **Hide completely** and the note "Items without a veg mark count as non-veg, except things that aren't food (soap, cleaners, kitchenware)." Saved on the server with the customer's other choices |
| Website › Account › What RationMart remembers | – | The same card (before "Your shopping history"): checkbox **My home is vegetarian**, then the two choices as radio buttons and the note |
| App and website › Home | the store's rows and the categories grid in the customer's order | With the choice on: in every row, non-veg items (and items with no veg mark on shelves with food) after the others or left out; a brand with no veg products and a combo with any non-veg item likewise; shelves that only have non-veg at the store (Meat, Fish, Eggs...) last or left out of the grid; the row pages (**See all ›**) the same |
| App and website › a category page | "N items" | Non-veg after the rest or left out; when left out, a line under the filters "N non-veg items hidden. Your home is set to vegetarian in What RationMart remembers." (the item count shows what is left) |
| App and website › Search, suggestions (cart, item page, assistant, dishes, "because you bought"), the smart monthly list, reminders | – | The same rule, applied by the server (no new controls) |
| Console › Settings › Customers › **Vegetarian home** (new card, admins) | – | The catalogue's counts (products, marked non-veg, without a veg mark and how many of them count as non-veg), customers who chose each way (counts only); **Shelves without food** as chips with **×**; **Add a shelf without food** (a category select) and **Add**; **Save**; Last changes (log label "Vegetarian home (shelves without food)") |

Inventory: the app card 1 switch · 2 choices; the website card 1 checkbox · 2 radio buttons; the Settings card 1 select ·
2 buttons · one remove button per shelf.
