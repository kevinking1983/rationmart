# Service: the scorecard and the role-by-role map

AI at RATION recommends and serves; people decide (CLAUDE.md). These two pieces say how well it serves,
and where it does not serve yet.

## The service scorecard

Per assistant (each AI feature), over the last 30 days, from `ai_recommendations`. The database's
`admin_ai_scorecard(p_days)` (migration 0091, admins only) and `scorecard.py` (the workshop's morning
report, from the analytics store or the twin) use the same definitions:

| Column | Meaning |
|---|---|
| suggestions | suggestions made in the period |
| task completion | share the assistant answered (not failed) |
| decided | share a person accepted, edited or rejected |
| acceptance | of those decided, share accepted or edited: the person used it |
| accepted as is | of those decided, share accepted unchanged |
| AI time | the model's answer time (median) |
| person's time | from the suggestion to the person's decision (median minutes) |
| complaints | rejections with a note (the person said what was wrong), per 100 suggestions |

A Console card can read `admin_ai_scorecard` as it is (not built in this batch: see the map, owner,
"Decides what AI to trust"). On the twin the scorecard recovers the planted acceptance rates
(`ai/tests/test_service.py`).

## The role-by-role service map

`service_map.json` is the data: every role, each daily moment, which AI features serve it today (keys
of `ai_features`) and the gaps, with the batch of the AI programme (docs/TODO.md A14) meant to close
each. `python3 -m ai.service.servicemap --check` fails when a registered feature is on no moment or the
map names one that does not exist, so a new AI feature has to be placed on the map. After changing the
JSON, `python3 -m ai.service.servicemap --write` remakes the table below.

<!-- service map: made by servicemap.py --write -->
| Role | Moment | AI serves today | Gaps | Batch |
|---|---|---|---|---|
| Customer (household) | Opens the app and looks for something | AI search, Lens: find products by photo, Find a product from a photo | meaning-based search and a product graph; personal ranking and home rails | D |
| Customer (household) | Builds the basket | Voice ordering, Shopping list to cart, Reading list photos | next-basket suggestions; 'running low' reminders; recipe and meal baskets | D, H, I |
| Customer (household) | Checks out and waits for the order | Delivery-time estimate | a per-order delivery time; proactive delay messages | E, K |
| Customer (household) | Something went wrong (missing, late, damaged) | nothing yet | one help assistant across the apps (agents' drafts exist; refunds stay with people); complaint-photo checks | H, K |
| Customer (household) | Comes back next week | nothing yet | churn and win-back offers (a person approves each campaign); lifetime value | D, I |
| B2B shop owner | Places the weekly stock order | Voice ordering, Shopping list to cart | a suggested order from the shop's own history | D |
| B2B shop owner | Asks about a bill or delivery | nothing yet | the service-layer assistant, later on WhatsApp | H |
| Packer (dark store) | Packs an order | Packer assistant | a packing check by camera | F |
| Packer (dark store) | Puts stock away and finds items | Shelf guide | shelf counting by photo | F |
| Packer (dark store) | Learns the job | nothing yet | staff coaching from the day's mistakes | J |
| Rider | Picks up and delivers | Rider assistant | routing for grouped trips; accent-tuned speech | E, F |
| Rider | At the door (cash, no answer) | Rider assistant | - | - |
| Rider | Plans the shift | nothing yet | surge prediction and staffing suggestions (a manager sets the roster) | E |
| Store or godown manager | Morning: what to order | Demand forecast, Assistant: purchase orders to place | machine-learning and deep forecasts with festivals, salary days and weather (the twin's planted truths show the gain); replenishment and transfers between stores; expiry risk | B |
| Store or godown manager | Goods arrive | Supplier bill reader, Assistant: delivery slips and supplier price lists | bill matching; produce grading at intake | J, K |
| Store or godown manager | During the day: how are we doing | Unusual-pattern alerts, Delivery-time estimate, Admin assistant | shrinkage and fraud signals | E |
| Store or godown manager | Near-expiry stock | Assistant: price cuts and price changes | markdown optimisation; assortment per store | B, C |
| Support agent | A new ticket arrives | Ticket triage, Ticket translation | - | - |
| Support agent | Picks up a long thread | Ticket thread summary | - | - |
| Support agent | Replies | Support reply drafts, Ticket translation | memory of the customer with consent | H |
| Support agent | Decides a refund | nothing yet | complaint-photo checks as information (refunds stay with people) | K |
| Buyer and pricing admin | Sets prices | Assistant: price cuts and price changes, Price sensitivity, Government market prices, Price review from the web | cross-price effects; offer uplift and bundles; a pricing policy learned in the twin | C |
| Buyer and pricing admin | Talks to suppliers | Admin assistant, Assistant: delivery slips and supplier price lists | supplier scorecards from the twin's reliability truths | B, J |
| Buyer and pricing admin | Keeps the catalogue | Admin assistant, Words for searches that find nothing | product descriptions, tags and translations drafted for review | I |
| Operations admin (control room) | Watches the day | Unusual-pattern alerts, Delivery-time estimate, Ask your data, Admin assistant | early warnings per area (the company-health cockpit) | N |
| Operations admin (control room) | Plans the reminders | Notifications: topic and phrase ideas | - | N |
| Operations admin (control room) | Keeps the system safe | Login-code advice | account security signals; incident diagnosis | K, L |
| Owner | Weekly review | Ask your data, Admin assistant, What-if estimates | the consultant: weekly board review, scenario planner; where to open next | G, I |
| Owner | Decides what AI to trust | nothing yet | the service scorecard on a Console page (the data is there: admin_ai_scorecard); the workshop's champions and drift in the Console | A, N |
| Accountant (CA) | Month end | nothing yet | GST help and odd entries flagged for the CA | J |
| Developer (building and running RATION) | Before an update | nothing yet | every update run through simulated days in the twin; persona testers in the twin | L, M |
| Developer (building and running RATION) | When something breaks | nothing yet | incident diagnosis | L |
<!-- end of the service map -->
