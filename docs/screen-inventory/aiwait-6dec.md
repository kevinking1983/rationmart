# AI suggestions waiting for you, and What-if in pieces (6 Dec 2026, aiwait build, sunproj 0196)

What the aiwait build added (review point 149; To-discuss #317 and #318), taken from the code. Not drawn on any board
yet, so it goes into the next mockups. Built once in Console 1 (`apps/admin`), so Console 2 has all of it. Nothing
changes in the customer app, the website or the rider app.

| Screen | Before | Now |
|---|---|---|
| Console › Admin › **AI waiting for you** (`/ai/waiting`, new page, menu item after AI features) | – | Head with the AI badge ("it suggests; you decide"), links **Settings** and **AI scorecard**; "N waiting, the oldest for …"; one card per feature (AI badge, name and count, "Oldest waiting …"), the oldest first, each a table: Waiting since, What (the suggestion in a line: prices, ideas, store, words, advice), Asked by (or "The AI's timed job"), Expires, **Open …** (goes to the page where a person accepts, edits or rejects it: Inventory › prices, Notifications › Add, Shelves, Words, plan and freshness › word suggestions, Login codes, Assistant). Up to 100 a feature, then "The oldest 100 of N are listed". Empty: "Nothing waiting for you." Nothing is decided on this page |
| Console › Morning page › **Needs you today** (Checks) | – | + "N AI suggestions waiting for a person to decide", the oldest waited, link **Waiting for you** (`/ai/waiting`); only on the all-stores view |
| Console › Settings › Reports › **AI suggestions nobody decides** (new card, `#ai-waiting`) | – | Expired after (days), 14 at first, 3 to 90; **Change**, **Save**, **Cancel**; links **AI scorecard**, **Waiting for you**; Last changes (logged as "AI suggestions nobody decides") |
| Console › Admin › **AI scorecard** | Suggested, Accepted, Edited, Rejected … | + column **Expired** (share of the feature's suggestions nobody decided in time) and its line in "What the columns mean" |
| Console › Admin › **AI features** (recent suggestions) | pending, accepted, edited, rejected, failed | + status **expired** (grey) |
| Console › Admin › Notifications › Add (AI ideas, decided summary) | accepted / rejected | + "N expired" |
| Console › **Shelf guide** (AI shelf guide) | | + status "Expired: nobody decided it in time"; the page opens on the store in the link (`?store=`) |
| Console › **Inventory** | | opens on the store in the link (`?store=`) and scrolls to the AI price suggestions (`#prices`) |
| Console › Reports › **What-if** | one request; 500 weeks could stop with "Check your internet connection" | Simulated weeks 500 at first, 10 to 1,000; under Run: "Sent in parts of 100 weeks, then added together: 500 weeks take a few seconds."; while it runs "Working: X of Y parts done…"; a try the server cannot take: "This try was too big: use fewer weeks."; the values changing while it ran: "The values changed while the try ran. Try again." Same answer as one run, one try counted against the limits |

Inventory: Waiting for you 2 links + per suggestion 1 button (Open); the Settings card 1 input · 3 buttons · 2 links;
Needs you today + 1 link; What-if unchanged controls (1 status line).
