# Refund Exceeds Payment Error

> AI draft: needs review. A person accepts, edits or rejects it; nothing here is acted on as it stands.

**Workflow:** HR-03 Refunds, wallet and money rules  
**Failing test:** `supabase/tests/money-rules.sql :: money-rules`  
**Commit / pipeline:** local seeded run   
**Suggested severity (AI):** critical. The error causes the test to fail and prevents correct refund processing.

## Summary

Test fails due to REFUND_EXCEEDS_PAYMENT error

## Steps to reproduce

Rerun the failing test (from the report): `quality/bin/sqltest supabase/tests/money-rules.sql`


**Expected:** No REFUND_EXCEEDS_PAYMENT error and correct refund processing

**Actual:** REFUND_EXCEEDS_PAYMENT error occurs and test fails

## Where it failed (read from the log, not by the AI)

1. `PL/pgSQL function core.refund_whole(uuid,bigint,text) line 23 at RAISE`
2. `PL/pgSQL function refund_order_difference(uuid,text,text) line 24 at FOR over SELECT rows`
3. `PL/pgSQL function staff_short_pick(uuid,integer) line 31 at assignment`
4. `PL/pgSQL function inline_code_block line 84 at assignment`

The test's code at the failure (from the repo):

```
     88    exception when others then
     89      if sqlerrm <> 'FORBIDDEN' then raise; end if;
     90    end;
     91    perform set_config('request.jwt.claim.sub', v_admin::text, true);
>>   92    v_res := public.staff_short_pick(v_dal_line, 2);   -- one of three found missing
     93    if (v_res->>'refunded')::bigint <> v_dal_price or (select total from public.orders where id = v_o) <> v_total - v_dal_price then
     94      raise exception 'short pick not refunded: %', v_res;
     95    end if;
     96    if not exists (select 1 from public.order_adjustments a join public.refunds r on r.id = a.refund_id
```

## Evidence (checked: each line is in the log)

```
psql:supabase/tests/money-rules.sql:246: ERROR:  REFUND_EXCEEDS_PAYMENT
psql:supabase/tests/money-rules.sql:246: ERROR:  REFUND_EXCEEDS_PAYMENT CONTEXT:  PL/pgSQL function core.refund_whole(uuid,bigint,text) line 23 at RAISE
```

**Suspected area:** core.refund_whole, refund_order_difference, staff_short_pick, inline_code_block

## Removed or flagged by the checks

- evidence not found in the log, removed: "psql:supabase/tests/money-rules.sql:246: ERROR:  REFUND_EXCEEDS_PAYMENT CONTEXT:  PL/pgSQL function refund_order_differe"
- evidence not found in the log, removed: "psql:supabase/tests/money-rules.sql:246: ERROR:  REFUND_EXCEEDS_PAYMENT CONTEXT:  PL/pgSQL function staff_short_pick(uui"
- evidence not found in the log, removed: "psql:supabase/tests/money-rules.sql:246: ERROR:  REFUND_EXCEEDS_PAYMENT CONTEXT:  PL/pgSQL function inline_code_block li"

## To file (a person decides)

Paste into a new issue after review:

```
/label ~defect ~hr-03 ~"severity::critical"
```
