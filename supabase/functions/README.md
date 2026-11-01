# Edge Functions

| Function | Auth | Purpose |
|---|---|---|
| `place-order` | user JWT | Transactional order placement; creates the Razorpay order for online methods |
| `verify-payment` | user JWT | Verifies the checkout signature and marks the order placed |
| `razorpay-webhook` | Razorpay signature | Authoritative payment capture / failure / refund events (`payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`) |
| `cancel-order` | user JWT | Once ordered is ordered: only closes the customer's own order whose online payment never completed at checkout (stock released); anything else is refused with ORDER_CANNOT_BE_CANCELLED |
| `payments-worker` | service role key | Sends queued refunds to Razorpay with retries, and settles online orders left unpaid for 30 minutes; called by the database |
| `send-sms` | hook secret | Supabase Auth Send-SMS hook delivering OTPs through MSG91 |
| `notify-order` | service role key | Order status pushes to customers and assignment alerts to riders, called by the database |
| `ai-assist` | user JWT | The AI features (support reply drafts, shopping list to cart, supplier bill reader, ask your data, and the shopping assistant: what the customer wants as one intent with its slots, voice ordering, AI search, product photos). Suggestions only; tries the local model (Ollama), Gemini and Claude in each feature's order; runs as the database role `ai_service`, never with the service key |

Secrets (set with `supabase secrets set`): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`,
`MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`, `SEND_SMS_HOOK_SECRET`, and for `ai-assist` (all optional):
`OLLAMA_URL`, `OLLAMA_IMAGES`, `GEMINI_API_KEY`, `GEMINI_PRICES`, `ANTHROPIC_API_KEY`.

Deploy: `supabase functions deploy place-order verify-payment cancel-order pay-order add-person remove-person ai-assist` and
`supabase functions deploy razorpay-webhook send-sms notify-order payments-worker --no-verify-jwt`.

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
