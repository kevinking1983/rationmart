# Example input for the defect drafter: a planted refund bug

A green pipeline has no failures, so the defect drafter is shown working on a real failure made on
purpose. In a scratch copy of the test database (never in the code), `refund_order_difference`
was changed to work out a short-pick refund as 100 times the real difference:

    v_due := (core.order_prepaid(p_order_id) - v_order.total) * 100;

The unchanged test `supabase/tests/money-rules.sql` was then run against it and failed with
`REFUND_EXCEEDS_PAYMENT` (the guard in `core.refund_whole` refused to refund more than was paid).
`money-rules.xml` is that run's JUnit file as written; `release-report.json` is the release report
built from it alone (so the other workflows show as not tested). The data is the test's own
simulated data.
