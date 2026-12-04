# Edge Functions

| Function | Auth | Purpose |
|---|---|---|
| `place-order` | user JWT | Transactional order placement; opens the gateway's order for online methods (Cashfree, or Razorpay as the backup) |
| `pay-order` | user JWT | Pays for an order waiting for payment; reopens an open Cashfree checkout instead of making a second one |
| `pay-dues` | user JWT | Dues (a penalty for a failed delivery the refund did not cover): opens or reopens the Cashfree checkout (`start`) and records what went through (`check`); Cashfree only |
| `verify-payment` | user JWT | On return from checkout: Cashfree, asks Cashfree and records what went through (paid, pending, failed); Razorpay, verifies the checkout signature |
| `payment-options` | user JWT | What checkout may offer, from the server's keys (online on or off, which gateway); never a key |
| `cashfree-webhook` | Cashfree signature | Authoritative Cashfree payment and refund events; recorded only after they are handled |
| `razorpay-webhook` | Razorpay signature | Backup gateway: payment capture / failure / refund events (`payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`) |
| `cancel-order` | user JWT | Once ordered is ordered: only closes the customer's own order whose online payment never completed at checkout (stock released); anything else is refused with ORDER_CANNOT_BE_CANCELLED |
| `payments-worker` | service role key | Sends queued refunds to the gateway that took the money (Cashfree or Razorpay) with retries, and settles online orders left unpaid for 30 minutes; called by the database |
| `send-sms` | hook secret | Supabase Auth Send-SMS hook delivering OTPs through MSG91 |
| `notify-order` | service role key | Order status pushes to customers (and "Your delivery partner is here" on arrival) and assignment alerts to riders, called by the database |
| `delivery-eta` | share link or user JWT | The time on the live map (livemap, 0140): "About 6 min · 1.8 km by road" from the road map (`OSRM_URL`, through the drops the rider makes first), or the distance only when it does not answer within 5 s; cached briefly per route. A share link needs no login (the website); an order needs its customer, an admin or the store's staff |
| `what-if` | user JWT (admins) | Reports > What-if (reports, 0142; B2B shops b2bbill, 0155): tries a change on a seeded simulation of the stores' customers (model.ts, documented there) and stores the ranges as a run and an AI recommendation. Estimates only; like `ai-assist` it holds no service key and runs as the database role `ai_service`, which may only read its inputs and write its runs |
| `tax-invoice` | user JWT (the buyer, the shop's staff, support, admins) | The GST tax invoice of a delivered B2B order as a PDF (b2bbill, 0155): `public.tax_invoice` with the asking person's own login decides who may read it; `as: "pdf"` answers the file (website, Console), `as: "link"` keeps it in the private bucket `tax-invoices` and answers a link that works for 5 minutes (the app). The PDF is written by hand (pdf.ts, standard fonts, no packages) |
| `ai-assist` | user JWT | The AI features (support reply drafts, shopping list to cart, supplier bill reader, ask your data, and the shopping assistant: what the customer wants as one intent with its slots, voice ordering, AI search, product photos). Suggestions only; tries the local model (Ollama), Gemini and Claude in each feature's order; runs as the database role `ai_service`, never with the service key |

Secrets (set with `supabase secrets set`): `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` (`sandbox` or
`production`; Cashfree signs webhooks with the secret key, there is no separate webhook secret), `SITE_URL` (the
website, for Cashfree's return page and the app's payment page), `CASHFREE_NOTIFY_URL` (optional: this project's
`cashfree-webhook` address, sent with each order), `PAYMENT_PROVIDER` (optional: `cashfree` or `razorpay`; without it
Cashfree when its keys are set), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`,
`MSG91_AUTH_KEY` (optional `MSG91_SMS_URL`), `SEND_SMS_HOOK_SECRET`, and for `ai-assist` (all optional):
`OLLAMA_URL`, `OLLAMA_IMAGES`, `GEMINI_API_KEY`, `GEMINI_PRICES`, `ANTHROPIC_API_KEY`.

Deploy: `supabase functions deploy place-order verify-payment cancel-order pay-order pay-dues payment-options add-person remove-person ai-assist delivery-eta what-if tax-invoice`
and `supabase functions deploy cashfree-webhook razorpay-webhook send-sms notify-order payments-worker plan-two-day`. The second
group is called by a gateway, Supabase Auth or the database and checks its own signature or key; `supabase/config.toml`
turns the login (JWT) check off for exactly these six (`[functions.<name>] verify_jwt = false`), so no flag is needed.

Order notifications: run this once in the SQL editor of each project. It stores both values in
Supabase Vault, and the `orders_notify` trigger starts calling `notify-order`. Do not also add a
dashboard Database Webhook for orders, or every push is sent twice.

```sql
select public.set_notify_config('https://<project-ref>.supabase.co/functions/v1', '<service role key>');
```

`npm run oss:start` does this automatically for the local stack.

The same settings let the database wake `payments-worker` whenever a refund is queued, and pg_cron
runs it every 5 minutes (jobs `ration-payments-worker`, `ration-expire-unpaid`,
`ration-housekeeping`, created by migration 0011 when pg_cron is enabled). Refunds that fail six
times are marked `failed` in `public.refunds` and need someone to look at them.

Typecheck locally: `cd supabase/functions && deno check */index.ts`; AI router tests:
`deno test --allow-net=127.0.0.1 --allow-env ai-assist/` (the shopping assistant's tests use fake providers and a fake database:
`order_test.ts`, `shopping_test.ts`).
