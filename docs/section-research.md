# RationMart: the research by section of the next-level doc (4 Dec 2026)

The owner asked (4 Dec 2026) for research "in the aspect of our next-level doc": section by section, A Finish what is
half-built, B New upgrades, C Speed, D Releases, E Accuracy, F Disaster, G Watching production, H Added in review,
I The move to Hostinger. Eight read-only helpers (one per section, H and I together) each did two jobs: **where every
point of the section stands today** in the code, and **what "next level" means for the section**, with new points.
I checked the main bug claims in the code myself. Nothing in the code was changed.

- New points: **208 to 286** in `docs/next-level-review.md`, each in its section (table at the end). Not decided.
- Bugs: **R49 to R78** in `docs/TODO.md` ("From the research by section"), plus the documents-step additions.
- Full tables, evidence (file:line) and reasoning: `docs/state-2026-12-04/sections/out-A.md` to `out-HI.md`.

## Where the points stand, section by section

| Section | Points checked | Built | Partly built | Not started | Decided not to, merged or kept as is |
|---|---|---|---|---|---|
| A. Finish what is half-built | 15 (1-9, 127-132) | 5 (1, 3, 7, 8, 9) | 1 (127) | 5 (128-132) | 4 (2 merged into 1; 4, 5, 6 rejected) |
| B. New upgrades | 33 (10-17, 133-157) | 3 (10, 14, 15) | 4 (140, 148, 150, 156) | 22 | 4 (11, 12, 13 rejected; 16 kept, 17 not now) |
| C. Speed | 45 (18-31, 72-86, 97, 99-112, 158) | 7 (18-22, 24, 25) and 26 A and C | 0 | 35 | 2 decided, not built (26 B measure first; 27 the pooler) |
| D. Releases | 25 (32-44, 87, 113, 114, 159-167) | 0 | 3 (33, 34, 36) | 22 | 0 |
| E. Accuracy | 25 (45-48, 88, 89, 115, 116, 168-184) | 1 (45, on 11 Nov) | 8 | 16 | 0 |
| F. Disaster | 16 (49-60, 98, 117, 185, 186) | 0 | 2 (51, 98) | 14 | 0 |
| G. Watching production | 17 (61-66, 90, 118-121, 187-192) | 0 | 2 (66, 120) | 15 | 0 |
| H and I. Review, the move | 18 (67-71, 91-96, 122-126, 193, 194) | 0 | 7 | 10 | 1 (91, KVM 8, decided) |

**What this says in one line per section:**
- **A:** what we decided to finish is mostly built; the six new points are not started.
- **B:** three upgrades are built (morning deliveries, Pricing and margins, standing orders); the rest is new.
- **C:** the speed work decided on 3 Dec is built (targets, measuring, Home packages, phone memory, checkout); the
  catalogue points are all still to decide.
- **D:** the release pipeline is almost all still to build; CI exists but stops nothing.
- **E:** each money function is careful on its own, but almost nothing checks the totals afterwards or compares with
  Cashfree or the bank.
- **F:** the nightly backup and its encrypted copy to the PC are well built; nothing else is, and the restore has never
  run on the real stack. Today a dead server means half a day to a day down the first time, and up to a day of orders
  lost (estimates from reading, not measured).
- **G:** almost every alarm is a Console page or a sound in an open tab; only an unaccepted order reaches a phone.
  Most failures would be found by a customer, rider or store calling.
- **H and I:** the server set-up exists; the move guide has four big holes (orders lost after the last backup, a long
  outage with no way back, everyone logged out, a second production left on the PC).

## Corrections to point texts (the points stay as written until the owner decides)
- **36** (demo store first): on one server new code reaches every store at once; only a Settings switch, or a test
  order on the demo store right after an update, can go first.
- **40** (orders never move between systems) contradicts the owner's approved rule that orders are pushed from the
  test system; the owner chooses (it could apply to the planned Release system only).
- **45** is built (11 Nov, commit b801612); the TODO and your-work lines are stale (documents step).
- **45 to 47** cite "rules 5, 6, 10" and "12 queries" from the owner's sample doc, which is not in the repo: they should
  be written into the review.
- **48** is now spread over 34, 41, 88, 115, 116, 171 and 184; **170** is the money half of **47**; **55** is part of
  **169**; **50, 60, 117, 186** are one drill plan; **49**'s targets need 52, 53 and 54 together.
- **66**: "the three alert rules" are not written down anywhere; the owner says which three.
- **91**: the move guide and TODO still offer KVM 4.
- **101**: "as 0158 did" is misleading: 0158 does not touch the offer job; the lock-up is still open (P1).
- **118** and **125** both ask for a free-disk alarm; **93**/**124** and **92**/**125** overlap; **96** repeats 22,
  25, 74, 85; **126** overlaps 89, 99, 104; **194** is R7; **70** is the "who" of 57.
- **120**: total time is already kept and shown on the slow list.
- **122**: at the move the three migration-only jobs will exist (the server runs every migration); the real gap is that
  a start never puts a missing job back.
- **127**: landmark, floor and lift are already kept with the address; only the rider note and the instruction tiles are
  typed again.
- **136**: a veg filter already exists on category pages too (0108:147).
- **138** cannot be done as written: the SMS text check refuses a message that ends with a variable
  (`SMS_VARIABLE_LAST`, 0111:465), and the order link would carry a 36-character id (DLT variables are usually capped
  at 30; confirm in the DLT portal).
- **140**: the server already draws the category page's title and description; only the body is browser-drawn.
- **142** repeats TODO L future item 19 (wave picking and loading by route).
- **150**: `notify_sends` (0143:559-581) already keeps each message per customer; build on it.
- **156**: government retail prices are already fetched (0078); only the weekly comparison is missing.
- **158** is too narrow: the bigger wait at start is the login key refresh, before the update check (point 225).
- **27, 63, 188** all promise "a push" to admins, but no phone channel for admins exists yet (point 267).
- The planned UptimeRobot monitors would not help much: `/terms` answers with the database down, `/auth/v1/health`
  checks only the login service, and `api.rationmart.in` answers 404 from the preview gate while the preview is on.

## Questions for the owner
Each question is now a **Decision needed:** line in its point in `docs/next-level-review.md`, asked when we reach
that point (owner, 4 Dec 2026).
1. Which phone channel should alarms use (point 267)? Sentry or our own error capture (point 62)?
2. Which "three alert rules" did point 66 mean?
3. Point 64's test orders: how are they kept apart from real ones, when Console 1 shows pushed orders as real?
4. Point 40 against the approved push of orders: which wins?
5. The machines: "the PC", "this laptop" and "the spare PC" in the docs: one machine or two? (Point 67.)
6. Point 218: a one-hour 2-day window from the released plan: does it fit "never show a guessed time"?
7. Point 234: keep the Home layout past 24 hours with prices hidden until fresh?
8. Point 265: a named deputy when the owner cannot be reached?
9. Where does push #0 happen after the move (point 279)?

## A proposed order for the move (point 71; a suggestion, not a decision)
1. Code ready for Linux (R56, points 92, 122, 125, 276, 277, 283). No server needed.
2. Decide where push #0 happens and the machines' roles (67, 279); name the trusted person (70).
3. Buy and harden (91, 281, 282, 286, 193, the clean snapshot of 117).
4. Install and rehearse on the real server, privately (123, 93, 124, timing for 117).
5. Cutover night (275), then retire the PC's production (278).
6. The first week of watching (95, 124, 89, 126).
7. Before applying: the Cashfree test rehearsal on the server (`docs/your-work.md:418`), review-check all ticked.
8. Launch: preview off, ordering open.

## The release process to aim for (section D, in short)
One way in for every change; the owner approves an exact release by its fingerprint; the server first, the apps
second; a release is not a launch (features ship switched off); roll forward by default; small and regular (one
planned release a week, on a quiet weekday afternoon, never the 1st to 5th of the month). The way back, fastest
first: switch the feature off; send the previous over-the-air update again; put the previous website and Console
builds back; roll forward with a fix; restore a backup only as the last resort.

## The new points (208 to 286)

| Point | Section | Helper's number | Point (short) |
|---|---|---|---|
| 208 | A | A-1 | Completeness checks in CI |
| 209 | A | A-2 | A "Built, waiting for you" card in the Console |
| 210 | A | A-3 | Test Set 1 brought up to the 3-4 Dec builds |
| 211 | A | A-4 | "Needs you today" lists everything waiting for a person |
| 212 | A | A-5 | What-if can try every value on Pricing and margins |
| 213 | A | A-6 | A browser journey for every built flow |
| 214 | A | A-7 | The "must watch" signals actually measured |
| 215 | A | A-8 | Estimates that hand over to real figures, a person pressing "Use the real figure" |
| 216 | B | B-1 | Refunds in minutes for small amounts, a Settings rule |
| 217 | B | B-2 | 2-day |
| 218 | B | B-3 | A one-hour 2-day window sent when the plan is released at 22 |
| 219 | B | B-4 | The rider's offer shows what the trip pays and how far it goes |
| 220 | B | B-5 | A fridge and freezer temperature log per store, with an alert when a reading is out of range |
| 221 | B | B-6 | A recall in one step |
| 222 | B | B-7 | Best-before dates shown on the delivered order |
| 223 | B | B-8 | Fill dark stores from the godown before ordering from suppliers |
| 224 | B | B-9 | 2-day orders paid for exactly what was delivered, by a UPI one-time mandate |
| 225 | C | C-1 | Open on the saved Home at once, without waiting for the login refresh and the update check |
| 226 | C | C-2 | Keep the Home package "unchanged" in the rush |
| 227 | C | C-3 | Coming back to the app fetches the order, tracking and rider screens once |
| 228 | C | C-4 | Measure what people feel |
| 229 | C | C-5 | A bare payment page for the app |
| 230 | C | C-6 | A short wait for UPI |
| 231 | C | C-7 | The product page and the order page draw at once from what the app already knows |
| 232 | C | C-8 | Faster packing |
| 233 | C | C-9 | One refresh plan for the rider phone |
| 234 | C | C-10 | Keep the Home layout beyond 24 hours with prices hidden until fresh |
| 235 | D | D-1 | Release candidates the owner approves by fingerprint, as pushes already are; production takes only that exact candidate |
| 236 | D | D-2 | Console 2 and the test tools released together with the main code |
| 237 | D | D-3 | A release is not a launch |
| 238 | D | D-4 | The app tells the server which build and over-the-air update it runs |
| 239 | D | D-5 | Each release lists the settings it needs |
| 240 | D | D-6 | A migration safety check in CI |
| 241 | D | D-7 | Open Console tabs and cached pages survive a release |
| 242 | D | D-8 | Store builds only from the released commit, through Play's test tracks and a staged rollout |
| 243 | D | D-9 | iPhone on the same release path before the App Store |
| 244 | D | D-10 | A "bad release" playbook |
| 245 | D | D-11 | Both apps bundled in CI on every change |
| 246 | E | E-1 | The database itself refuses a bill that does not add up |
| 247 | E | E-2 | One proof function used in four places |
| 248 | E | E-3 | Race tests |
| 249 | E | E-4 | A random day played through the real functions, then the proof |
| 250 | E | E-5 | Every Console button that adds money or stock is safe to press twice |
| 251 | E | E-6 | One order shows the same numbers on every screen and paper; one meaning of "sales" in every report |
| 252 | E | E-7 | A list of every money path, checked by CI, so a new money function cannot go in without a test |
| 253 | E | E-8 | Stock checked against the shelf |
| 254 | E | E-9 | A monthly match against the bank statement |
| 255 | E | E-10 | Cashfree's bank reference for each refund shown on the customer's order |
| 256 | F | F-1 | Back up every 4 hours in shop hours, so the worst loss drops from about a day to about 4 hours, until the running record |
| 257 | F | F-2 | A recovery mode after a restore |
| 258 | F | F-3 | One playbook per disaster, written for the server and printed in the recovery kit |
| 259 | F | F-4 | An honest "we are down" in the apps, from a note kept at Cloudflare |
| 260 | F | F-5 | Know within a day when a backup failed, not after 3 days |
| 261 | F | F-6 | A restore that works when the database is broken or full |
| 262 | F | F-7 | SSH to the server by key only; root's password only for Hostinger's browser terminal |
| 263 | F | F-8 | A disk budget inside the backup |
| 264 | F | F-9 | Catch silent database damage early |
| 265 | F | F-10 | When the owner cannot be reached |
| 266 | G | G-1 | One honest health answer |
| 267 | G | G-2 | One alarm book |
| 268 | G | G-3 | Server errors counted from what we already record, and the database's calls to our functions checked |
| 269 | G | G-4 | A store that cannot take orders during its hours is an alarm |
| 270 | G | G-5 | SMS and push delivery watched |
| 271 | G | G-6 | Silence is an alarm |
| 272 | G | G-7 | Each phone says which app version it runs |
| 273 | G | G-8 | A 5 am "ready for today" check before the morning round |
| 274 | H | HI-13 | The laptop set up as a shop-hours AI server |
| 275 | I | HI-1 | A cutover plan |
| 276 | I | HI-2 | Move the tunnel, not the addresses |
| 277 | I | HI-3 | Keep everyone logged in through the move |
| 278 | I | HI-4 | Retire production on the PC |
| 279 | I | HI-5 | The push across two machines, and where push #0 happens |
| 280 | I | HI-6 | Console 2 moves with production |
| 281 | I | HI-7 | SSH and ports locked from minute one |
| 282 | I | HI-8 | The server never falls off the private network |
| 283 | I | HI-9 | A settings file made for the server |
| 284 | I | HI-10 | Monthly updates for what Ubuntu does not update |
| 285 | I | HI-11 | The playbooks rewritten for the server |
| 286 | I | HI-12 | Never let the server lapse |
