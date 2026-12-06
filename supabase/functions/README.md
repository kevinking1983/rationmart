# Edge Functions

| Function | Auth | Purpose |
|---|---|---|
| `place-order` | user JWT | Transactional order placement; opens the gateway's order for online methods (Cashfree, or Razorpay as the backup) |
| `pay-order` | user JWT | Pays for an order waiting for payment; reopens an open Cashfree checkout instead of making a second one. For the Android app's "Pay with any UPI app" it also answers Cashfree's UPI link (`upi://pay` only; no secret sent), or nothing when Cashfree refuses, and the app then opens the Cashfree page (0176). A billed prepaid standing order is paid here too (0173) |
| `pay-dues` | user JWT | Dues (a penalty for a failed delivery the refund did not cover): opens or reopens the Cashfree checkout (`start`) and records what went through (`check`); Cashfree only |
| `verify-payment` | user JWT | On return from checkout: Cashfree, asks Cashfree and records what went through (paid, pending, failed); Razorpay, verifies the checkout signature |
| `payment-options` | user JWT | What checkout may offer, from the server's keys (online on or off, which gateway); never a key |
| `cashfree-webhook` | Cashfree signature | Authoritative Cashfree payment and refund events; recorded only after they are handled. A timestamp over 10 minutes old (or 5 minutes ahead) is refused; repeats are caught by the event itself. A paid gateway order with no order here is held for a person (`record_unmatched_payment`) |
| `razorpay-webhook` | Razorpay signature | Backup gateway (Off today): payment capture / failure / refund events (`payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`). The order is found only through our own Razorpay order id (never the payment's notes); `confirm_payment` checks the order and the amount. Repeats without an event id are caught by the event itself |
| `cancel-order` | user JWT | Once ordered is ordered: only closes the customer's own order whose online payment never completed at checkout (stock released); anything else is refused with ORDER_CANNOT_BE_CANCELLED |
| `payments-worker` | service role key | Sends queued refunds to the gateway that took the money (Cashfree or Razorpay) with retries; refunds the extra money in `extra_payments` (paid twice, short or with no order); asks the gateway about refunds left "submitted" over 6 hours; settles online orders left unpaid for 30 minutes after the payment started; called by the database |
| `send-sms` | hook secret | Supabase Auth Send-SMS hook delivering OTPs through MSG91 |
| `notify-order` | service role key | Order status pushes to customers (and "Your delivery partner is here" on arrival) and assignment alerts to riders, called by the database; also "We're now open" as an app notification to the waitlist sign-ups inside a store's area when it opens (0175), and a standing order's bill and the "Standing orders are paused / back" messages (0173) |
| `delivery-eta` | share link or user JWT | The time on the live map (livemap, 0140): "About 6 min · 1.8 km by road" from the road map (`OSRM_URL`, through the drops the rider makes first), or the distance only when it does not answer within 5 s; cached briefly per route. A share link needs no login (the website); an order needs its customer, an admin or the store's staff |
| `what-if` | user JWT (admins) | Reports > What-if (reports, 0142; B2B shops b2bbill, 0155): tries a change on a seeded simulation of the stores' customers (model.ts, documented there; model version 4 since 0177: "how sure" per assumption, what moves the answer most, the morning prices, van minimum and carry-bag price) and stores the ranges as a run and an AI recommendation. Estimates only; like `ai-assist` it holds no service key and runs as the database role `ai_service`, which may only read its inputs and write its runs |
| `tax-invoice` | user JWT (the buyer, the shop's staff, support, admins) | The GST tax invoice of a delivered B2B order as a PDF (b2bbill, 0155): `public.tax_invoice` with the asking person's own login decides who may read it; `as: "pdf"` answers the file (website, Console), `as: "link"` keeps it in the private bucket `tax-invoices` and answers a link that works for 5 minutes (the app). The PDF is written by hand (pdf.ts, standard fonts, no packages) |
| `ai-assist` | user JWT | The AI features (support reply drafts, shopping list to cart, supplier bill reader, ask your data, and the shopping assistant: what the customer wants as one intent with its slots, voice ordering, AI search, product photos). Suggestions only; tries the local model (Ollama), Gemini and Claude in each feature's order; runs as the database role `ai_service`, never with the service key |
| `add-person` | user JWT (the owner; a shop's owner or staff for their own shop) | Adds a person by phone with a role: makes the phone login if needed, sets role, name and location. If the role step is refused, the new login is deleted again. On production (`TESTER_CODES=off`) no fixed code is queued and the Console says login codes by text are not on yet |
| `remove-person` | user JWT (the owner) | Removes a person's role, shop links and invite, then their login, unless records refer to them (then they stay an ordinary account without access) |
| `login-code` | app key (before login) | The website's and the Console's login-code request with the human check token: Cloudflare confirms the token (10 s time limit), then the SMS code is asked for |
| `reviewer-login` | app key (before login); an admin's login for `prepare` | A reviewer login's fixed code (Console > Settings > Reviewer logins): answers a session, or WRONG_CODE; 5 wrong codes lock it for 15 minutes |
| `waitlist-join` | app key (before login) | The waitlist without a login: name, phone, area, consent (the app: its spot on the map, required, and its notification token when allowed; 0175); daily limits per phone or computer and per internet address |
| `morning-pay` | user JWT | Pays a morning-deliveries booking (or a paid change) with the Cashfree checkout (`start`, `check`); if stopping the old checkout fails it looks again and answers PAYMENT_IN_PROGRESS while a payment is still going through |
| `morning-route` | service role key | The nightly morning job: puts each store's doors in driving order by the road map (OSRM); with the road map down nothing is saved |
| `plan-two-day` | service role key (the database's job); staff or an admin for one slot | The 2-day plan by fixed rules (no AI); never saves a straight-line plan |
| `assign-riders` | service role key | Picks the rider just after an order needs one (`run_rider_assign`, the same fixed rule as `auto_assign_rider`); the database also runs it every minute for the retry and the no-rider alert |
| `cloudflare-purge` | service role key | Tells Cloudflare to forget changed catalogue pages (10 s time limit on each call) and warms them again; a broken `%` in a page address no longer stops the other purges |
| `b2b-prices` | service role key | Automatic B2B prices (0174), a fixed rule the owner sets in Settings, not AI: started by the database (the hourly job `ration-b2b-prices` while the switch is On, or Console's **Read the sources now**); reads the DCA retail report and Agmarknet (data.gov.in, `DATA_GOV_IN_API_KEY`) for each area of the wholesale shops (both addresses as `ai-assist/market_prices.ts` has them, unverified) and hands the rates to `b2b_auto_prices_ingest`, which keeps them and runs the rule. Only whether the key is there is passed on, never the key |
| `setup-status` | admin's login | "Built, waiting for you" on the Console home page (0178, needs build): for each key the functions use, only whether it is present (never the value), and whether each function answers at its address (a 404 or a runtime that cannot find it: not deployed). The lists are in `setup-status/lists.ts`; its test fails when a function folder or a setting is missing there. Only reads |

Settings and secrets: on our own systems (production and the test system) the runner writes them into the stack's
`functions.env` from the system's settings file at every start (`scripts/system/stack.mjs`, `functionsEnv`); nothing is
set by hand with `supabase secrets set`. The names: `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` (`sandbox`
or `production`; Cashfree signs webhooks with the secret key), `SITE_URL`, `CASHFREE_NOTIFY_URL`, `PAYMENT_PROVIDER`
(optional: `cashfree` or `razorpay`), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`,
`MSG91_AUTH_KEY` (optional `MSG91_SMS_URL`), `SEND_SMS_HOOK_SECRET`, `OSRM_URL`, the Turnstile and Cloudflare keys, and
for `ai-assist` (all optional): `OLLAMA_URL`, `OLLAMA_IMAGES`, `GEMINI_API_KEY` with `GEMINI_PRICES` (`in,out` in US$
per million tokens, or `free`; without it the Gemini key is not used), `ANTHROPIC_API_KEY`; for `ai-assist`'s Market prices and `b2b-prices`: `DATA_GOV_IN_API_KEY` (optional; without it only the DCA report is read).

Deploy: there is no separate deploy step. Every start of a system (`npm run prod -- start`, the test system's start)
copies these folders into the stack and serves them. `supabase/config.toml` turns the login (JWT) check off for the
functions a gateway, the login service, the database or a person before login calls (`[functions.<name>]
verify_jwt = false`: the two webhooks, send-sms, notify-order, payments-worker, plan-two-day, morning-route,
cloudflare-purge, assign-riders, b2b-prices, delivery-eta, reviewer-login, login-code, waitlist-join). Each of them checks its own
signature or key; the service-key check (`_shared/serviceKey.ts`) never matches when the key is missing or the text
"undefined".

The database calls the functions itself through pg_net. Every start stores the functions address and the service
key in Vault (`public.set_notify_config`), so nothing is set by hand. pg_cron runs 26 timed jobs (named `ration-...`,
listed in `docs/RUNBOOK.md`), among them `ration-payments-worker` every 5 minutes. A refund that fails six times is
marked `failed`, raises a `refund_failed` Console alert and is listed on Console > Support > Failed refunds, where an
admin tries it again or records it as paid by bank or UPI transfer.

Typecheck locally: `cd supabase/functions && deno check */index.ts`; AI router tests:
`deno test --allow-net=127.0.0.1 --allow-env ai-assist/` (the shopping assistant's tests use fake providers and a fake database:
`order_test.ts`, `shopping_test.ts`).
