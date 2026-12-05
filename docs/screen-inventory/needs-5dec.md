# Needs you today grouped, Built waiting for you (5 Dec 2026, build needs, 0178; not drawn: next mockups)

Plain figures from the database, nothing AI and nothing that changes anything: both cards only show. Admins;
Console 1 builds them, so Console 2 has them (the needs lines are today's work, so Console 2's real-figures lists do
not change them).

| Screen | Before | Now |
|---|---|---|
| Console › Morning page `/morning` | card **Needs you today**: up to five lines, each a link (**Approvals**, **Roster (2 day)**, **Purchase orders**, **Low-stock levels**, **Failed deliveries**, **Morning pick list**) | card **Needs you today**, grouped, the most urgent group first, a group only when it has something: **Money** (failed refunds, customers' dues, B2B prices held by the 30% check, cash handovers not confirmed in time, cash above the limit), **Orders and delivery** (refund and missing-item approvals, failed deliveries, B2B orders not confirmed in time), **Stock** (low stock, supplier orders due, transfers not received, transfer gaps, out of stock while packing), **Customers** (support tickets past their first-reply time), **Stores** (paused stores), **Checks** (all stores only: Pricing and margins values to review, account deletions past their date, catalogue pages stuck at Cloudflare). Each line: the words with its count (and rupees on money lines), "oldest waiting …" (red from 2 days) and **Open <list> ›** to that list already filtered; "Nothing is waiting for you" when empty |
| Console › Home `/` | Today's numbers, live board, alerts | + card **Built, waiting for you** (owner and admins; hidden when nothing waits): **Switched off** (each ready feature that is Off, what it does, **Turn it on ›** to its Settings card or page), **AI features** (one line naming those Off, **AI features ›**), **Timed jobs** (not set up / paused / last run failed, or one line when the database has no timed jobs; **Cloud server ›**), **Server functions not deployed** (**Cloud server ›**), **Keys** (Missing only, never a value; **Cloud server ›**); a note when the server's check does not answer |
| Support › Approvals `/support/approvals` | all waiting | + `?view=refunds` / `?view=failed_delivery`: only those, a "Showing only" line with **Show everything** |
| Support inbox `/support` | | + `?view=overdue`: tickets not resolved (any status) past their first-reply time with no reply yet, **Show everything**; choosing a tab clears it (rv-ops review) |
| Inventory › Low-stock levels `/inventory/levels` | | + `?store=`: that store picked |
| Stock › Checks `/stock/checks` | | + `?store=` and `?view=out_of_stock`: only the out-of-stock-while-packing reports, **Show everything** |
| Buying › Purchase orders `/buying/orders` | | + `?view=due` (and `?store=`): only orders due and not received, **Show everything** |
| Stock › Transfers `/stock/transfers` | | links open `?view=on_the_way` / `?view=gaps` (existing filters) |
| Ops › Cash `/ops/cash` | | + `?view=unconfirmed` (handovers not confirmed in time, all locations) / `?view=over` (riders and stores above the limit), **Show everything** |
| Stores › Store log `/stores/log` | | + `?view=paused`: only paused stores in the busy section, **Show everything** |
| Pricing and margins `/pricing` | | + `?view=to_review`: only the values still to review, **Show everything** |
| People › Account deletions `/people/deletions` | | + `?view=late`: only requests past their date, **Show everything** |
| Orders › All orders `/orders/history` | | + `?view=b2b_waiting`: B2B orders waiting for the shop's confirmation |
| At the door `/orders/door` | | the Dues card can be linked (`#dues`) |

Totals: 2 cards (1 replaced, 1 new), 0 new pages, 0 new menu links; about 14 new "Show everything" buttons.
