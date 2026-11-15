-- Runs after the other tests (0080). Usage analytics: the new events (app_open, checkout_started,
-- order_placed only for the caller's own order), the funnel by visit with where visits drop off,
-- failed checkouts, channels (app, website, B2B), returning customers by week, the order lists
-- (Console 2's real numbers) and the grants. Rolled back.
\set ON_ERROR_STOP on
begin;

-- An order at a set time (India time), with no lines (the report reads only the order).
create function pg_temp.us_order(p_store uuid, p_user uuid, p_at timestamptz, p_status text default 'delivered', p_channel text default 'ten_min')
returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at)
  values (p_user, p_store, jsonb_build_object('pincode', '846004', 'city', 'Test'), p_status::public.order_status, 'cod', 10000, 10000,
          p_at, case when p_status = 'delivered' then p_at + interval '20 minutes' end)
  returning id into v;
  if p_channel <> 'ten_min' then update public.orders set channel = p_channel where id = v; end if;
  return v;
end;
$$;
create function pg_temp.at_ist(p_day date, p_hour integer default 12) returns timestamptz language sql immutable as $$
  select (p_day + make_time(p_hour, 0, 0))::timestamp at time zone 'Asia/Kolkata';
$$;
-- One event of a visit, written directly at a set time (as the apps' log_events would).
create function pg_temp.us_ev(p_session text, p_app text, p_event text, p_at timestamptz, p_store uuid, p_user uuid default null,
                              p_section text default 'ten_min', p_payload jsonb default null)
returns void language sql as $$
  insert into public.analytics_events (created_at, user_id, session_id, app, event, section, store_id, payload)
  values (p_at, p_user, p_session, p_app, p_event, p_section, p_store, p_payload);
$$;
-- A step of a funnel by its key.
create function pg_temp.step(p_report jsonb, p_key text, p_field text default 'visits') returns integer language sql immutable as $$
  select (s->>p_field)::int from jsonb_array_elements(p_report->'funnel') s where s->>'step' = p_key;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_store uuid;
  u1 uuid; u2 uuid; u3 uuid;
  v_a uuid; v_b uuid; v_c uuid;
  d date := date '2025-03-04';   -- a Tuesday; its week starts on Monday 3 March 2025
  r jsonb;
  c jsonb;
  v_err text;
begin
  if v_admin is null then raise exception 'test owner missing (run after smoke.sql)'; end if;
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Usage A', 'USG1', 'A', 25.0, 85.0, 3000) returning id into v_store;
  insert into auth.users (phone) values ('919999900151'), ('919999900152'), ('919999900153');
  u1 := (select id from public.profiles where phone = '919999900151');
  u2 := (select id from public.profiles where phone = '919999900152');
  u3 := (select id from public.profiles where phone = '919999900153');

  -- Orders: u1 in weeks 0, 1 and 3; u2 in weeks 0 and 1; u3 first in week 1 (its cancelled order
  -- in week 0 does not count).
  v_a := pg_temp.us_order(v_store, u1, pg_temp.at_ist(d, 10));
  perform pg_temp.us_order(v_store, u1, pg_temp.at_ist(d + 7));
  perform pg_temp.us_order(v_store, u1, pg_temp.at_ist(d + 21));
  v_b := pg_temp.us_order(v_store, u2, pg_temp.at_ist(d + 1, 18));
  perform pg_temp.us_order(v_store, u2, pg_temp.at_ist(d + 8));
  perform pg_temp.us_order(v_store, u3, pg_temp.at_ist(d + 2), 'cancelled');
  v_c := pg_temp.us_order(v_store, u3, pg_temp.at_ist(d + 8));

  -- A. Events: the new ones are kept; order_placed only for the caller's own order --------------
  perform set_config('request.jwt.claim.sub', u1::text, true);
  if public.log_events('usage-test-0001', 'web', jsonb_build_array(
       jsonb_build_object('event', 'app_open'),
       jsonb_build_object('event', 'checkout_started', 'store_id', v_store, 'quantity', 2),
       jsonb_build_object('event', 'order_placed', 'store_id', v_store, 'payload', jsonb_build_object('order_id', v_a)),
       jsonb_build_object('event', 'order_placed', 'store_id', v_store, 'payload', jsonb_build_object('order_id', v_b)),
       jsonb_build_object('event', 'order_placed', 'store_id', v_store, 'payload', jsonb_build_object('order_id', 'not-an-id')))) <> 3 then
    raise exception 'log_events should keep app_open, checkout_started and the caller''s own order_placed';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if public.log_events('usage-test-0002', 'app', jsonb_build_array(jsonb_build_object('event', 'order_placed', 'payload', jsonb_build_object('order_id', v_a)))) <> 0 then
    raise exception 'an order_placed event without a login should be dropped';
  end if;
  delete from public.analytics_events where session_id in ('usage-test-0001', 'usage-test-0002');

  -- B. Visits on 4 March 2025 at USG1 -------------------------------------------------------------
  perform pg_temp.us_ev('usage-s1', 'app', 'app_open', pg_temp.at_ist(d, 9), v_store, null, null);                 -- opened only
  perform pg_temp.us_ev('usage-s2', 'app', 'app_open', pg_temp.at_ist(d, 9), null, null, null);
  perform pg_temp.us_ev('usage-s2', 'app', 'search', pg_temp.at_ist(d, 9) + interval '1 minute', v_store);         -- searched
  perform pg_temp.us_ev('usage-s3', 'app', 'product_view', pg_temp.at_ist(d, 10), v_store);
  perform pg_temp.us_ev('usage-s3', 'app', 'add_to_cart', pg_temp.at_ist(d, 10) + interval '1 minute', v_store);   -- cart left
  perform pg_temp.us_ev('usage-s4', 'app', 'add_to_cart', pg_temp.at_ist(d, 11), v_store, u3);
  perform pg_temp.us_ev('usage-s4', 'app', 'checkout_started', pg_temp.at_ist(d, 11) + interval '2 minutes', v_store, u3);
  perform pg_temp.us_ev('usage-s4', 'app', 'checkout_error', pg_temp.at_ist(d, 11) + interval '3 minutes', v_store, u3, 'ten_min', '{"code": "PAYMENT_FAILED"}');
  perform pg_temp.us_ev('usage-s5', 'web', 'search', pg_temp.at_ist(d, 9), v_store, u1);
  perform pg_temp.us_ev('usage-s5', 'web', 'add_to_cart', pg_temp.at_ist(d, 9) + interval '2 minutes', v_store, u1);
  perform pg_temp.us_ev('usage-s5', 'web', 'checkout_started', pg_temp.at_ist(d, 9) + interval '5 minutes', v_store, u1);
  perform pg_temp.us_ev('usage-s5', 'web', 'order_placed', pg_temp.at_ist(d, 10), v_store, u1, 'ten_min', jsonb_build_object('order_id', v_a));
  perform pg_temp.us_ev('usage-s6', 'app', 'product_view', pg_temp.at_ist(d, 14), v_store, null, 'b2b');
  perform pg_temp.us_ev('usage-s6', 'app', 'add_to_cart', pg_temp.at_ist(d, 14) + interval '1 minute', v_store, null, 'b2b'); -- B2B cart left
  perform pg_temp.us_ev('usage-s7', 'app', 'add_to_cart', pg_temp.at_ist(d, 15), v_store, u2);
  perform pg_temp.us_ev('usage-s7', 'app', 'checkout_started', pg_temp.at_ist(d, 15) + interval '1 minute', v_store, u2);
  perform pg_temp.us_ev('usage-s7', 'app', 'checkout_error', pg_temp.at_ist(d, 15) + interval '2 minutes', v_store, u2, 'ten_min', '{"code": "PAYMENT_FAILED"}');
  perform pg_temp.us_ev('usage-s7', 'app', 'checkout_started', pg_temp.at_ist(d, 15) + interval '3 minutes', v_store, u2);
  perform pg_temp.us_ev('usage-s7', 'app', 'order_placed', pg_temp.at_ist(d, 15) + interval '4 minutes', v_store, u2, 'ten_min', jsonb_build_object('order_id', v_b));
  perform pg_temp.us_ev('usage-s8', 'web', 'app_open', pg_temp.at_ist(d, 16), null, null, null);                  -- no location chosen
  -- Outside the dates.
  perform pg_temp.us_ev('usage-s9', 'app', 'app_open', pg_temp.at_ist(d - 10, 9), v_store, null, null);

  -- Admins only; a customer is refused; the core is for the service only.
  perform set_config('request.jwt.claim.sub', u1::text, true);
  begin
    perform public.admin_usage_report(d, d);
    raise exception 'a customer read the usage report';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_usage_report(d, d, null, 'tv');
    raise exception 'an unknown channel was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;

  -- The funnel at USG1: 7 visits; each counts at its furthest step and every step before it.
  r := public.admin_usage_report(d, d, v_store);
  if pg_temp.step(r, 'opened') <> 7 or pg_temp.step(r, 'viewed') <> 6 or pg_temp.step(r, 'cart') <> 5
     or pg_temp.step(r, 'checkout') <> 3 or pg_temp.step(r, 'ordered') <> 2 then
    raise exception 'funnel steps wrong: %', r->'funnel';
  end if;
  if pg_temp.step(r, 'opened', 'dropped') <> 1 or pg_temp.step(r, 'cart', 'dropped') <> 2 or pg_temp.step(r, 'checkout', 'dropped') <> 1
     or pg_temp.step(r, 'ordered', 'dropped') is not null then
    raise exception 'drop-offs wrong: %', r->'funnel';
  end if;
  -- People: signed-in by account, others by visit (u1, u2, u3 and four anonymous visits).
  if pg_temp.step(r, 'opened', 'people') <> 7 or pg_temp.step(r, 'checkout', 'people') <> 3 then raise exception 'people wrong: %', r->'funnel'; end if;
  if (select (s->>'of_opened_pct')::numeric from jsonb_array_elements(r->'funnel') s where s->>'step' = 'ordered') <> 28.6 then
    raise exception 'share of opened wrong: %', r->'funnel';
  end if;
  if (r->'checkouts'->>'failed_visits')::int <> 2 or (r->'checkouts'->>'payment_failed')::int <> 2 or (r->'checkouts'->>'ordered_after_failing')::int <> 1
     or (r->'checkouts'->>'carts_left')::int <> 2
     or not exists (select 1 from jsonb_array_elements(r->'checkouts'->'codes') x where x->>'code' = 'PAYMENT_FAILED' and (x->>'times')::int = 2) then
    raise exception 'checkouts wrong: %', r->'checkouts';
  end if;
  if (select (x->>'visits')::int from jsonb_array_elements(r->'channels') x where x->>'channel' = 'app') <> 5
     or (select (x->>'ordered')::int from jsonb_array_elements(r->'channels') x where x->>'channel' = 'web') <> 1
     or (select (x->>'carts')::int from jsonb_array_elements(r->'channels') x where x->>'channel' = 'b2b') <> 1 then
    raise exception 'channels wrong: %', r->'channels';
  end if;
  if jsonb_array_length(r->'days') <> 1 or (r->'days'->0->>'visits')::int <> 7 then raise exception 'days wrong: %', r->'days'; end if;
  -- Channel filter.
  if pg_temp.step(public.admin_usage_report(d, d, v_store, 'app'), 'opened') <> 5 or pg_temp.step(public.admin_usage_report(d, d, v_store, 'b2b'), 'cart') <> 1
     or pg_temp.step(public.admin_usage_report(d, d, v_store, 'web'), 'ordered') <> 1 then
    raise exception 'channel filter wrong';
  end if;
  -- All locations: the visit that never chose a location counts too.
  if pg_temp.step(public.admin_usage_report(d, d), 'opened') < 8 then raise exception 'a visit without a location is missing from all locations'; end if;
  -- Wider dates take in the earlier visit.
  if pg_temp.step(public.admin_usage_report(d - 10, d, v_store), 'opened') <> 8 then raise exception 'dates not followed'; end if;

  -- C. Returning customers by week -----------------------------------------------------------------
  r := public.admin_usage_report(date '2025-03-03', date '2025-03-31', v_store);
  c := (select x from jsonb_array_elements(r->'returning'->'cohorts') x where x->>'week' = '2025-03-03');
  if (c->>'customers')::int <> 2 or (c->>'came_back')::int <> 2 or (c->'again'->>0)::int <> 2 or (c->'again'->>1)::int <> 0
     or (c->'again'->>2)::int <> 1 or jsonb_array_length(c->'again') <> 8 then
    raise exception 'first cohort wrong: %', c;
  end if;
  c := (select x from jsonb_array_elements(r->'returning'->'cohorts') x where x->>'week' = '2025-03-10');
  if (c->>'customers')::int <> 1 or (c->>'came_back')::int <> 0 then raise exception 'second cohort wrong: %', c; end if;
  if (r->'returning'->>'orders')::int <> 6 or (r->'returning'->>'first_orders')::int <> 3 or (r->'returning'->>'repeat_orders')::int <> 3
     or (r->'returning'->>'customers')::int <> 3 or (r->'returning'->>'returning_customers')::int <> 2 then
    raise exception 'returning totals wrong: %', r->'returning';
  end if;
  -- By channel: only order A came from the website.
  c := (select x from jsonb_array_elements(public.admin_usage_report(date '2025-03-03', date '2025-03-31', v_store, 'web')->'returning'->'cohorts') x where x->>'week' = '2025-03-03');
  if (c->>'customers')::int <> 1 or (c->>'came_back')::int <> 0 then raise exception 'website cohort wrong: %', c; end if;
  if jsonb_array_length(public.admin_usage_report(date '2025-03-03', date '2025-03-31', v_store, 'b2b')->'returning'->'cohorts') <> 0 then
    raise exception 'no B2B orders were placed';
  end if;

  -- D. The order lists (Console 2's real numbers) ------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  -- Leaving out order B: its visit goes, and u2's first order is now in week 1.
  r := public.report_usage_core(d, d, v_store, null, array[v_b], null);
  if pg_temp.step(r, 'opened') <> 6 or pg_temp.step(r, 'ordered') <> 1 then raise exception 'excluded order''s visit still counted: %', r->'funnel'; end if;
  r := public.report_usage_core(date '2025-03-03', date '2025-03-31', v_store, null, array[v_b], null);
  c := (select x from jsonb_array_elements(r->'returning'->'cohorts') x where x->>'week' = '2025-03-10');
  if (c->>'customers')::int <> 2 then raise exception 'excluded first order still sets the cohort: %', r->'returning'; end if;
  -- Only order A: only its visit, and only u1's order A.
  r := public.report_usage_core(d, d, v_store, null, null, array[v_a]);
  if pg_temp.step(r, 'opened') <> 1 or pg_temp.step(r, 'ordered') <> 1 then raise exception 'only-list funnel wrong: %', r->'funnel'; end if;
  if (public.report_usage_core(date '2025-03-03', date '2025-03-31', v_store, null, null, array[v_a])->'returning'->>'orders')::int <> 1 then
    raise exception 'only-list orders wrong';
  end if;

  -- Grants: the core is for the service only; the report for signed-in admins (checked inside).
  if has_function_privilege('authenticated', 'public.report_usage_core(date, date, uuid, text, uuid[], uuid[])', 'execute')
     or has_function_privilege('anon', 'public.report_usage_core(date, date, uuid, text, uuid[], uuid[])', 'execute')
     or has_function_privilege('anon', 'public.admin_usage_report(date, date, uuid, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.admin_usage_report(date, date, uuid, text)', 'execute') then
    raise exception 'usage report grants wrong';
  end if;
  if exists (select 1 from pg_roles where rolname = 'ai_service') and has_function_privilege('ai_service', 'public.report_usage_core(date, date, uuid, text, uuid[], uuid[])', 'execute') then
    raise exception 'the AI role may not run the core';
  end if;
  raise notice 'usage OK';
end $$;
rollback;
