# RATION technical-owner runbook

Step-by-step tasks for the person running the platform. Run SQL in the Supabase dashboard's SQL
editor (it runs as the database owner). Never paste the service role key, database password,
Razorpay key secret or webhook secret into chat, tickets or code; they go into Supabase Edge
Function secrets only.

## 1. Company details, registrations and contacts

The website (About, Contact, Terms, footer) and the app (Help, legal pages) read these from the
database through `public.company_details()`. The website picks up changes within an hour; the app
within a day or on restart.

```sql
-- Registered office and GST state (29 = Karnataka; use your state's code)
update core.legal_entities
   set registered_address = '<full registered address as on the certificate of incorporation>',
       state_code = '29'
 where code = 'ZRP';

-- Registrations. valid_from is the date on the certificate.
insert into core.registrations (legal_entity_id, kind, number, state_code, valid_from)
select id, 'gstin', '<15-character GSTIN>', '29', '<YYYY-MM-DD>' from core.legal_entities where code = 'ZRP';
insert into core.registrations (legal_entity_id, kind, number, valid_from)
select id, 'cin', '<21-character CIN>', '<YYYY-MM-DD>' from core.legal_entities where code = 'ZRP';
insert into core.registrations (legal_entity_id, kind, number, valid_from, valid_to)
select id, 'fssai', '<14-digit licence number>', '<YYYY-MM-DD>', '<expiry YYYY-MM-DD>' from core.legal_entities where code = 'ZRP';

-- Support number (E.164 without "+") and the grievance officer the e-commerce rules require
update core.brands
   set support_phone = '91XXXXXXXXXX',
       grievance_officer_name = '<name>',
       grievance_officer_email = 'grievance@zrainbowpride.com',
       grievance_officer_phone = '91XXXXXXXXXX'
 where code = 'RATION';

-- Check
select public.company_details();
```

A registration that changes (new GSTIN after a move, renewed FSSAI licence) gets a new row; set
`valid_to` on the old one instead of editing it, so old invoices keep showing what was valid then.

## 2. Razorpay

1. Edge Function secrets (Supabase dashboard, Edge Functions, Secrets): `RAZORPAY_KEY_ID`,
   `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Test keys first, live keys at launch.
2. Record the merchant account so payments are stamped with it (identifiers only, no secrets):

   ```sql
   insert into core.payment_accounts (legal_entity_id, brand_id, label, merchant_ref, mode)
   select e.id, b.id, 'Razorpay RATION', '<merchant id from the Razorpay dashboard>', 'test'
     from core.legal_entities e join core.brands b on b.legal_entity_id = e.id
    where e.code = 'ZRP' and b.code = 'RATION';
   -- when switching to live: set valid_to = now() on the test row and insert a 'live' row.
   ```
3. Razorpay dashboard webhook: URL `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`,
   events `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`, secret = the
   `RAZORPAY_WEBHOOK_SECRET` value.

## 3. Background jobs (refunds, unpaid orders)

1. Database, Extensions: enable `pg_cron` and `pg_net`, then run
   `select public.schedule_background_jobs();` (it answers `scheduled`).
2. Once per project, so the database can call the edge functions:

   ```sql
   select public.set_notify_config('https://<project-ref>.supabase.co/functions/v1', '<service role key>');
   ```
3. Deploy: `supabase functions deploy place-order verify-payment cancel-order` and
   `supabase functions deploy razorpay-webhook send-sms notify-order payments-worker --no-verify-jwt`.
4. Check the jobs: `select jobname, schedule, active from cron.job;` (expect `ration-payments-worker`,
   `ration-expire-unpaid`, `ration-housekeeping`).
5. Refunds that failed six times need a person:

   ```sql
   select r.id, r.amount, r.last_error, p.provider_payment_id, o.order_number
     from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
    where r.status = 'failed';
   -- after fixing the cause, retry one:
   update public.refunds set status = 'pending', attempts = 0, next_attempt_at = now() where id = '<refund id>';
   ```

## 4. Apps

- Permanent identifiers (never change after the first upload): customer app
  `com.zrainbowpride.ration`, delivery app `com.zrainbowpride.ration.delivery`; reserved for the
  retailer app: `com.zrainbowpride.ration.partner`.
- Before the first EAS build: create the Expo organisation, run `npx eas init` in `apps/mobile` and
  `apps/rider` (adds `owner` and `extra.eas.projectId` to app.json), and set
  `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (anon key only) in the EAS
  environment. Release builds refuse to start without them.
- Keep the Android upload keystore that EAS generates: the Play Store version must be signed with
  the same key for APK users to update without reinstalling.

## 5. Numbering

Orders are numbered per brand and financial year (April to March): `RT26-0100001` is RATION's
first order of FY 2026-27. Invoices (`RTI26-0000001`) and credit notes (`RTC26-0000001`) use the
same series table, `core.document_series`. Do not edit it by hand.
