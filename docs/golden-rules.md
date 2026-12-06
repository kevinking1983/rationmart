# RationMart: The golden rules

4 Dec 2026 · copy of the Claude Doc: https://claude.ai/artifact/MfCYTg7wBzHbtBwxw94dG8

## How to read this

A golden rule is a rule that wins over everything else: a plan, a brief, a quick fix, or an idea from a helper. Only the owner can change or remove one, and only in their own words.

- **Company rules** are set for the whole company and live in the project's CLAUDE.md, so every builder reads them first.
- **Owner's rules** were set by the owner in our talks; each one says the date it was set.
- **Special permissions** are one-off exceptions the owner gave for a single task (for example, the pooler switching itself on). They cover that task only and are never copied to another.

When two rules seem to clash, the stricter one wins and we ask the owner. A copy of this doc lives in the repo at docs/golden-rules.md, so any future session can read it.

## Company rules

Two company rules sit at the top of CLAUDE.md and bind every builder, helper and reviewer.

### 1. AI never decides

AI recommends and serves; a person decides. "AI" means any language model, forecasting or analytics model, or scoring, bought or built.

|  | What AI may do | Examples |
| --- | --- | --- |
| Serve | Give information and drafts straight away | search results, delivery estimates, product text, translations, answers, forecasts, alerts, draft replies |
| Recommend only | Store a suggestion that waits for a person to Accept, Edit or Reject | refunds, order changes, stock entries, supplier orders, prices and offers, blocking an account, assigning a rider |
| Never | Apply its own output | no auto-apply of anything that changes money, stock, orders, prices, accounts or people |

- **Accepting uses the human path:** the same function a person calls, logged under that person, never under the AI.
- **No write access:** AI runs with its own database role. It reads what it needs and writes only to its recommendations record (what, why, which service and version, status, who decided and when).
- **Labelled:** every AI suggestion is marked AI on screen, with Accept / Edit / Reject.
- **Not AI:** fixed rules the team sets in Settings (auto-assign the nearest online rider, cancel an unconfirmed B2B order on time) are allowed automation.
- **Privacy:** phone numbers, addresses and other personal data stay out of AI prompts unless the feature needs them; consent follows the DPDP Act.

### 2. Console 1 and Console 2 are the same Console

Console 2 is Console 1 plus the owner's tools, nothing else.

- **Only in Console 2:** creating orders (and simulations, edits, voids and restores where its rules allow), plus the filters and real figures that go with them (its own and pushed orders left out).
- **Everything else is shared:** pages, reports, assistants, guides and settings. A feature built once in Console 1 is in Console 2 too.
- **Never** build a Console 1 feature separately for Console 2, or leave one out of it. Production's Console 2 is its own build of Console 1 with the owner extension.

## Product, words and design rules

The golden rule for words (2 Dec 2026): every message we start is indirect and neutral, about the store, the day, the season or the food, never about the person's habits.

### The words rule

| Never say | Say instead (the kind of line) |
| --- | --- |
| "you usually", "we noticed", "based on your orders" | about the store or the day: "Fresh mangoes came in this morning." |
| day counts, "top-up", "running out", "Running low?" | about the season or the food |
| "Order again", "Your list is ready", "items you need" | a neutral row title |
| pressure: "hurry", "last chance", "only 2 left" | nothing: no invented urgency |
| guilt: "we miss you" | nothing |

- One short warm sentence; no exclamation marks; no capitals for emphasis.
- Messages the customer is waiting for (order placed, rider near) are clear and direct.
- Every place on Home and the website counts as a message we start: hero, tiles, row titles, chips, banners, search hints (3 Dec 2026).
- Business (B2B) messages follow the same rule in plain business words (3 Dec 2026).
- Phrase library: only approved sentences are sent. AI may suggest a sentence, never send its own words (2 Dec 2026).

### Screens and design

| Rule | Set | Lives in |
| --- | --- | --- |
| Value first: the top of every screen and the first places in a row are for what helps the customer shop, save and come back; settings live in Account > Settings | 28 Nov | docs/design-system.md |
| Never empty: a row with too few items hides itself, title too; no blank boxes, no white space at the end (Console too) | 28 Nov | docs/design-system.md, docs/console-parts.md |
| Attractive but never untrue: only claims the data backs ("Lowest in 30 days" only from price history; "Packed today" never for packed goods) | 27-28 Nov | docs/design-system.md |
| One design, both places: the website has what the app has | 28 Nov | docs/design-system.md |
| Dark mode: one set of screens, two colour sets; the layout never changes; dark mode is never promoted on Home | 28 Nov | docs/design-system.md |
| Gold surfaces take dark text, never white | company | README.md |
| No photo, never seen anywhere: a product without a photo is hidden on the website, both apps, search, B2B shops and default lists | 26 Nov | migration 0108 |
| Photos are copied into our own photo store, never linked to another site | 25 Nov | docs/TODO.md |
| English only on screen; Telugu and Hindi are not mentioned until they are perfect | 25 Nov | migration 0096 |
| Owner settings go in a settings table with a Console page, never as hard-coded numbers | Nov | build briefs (COMMON.md) |

### Brand and trademark

- "RationMart" everywhere; RationMart™ until registered, ® only once granted; "a brand of Z Rainbow Pride Private Limited" (26 Nov).
- The trademark coin is used exactly as registered: never redrawn, recoloured, cropped or stretched; no text around it, nothing over it; clear space around it; at least 32 px (28 Nov).

### Mockups and redesigns

- Golden rule for mockups (2 Dec): only affected screens are updated; new boards only for new screens; nothing is redrawn from scratch; every button, link, field and tab stays; changes across many screens go on one "What changed" page.
- No control may disappear in a redesign: each build checks a before/after table against docs/screen-inventory (28 Nov).
- Inspiration screenshots give layout ideas only, never the look, colours, brand or words (28 Nov).

## Safety, privacy and secrets

The owner's phone rule (3 Dec 2026): nothing sensitive is kept on the phone, and a CI test (scripts/phone-safe.test.mjs) fails the build if anyone breaks it.

### The phone rule: three levels

| Level | What | Examples |
| --- | --- | --- |
| 1. Never on the phone | anything personal | phone numbers, login codes, full addresses, order history, bills, wallet, payments, GSTIN and business details, chats, personal Home, the customer details in the rider app |
| 2. Only in the locked safe | what the app needs to stay logged in | the login key, the exact delivery pin |
| 3. Normal storage | nothing personal | the store's public info, cart items, recent searches, language, theme |

- Personal photos are never saved; they live in memory only.
- Logout wipes everything except language and theme. Android backups are off.

### Keys and secrets

- Keys are typed by the owner into settings files, Console settings or websites, **never in chat**, never in code, never committed. This covers the Supabase service key, database password, Cashfree and Razorpay secrets, the MSG91 key, the tunnel token, the Firebase service account, EXPO\_TOKEN, the Cloudflare token, ORDER\_NUMBER\_KEY and DATA\_GOV\_IN.
- Never committed: test-env.env / test.env, testers.csv, .workdir/secrets.json, google-services.json, the Firebase service account file, accounts.csv, the cloudflared key and cert, readable personal data, logs.
- Live payment keys only in production's settings, never in the test system.
- ORDER\_NUMBER\_KEY: production will not start without it, and it can never change once orders are numbered (24 Nov).
- The detach password is never stored; without it locked copies can never be opened (15 Nov).
- The private list of company people used in pushes and simulations stays with the owner, never in the repository (15 Nov).
- The owner's photos are never committed, copied into a repo or published (28 Nov).
- Grievance officer and company details are typed by the owner in Console > Company only, never in code or chat (30 Nov).
- No model names or model IDs in code, comments, commits or docs.

### Who can reach what

| Rule | Set | Lives in |
| --- | --- | --- |
| Console 1 is off the internet (Tailscale only); Console 2 is never on the internet (127.0.0.1 or Tailscale Serve, never Funnel) | 10 Nov | docs/production/DESIGN.md |
| Nothing but the catalogue works without a login | 10 Nov | migration 0062, supabase/tests/no-login.sql |
| Admins and the accountant must use two-step login (authenticator); two-step login on every company account | 11 and 26 Nov | migration 0067 |
| Only the company owner changes roles; the database blocks Console 1 from Console 2 powers | 30 Oct | PRODUCTION\_PLAN.md |
| Reviewer logins: off by default, only listed numbers, logged; a fixed code can never open a staff or owner account | 28-29 Nov | migration 0116 |
| Rider positions only go to the people handling that order or store | 23 Nov | docs/TODO.md |

### Privacy of people

- Live map share link: never names, phones or prices; it says "1 stop before yours", never another address (30 Nov).
- Family cart: members see first names only, never phone, address or full name (28 Nov).
- Measuring screen speed keeps only the timing, never who or what (3 Dec).
- AI: no Aadhaar data ever goes to a model; rider names never reach a model; text sent to a model passes a filter that removes emails, phone numbers and pin codes; AI ignores hidden instructions in customer text.
- Customers' consent follows the DPDP Act; reminders stay Off until the lawyer's check.

## Money and accuracy rules

All money is whole paise, and the database's place\_order is the only source of truth for what a customer pays; screens only show it.

### Prices and tax

| Rule | Set | Lives in |
| --- | --- | --- |
| Selling price = MRP for now; a price is never above MRP (shop prices and price suggestions too) | 25 Oct, 15 and 25 Nov | ROADMAP.md, docs/TODO.md |
| Price suggestion guard: at most ±10% a step, one change a week, 8% profit floor (expiring stock excepted), surge only back towards MRP, staples never surged | 15 Nov | docs/TODO.md |
| GST only 0, 5, 18 or 40%; 12% and 28% can never come back | 26 Nov | migration 0106 |
| Banned goods are never listed: alcohol, tobacco and related, prescription medicines (medicines only with the OTC mark) | 26 Nov | migration 0110 |
| Product details: a value with no good source stays empty, never guessed; "to review" marks are never shown to customers | 26 Nov | docs/TODO.md |
| B2B: never on credit; prices never changed in negotiation | 25 Oct, 3 Dec | docs/TODO.md |

### Orders, payments and refunds

| Rule | Set | Lives in |
| --- | --- | --- |
| A payment is never placed twice; after a time-out we ask the gateway, never assume it failed; paid but not placed means we never ask the customer to pay again | Nov-Dec | docs/next-level-review.md |
| A placed order cannot be cancelled by the customer (only an online payment that never completed) | \~1 Nov | docs/RUNBOOK.md |
| Morning deliveries: paid upfront, prices locked, no cancelling once paid | 2 Dec | docs/next-level-review.md |
| Refunds go back the way the customer paid unless they chose the wallet; we always ask in the help request; the wallet switch starts Off; the wallet is closed store credit | 26 Nov | docs/TODO.md |
| Refunds of split orders go back whole to the customer's choice | 24 Nov | migration 0093 |
| Support limits: goodwill up to ₹50, refund up to ₹200 a ticket; above that an admin; an approval is never decided by the person who asked | 11 and 23 Nov | docs/TODO.md |
| A substitute never costs more than the original; an unlinked substitute only after a call | 11, 15 Nov | docs/TODO.md |
| Catalogue pages: anything that changes what the customer pays or gets (price, stock, offers, delivery time) is always live, never cached; the order is always built from the server's record | 3 Dec | docs/next-level-review.md |
| A filed month is locked: the database refuses changes to its orders; only the owner reopens it, with a reason | Nov | ration-owner README |

### Time and tracking

- Every report counts days in India time, midnight to midnight (24-25 Nov).
- Live tracking never shows a guessed time; distance is used only when the road map fails (30 Nov).
- 2-day plans have no silent straight-line backup (23 Nov).
- Delivery-app taps are live only, never saved and sent later (23 Nov).

### The owner's rule for pushed orders

- Only orders are pushed from the test system. Each order's whole story fits inside one window between real deliveries, never in the future, and times are never squeezed.
- Pushed orders are numbered with a "decimal": 000 for real orders, 001-999 for fitted ones. Stock is net zero, and test wallet money is reset to zero.
- Console 1 sees pushed and Console 2 orders as real, with no labels and no filters.
- In production, Console 2 only creates orders (no edit, void or restore); stock is added back on delivery so there is no real loss.
- "Push now" runs only the plan the owner approved (same fingerprint) and switches systems only after the owner confirms.

## How we work

Every change follows the same path: discuss, the owner decides, record it, wait for "start", build, review, document, release.

> Picture: how we work · 8 steps from a talk to production (see the Claude Doc for the drawing)

The owner's decision (step 2) is the gate: builders and reviewers never decide for the owner; they list open choices as questions.

| Rule | Set | Lives in |
| --- | --- | --- |
| Discuss first, one point at a time, in very simple words; "Discuss" means talk before building; each point gets the owner's decision and the owner's own tags ("S" is the owner's symbol, never expanded) | 11 Nov | docs/walkthrough.md, docs/to-discuss.md |
| Record every decision at once in docs/TODO.md and the related docs, then commit and push | Nov | docs/TODO.md |
| TODO is the single source of truth | Nov | docs/TODO.md |
| Golden rule for To-discuss and the audit: To-discuss is drawn from the audit and from new points that come up as we work; finished discussing is scheduled or tagged and sent to the to-do list, then marked off in To-discuss (or once its scheduled work is done); a point discussed only in part stays in To-discuss rewritten to what is left, with the part dealt with marked off under it (stated in full 4 Dec) | 28 Nov, 4 Dec | docs/TODO.md |
| To-discuss holds only points from things already built; the next-level doc is kept separate for ideas not built yet (each ends built, rejected, or sent to the to-do list with tags); a next-level point is never copied into To-discuss | 4 Dec | docs/TODO.md |
| A question that comes up while we discuss is part of that point's decision: in the next-level doc it is a "Decision needed" line in the point; for something already built it goes into To-discuss in its place (who, kind, when), or under the point it belongs to as "Also to decide" | 4 Dec | docs/TODO.md |
| Golden rule for documents: after every task update the To-do, To-discuss, the audit csv and checklist, the two approval docs and the state docs; downloads at the end of each pause or when the owner asks ("Your work, sorted" and "What was built" retired 4 Dec) | 28 Nov, 4 Dec | docs/TODO.md |
| "Start" rule: building begins only when the owner says "start" | 30 Oct | PRODUCTION\_PLAN.md |
| Never forget what is built: before proposing or discussing a point, check the code and docs for what already exists and say so first; a new point builds on it, never a second system for the same job (owner: "please don't forget what we have built") | 5 Dec | docs/TODO.md, build briefs |
| Keep B2B apart from the customer sections (10-minute and 2-day): do not mix them in a proposal, a discussion or a build; when a point is about one, it says nothing of the other (owner, rejecting review point 156: "don't mix this and that") | 6 Dec | docs/next-level-review.md, build briefs |
| Builds follow only the owner's decisions; anything undecided keeps today's behaviour and goes to To-discuss | 29 Nov | build briefs (COMMON.md, REVIEW.md) |
| Mockups and builds in the same pause; the owner reviews mockups after (changed 3 Dec from mockups first) | 27 Nov, 3 Dec | docs/TODO.md |
| Order at a pause: build, then a full bug hunt (every flow, every role), then the documents | 28 Nov | docs/TODO.md |
| Golden rule for test sets: the test sets (Test Set 1 and the others in the test system) are kept up to the current state. Every build that changes what the code does (fees, orders, prices, reports, settings, a new feature) updates the test sets in the same pause, with planted problems for each new report; a pause is not done until the test sets match the code | 5 Dec | docs/TODO.md, build briefs |
| Golden rule for long builds: pause at the usage limit and resume after the reset; commit in small steps | 28 Nov | docs/TODO.md, build briefs |
| Releases: production runs only the production branch, moved forward only after the change was tried on the test system and the owner says it is good | 30 Oct, 11 Nov | docs/TODO.md |
| Commits are made as "Claude" with the Co-Authored-By and Claude-Session lines; no pull requests unless asked; never push from build worktrees | Nov | build briefs |
| One migration per build; old migrations are never edited; a function is replaced from its latest definition | Nov | build briefs |
| No new npm packages or native modules: apps change by over-the-air update only; anything needing a store build is listed | 28 Nov | build briefs, scripts/phone-safe.test.mjs |
| Browser tests are fixed properly, never by waiting longer or skipping | 25 Nov | docs/TODO.md |
| Each new feature comes with its browser journey: a test that does what a person does on the screen; a new Console page is not finished until a journey visits it (from review point 213 as the owner scheduled it on 5 Dec: each new feature from now on comes with its journey) | 5 Dec (point 213) | tests/e2e/README.md, docs/next-level-review.md |
| Photo workflows propose changes as pull requests tested by CI, never straight into main | Nov | docs/production/go-live.md |
| Applications are honest ("about to start"); Play Console answers are prepared just before applying | 26, 30 Nov | docs/TODO.md |
| Owner documents never invent a decision, price, date or step, and never include secrets or personal details | 25 Nov | docs/final-todo/BRIEF.md |
| A quarterly AI audit, the first before market launch | 23 Nov | docs/TODO.md |
| Settings are not pushed until the DevOps decisions are made (DevOps is on hold while the owner collects information) | 30 Nov | docs/TODO.md |

## How our documents work

Set by the owner (28 Nov and 4 Dec 2026). Each document has one job; a point lives in one place at a time.

**How a point moves**

1. **Something is built**, or the audit finds a problem in what is built → it becomes a point in **To-discuss**.
2. **A new idea** (from the owner's sample doc, a catalogue or our own research) → it becomes a point in the
   **next-level review**. It is never copied into To-discuss.
3. **We discuss the point.** Its questions are part of its decision: in the next-level review a "Decision needed" line
   in the point; in To-discuss an "Also to decide" line under it, or a new point in its place (who, kind of work,
   when).
4. **The owner decides.** The point is scheduled, or tagged and sent to the **To-do list** (or, in the next-level
   review, rejected). It is then marked off. If only part of it was dealt with, it stays, rewritten to what is left,
   with the dealt part struck through under it.
5. **The work is done** → ticked in the To-do list, and the state docs are brought up to date.

**The documents** (the number is its file in the documents zip)

| No. | Document | Its job | Where it lives | Fed by |
| --- | --- | --- | --- | --- |
| 1 | To discuss | Points about things already built that still need the owner's decision; sorted by who does the work, the kind of work, then when | docs/to-discuss.md (made by docs/build-to-discuss.py) | the audit, the to-do items with no tags yet, new points found as we work |
| 2, 2b | Audit | Every problem found in the code, with its status (open, partly fixed, fixed) | docs/audit-findings.csv, docs/audit-checklist.md | code checks and bug hunts |
| 3 | To-do list | The single source of truth: every decision with its date, every scheduled job with its tags and who does it | docs/TODO.md | To-discuss and the next-level review, once decided; bugs found in research |
| 4 | Getting approved (OTP, Cashfree, Play Store) and the cloud server | What each approval needs, what is ready, the owner's steps | Claude Doc | builds and decisions on the approvals |
| 4b | What reviewers could flag, and how we fix it | Each thing a reviewer could object to, and our fix; ticked once built | Claude Doc | the same |
| 5 | Next-level review | Ideas not built yet; each ends built, rejected, or sent to the To-do list with tags | docs/next-level-review.md | the owner's sample doc, the speed catalogues, our research |
| 7 | Where we stand | What is built, part by part, and how it works today | Claude Doc, copy in docs/where-we-stand.md | the code; updated after every finished task |
| 8 | The golden rules | The rules that win over everything else | Claude Doc, copy in docs/golden-rules.md | the owner's words only |
| 9, 10, 11 | Research files (speed techniques; our own research; research by section) | The evidence behind new ideas and bugs | docs/performance-techniques.md, docs/own-research.md, docs/section-research.md | research rounds; their ideas go to the next-level review, their bugs to the To-do list |

Retired on 4 Dec 2026 (owner): "Your work, sorted" (3b; every line was already in the To-do list or To-discuss, and
To-discuss uses the same kinds of work) and "What was built" (6; Where we stand covers it). The numbers of the other
files are kept.

**After every task:** update the To-do list, To-discuss, the audit, the approval docs, and Where we stand whenever the
task changed what is built (that is when the current state changes); commit and push; refresh the documents zip. The owner gets the downloads at the end of each pause, or
whenever they ask.

## Automation rules and special permissions

Fixed rules the team controls in Settings may act on their own; AI only suggests; one special permission (the pooler, 4 Dec 2026) lets the infrastructure act by itself, and nothing else gets that freedom without the owner's approval.

### What may act on its own

| Kind | May it act by itself? | Examples |
| --- | --- | --- |
| Fixed rule in Settings (not AI) | Yes | auto-assign the nearest online rider; retry rider pick every minute with an alert after 5 minutes; cancel an unconfirmed B2B order on time; busy rule (starts Off); delivery promise range; expire unpaid online orders after 30 minutes; refuse banned words; hide products with no photo; make standing B2B orders; fit pushed orders into windows; hide customer AI buttons after 2 failed laptop-AI checks |
| AI (any model, forecast or score) | No: a stored suggestion with Accept / Edit / Reject | price suggestions, stock and supplier orders, refunds, what-if results, shelf guides, rider choice, reply drafts |
| Special permission | Yes, only the one named task | the pooler (below) |
| Rejected by the owner | Never built | a win-back coupon that sends itself; a one-hour "service recovery" credit (both rejected 2 Dec) |

### The one special permission: the pooler (4 Dec 2026)

- **What:** the database pooler (shared connections) switches itself on when connections reach 70% for 2 minutes, at a safe moment. Only the functions restart; customers paying at that moment are not affected.
- **Switching off is never automatic:** only an admin switches it off, now or at 3 am.
- **Everyone is told:** a Console ring, a push and an admin log line.
- **Place order is safe:** a silent retry with the same idempotency key.
- **Approved with it:** background work pauses at 85% and resumes below 60% (Auto / Pause now / Never pause), with lane sizes, reserved lines and a Console counter per lane.
- **Status:** approved, not built yet.

### One-time permissions (finished)

- **25 Nov:** the AI-filled values for the images-v1 catalogue load (sizes, MRP, prices, descriptions, categories, GST, search words) went straight into the default lists, each with its source and confidence. The owner reviews all of them before launch. This exception to "AI never decides" covered that one load only.
- **26 Nov:** extended once to legal-details research (maker, packer) and photo sorting for the applications.

### Still to decide

- Backup payment gateway (review point 98): a one-tap switch, never switched automatically in the middle of a payment.
- Reminders: no permission question and no Fewer / Stop buttons (the phone's own switch stays); they stay Off until the lawyer's DPDP check.

## Where each rule lives

The rules live in eight places; the strongest are the ones the code itself enforces, because a build fails or the database refuses when someone breaks them.

### Rules the code enforces

| Rule | Guard | Where |
| --- | --- | --- |
| AI never decides; AI writes only suggestions | AI calls switch to the ai\_service database role; CI checks the switch | migration 0040, ci.yml (e2e) |
| Nothing sensitive on the phone | the phone-safe test fails the build | scripts/phone-safe.test.mjs |
| Nothing but the catalogue without a login | no-login lockdown and its test | migration 0062, supabase/tests/no-login.sql |
| Two-step login for admins | the database requires it | migration 0067 |
| Only the owner changes roles | is\_owner check in the database | public.owners, PRODUCTION\_PLAN.md |
| GST only 0/5/18/40% | the database refuses other rates | migration 0106 |
| No photo, never seen | products without a photo are hidden | migration 0108 |
| Banned goods never listed | refused at entry | migration 0110 |
| English only on screen | other languages switched off | migration 0096 |
| A payment is never placed twice | the idempotency key on place-order | packages/api/src/orders.ts |
| A filed month is locked | the database refuses changes | ration-owner |
| Never-pushed tables stay in production | the NEVER and KEEP lists of the push | ration-test push/scope.mjs |
| Completeness (point 208, 5 Dec): a page with order figures has Console 2's real-figures filter, every setting has its Console card and log label, every Console page has a way in, every feature has a test | the completeness checks fail the build; the lists of known gaps may only shrink | scripts/completeness, ci.yml |
| Screen words live in one list (point 141, 5 Dec) | a check fails when a screen writes a word itself | packages/shared/src/words/en.ts, scripts/words.test.mjs |
| Production needs ORDER\_NUMBER\_KEY and its own keys | the start refuses without them | scripts/system/stack.mjs |

### The documents

| Document | What it holds |
| --- | --- |
| CLAUDE.md | the two company rules; every builder reads it first |
| docs/design-system.md | words rule (section 8) and where the screen words live (point 141), value first, never empty, never untrue, dark mode |
| docs/TODO.md | every decision with its date; the golden rules for documents, To-discuss, long builds; the pooler permission |
| docs/next-level-review.md | the review points and the 2-4 Dec decisions (phone rule, words rule, caching, payments) |
| docs/to-discuss.md and docs/walkthrough.md | discuss-first, the owner's tags, open questions |
| PRODUCTION\_PLAN.md | the start rule, Console 2 powers, pushed orders seen as real |
| ration-test docs/DESIGN.md | push, undo, NEVER list, the owner's rule for pushed orders |
| Build briefs (BRIEF-COMMON.md, COMMON.md, REVIEW.md) | commit rules, no model names, migrations, no new native modules, reviewers never decide |

A copy of this doc is kept at docs/golden-rules.md in the repo.
