-- 0201: review of the pause's reports, Needs you today and AI pieces (reviewer rv-reports3, 7 Dec 2026). Fixes only;
-- nothing new is built and nothing here is AI.
--
-- 1. AI texts of an expired suggestion were kept for ever (0196 + 0057). ai_purge_readings deletes the texts of
--    suggestions nobody used after 30 days, but only for the statuses pending, rejected and failed. 0196 marks a
--    suggestion nobody decided within 14 days (Settings) 'expired' before it is 30 days old, so from then on the purge
--    passed it by: the texts of every unused suggestion (customers' list photos and shopping lists, reply drafts with
--    the customer's words, assistant answers) stayed in the record for good. Expired is "not used", like rejected:
--    its texts go after 30 days too. public.ai_purge_readings replaced from 0057 (its latest definition).
-- 2. Forecast, month start learned only within a year (0188). Settings allow "learn month start after" up to 730
--    days, but the history read for it is the last year only, so any value over 365 meant the month start was never
--    learned (the Settings value stayed for ever). The history needed is now counted from the first sale ever (only
--    read when the setting is over 365 days, so nothing changes below that). core.forecast_month_factors replaced
--    from 0188.
-- 3. Forecast, a festival's items together (0188). With one item asked for (the item card: Console 2's live forecast,
--    report_demand_forecast_core with a product), "the festival's items together" summed only that item, so an item
--    with little history of its own got a factor from its own few units (up to x5) instead of the festival's items
--    together, and the item card disagreed with the list (and with Console 1's stored forecast) for the same item.
--    The festival's items are now all read; only the answer is narrowed to the item. core.forecast_festival_days
--    replaced from 0188.

-- ---------------------------------------------------------------------------------------------
-- 1. As 0057, with expired suggestions' texts deleted after 30 days like the other unused ones
-- ---------------------------------------------------------------------------------------------
create or replace function public.ai_purge_readings()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
  m integer;
begin
  update public.ai_recommendations
     set output = null,
         final_output = null,
         input_summary = case when input_summary is null then null
                              else (select coalesce(jsonb_object_agg(k, input_summary->k), '{}'::jsonb)
                                      from jsonb_object_keys(input_summary) k where k in ('photo', 'photo_bytes', 'characters', 'lines', 'messages', 'po_number', 'ticket_number')) end,
         text_deleted_at = now()
   -- rv-reports3 (0201): 'expired' (0196) is not used either.
   where status in ('pending', 'rejected', 'failed', 'expired') and text_deleted_at is null and created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  update public.ai_recommendations
     set input_summary = input_summary - 'model_input', final_output = null
   where status in ('accepted', 'edited') and (input_summary ? 'model_input' or final_output is not null) and created_at < now() - interval '180 days';
  get diagnostics m = row_count;
  return n + m;
end;
$$;
revoke execute on function public.ai_purge_readings() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. As 0188, with the history counted from the first sale ever when Settings ask for more than a year
-- ---------------------------------------------------------------------------------------------
create or replace function core.forecast_month_factors(p_store_id uuid, p_product_id uuid, p_as_of date, p_exclude uuid[] default null, p_only uuid[] default null)
returns table (store_id uuid, product_id uuid, factor numeric, basis text)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.forecast_settings where id),
  daily as (
    select o.store_id, i.product_id, (o.created_at at time zone 'Asia/Kolkata')::date as day, sum(i.quantity)::numeric as units
      from public.orders o join public.order_items i on i.order_id = o.id
     where o.store_id in (select x.id from public.stores x where x.kind in ('dark_store', 'godown') and (p_store_id is null or x.id = p_store_id))
       and o.created_at >= ((p_as_of - 364)::timestamp at time zone 'Asia/Kolkata') and o.created_at < ((p_as_of + 1)::timestamp at time zone 'Asia/Kolkata')
       and i.quantity > 0
       and (o.status not in ('pending_payment', 'cancelled', 'refunded') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id))
       and public.report_order_passes(o.id, p_exclude, p_only)
     group by 1, 2, 3
  ), older as (
    -- rv-reports3 (0201): learning that needs more than the year above counts from the first sale before it (each
    -- item's; a location's is its items' earliest). Read only when Settings ask for over 365 days.
    select o.store_id, i.product_id, min((o.created_at at time zone 'Asia/Kolkata')::date) as first
      from public.orders o join public.order_items i on i.order_id = o.id, s
     where s.learn_month_days > 365
       and o.store_id in (select x.id from public.stores x where x.kind in ('dark_store', 'godown') and (p_store_id is null or x.id = p_store_id))
       and o.created_at < ((p_as_of - 364)::timestamp at time zone 'Asia/Kolkata')
       and i.quantity > 0
       and (o.status not in ('pending_payment', 'cancelled', 'refunded') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id))
       and public.report_order_passes(o.id, p_exclude, p_only)
     group by 1, 2
  ), keyed as (
    -- Each item, and each location (product_id null). since: the first sale (ever, when read), for the history needed.
    select d.store_id, d.product_id, min(d.day) as first, count(*) as sale_days,
           coalesce(sum(d.units) filter (where extract(day from d.day) <= s.month_start_days), 0) as u_start,
           coalesce(sum(d.units) filter (where extract(day from d.day) > s.month_start_days), 0) as u_other,
           least(min(d.day), (select min(x.first) from older x where x.store_id = d.store_id and x.product_id = d.product_id)) as since
      from daily d, s where p_product_id is null or d.product_id = p_product_id group by d.store_id, d.product_id
    union all
    select d.store_id, null, min(d.day), count(distinct d.day),
           coalesce(sum(d.units) filter (where extract(day from d.day) <= s.month_start_days), 0),
           coalesce(sum(d.units) filter (where extract(day from d.day) > s.month_start_days), 0),
           least(min(d.day), (select min(x.first) from older x where x.store_id = d.store_id))
      from daily d, s group by d.store_id
  ), rated as (
    select k.*, c.n_start, c.n_other
      from keyed k
      cross join s
      cross join lateral (select count(*) filter (where extract(day from g) <= s.month_start_days) as n_start,
                                 count(*) filter (where extract(day from g) > s.month_start_days) as n_other
                            from generate_series(k.first::timestamp, p_as_of::timestamp, interval '1 day') g) c
     where p_as_of - k.since + 1 >= s.learn_month_days and (k.product_id is null or k.sale_days >= 30)
  )
  select r.store_id, r.product_id,
         round(least(3, greatest(0.5, (r.u_start / r.n_start) / (r.u_other / r.n_other))), 3),
         case when r.product_id is null then 'store' else 'item' end
    from rated r
   where r.n_start > 0 and r.n_other > 0 and r.u_other > 0;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. As 0188, with every item of the festival read (the festival's items together), the answer narrowed to the item
-- ---------------------------------------------------------------------------------------------
create or replace function core.forecast_festival_days(p_store_id uuid, p_product_id uuid, p_from date, p_to date, p_exclude uuid[] default null, p_only uuid[] default null)
returns table (store_id uuid, product_id uuid, day date, factor numeric, festival text, festival_day date, basis text)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.forecast_settings where id),
  occ as (
    select f.id as festival_id, f.name, fd.day as fday,
           (select max(p.day) from public.festival_dates p where p.festival_id = f.id and p.day < fd.day - 180) as prev
      from public.festivals f join public.festival_dates fd on fd.festival_id = f.id, s
     where f.active and fd.day - s.festival_days <= p_to and fd.day - 1 >= p_from
  ), items as (
    -- rv-reports3 (0201): all the festival's items, whichever item was asked for (fest_all below adds them up).
    select distinct it.festival_id, m.product_id
      from core.dish_spec_matches(array(
             select row(x.id::text, x.words, x.category_slug, x.not_words, x.quantity, x.unit, null, true)::core.dish_spec
               from public.festival_items x where x.festival_id in (select o.festival_id from occ o))) m
      join public.festival_items it on it.id::text = m.key
  ), locs as (
    select x.id, (select min(o.created_at) from public.orders o where o.store_id = x.id) as first_at
      from public.stores x where x.kind in ('dark_store', 'godown') and (p_store_id is null or x.id = p_store_id)
  ), learnable as (
    -- A year of the location's orders, and last year's day with its 28 days before in that history.
    select o.festival_id, o.fday, o.prev, l.id as store_id
      from occ o cross join locs l, s
     where o.prev is not null and l.first_at is not null
       and (l.first_at at time zone 'Asia/Kolkata')::date <= least(o.fday - s.learn_festival_days, o.prev - s.festival_days - 28)
  ), sales as (
    select w.festival_id, w.fday, w.store_id, i.product_id,
           coalesce(sum(i.quantity) filter (where (o.created_at at time zone 'Asia/Kolkata')::date >= w.prev - s.festival_days), 0)::numeric as u_before,
           coalesce(sum(i.quantity) filter (where (o.created_at at time zone 'Asia/Kolkata')::date < w.prev - s.festival_days), 0)::numeric as u_base
      from learnable w cross join s
      join public.orders o on o.store_id = w.store_id
       and o.created_at >= ((w.prev - s.festival_days - 28)::timestamp at time zone 'Asia/Kolkata')
       and o.created_at < (w.prev::timestamp at time zone 'Asia/Kolkata')
      join public.order_items i on i.order_id = o.id and i.quantity > 0
      join items it on it.festival_id = w.festival_id and it.product_id = i.product_id
     where (o.status not in ('pending_payment', 'cancelled', 'refunded') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id))
       and public.report_order_passes(o.id, p_exclude, p_only)
     group by 1, 2, 3, 4
  ), fest_all as (
    select x.festival_id, x.fday, x.store_id, sum(x.u_before) as u_before, sum(x.u_base) as u_base from sales x group by 1, 2, 3
  )
  select l.id, it.product_id, dd::date, f.factor, o.name, o.fday, f.basis
    from occ o
    join items it on it.festival_id = o.festival_id
    cross join locs l
    cross join s
    cross join lateral generate_series((o.fday - s.festival_days)::timestamp, (o.fday - 1)::timestamp, interval '1 day') dd
    left join learnable w on w.festival_id = o.festival_id and w.fday = o.fday and w.store_id = l.id
    left join sales x on x.festival_id = o.festival_id and x.fday = o.fday and x.store_id = l.id and x.product_id = it.product_id
    left join fest_all a on a.festival_id = o.festival_id and a.fday = o.fday and a.store_id = l.id
    cross join lateral (
      select case when w.store_id is not null and coalesce(x.u_base, 0) >= 5
                    then round(least(5, greatest(0.5, (x.u_before / s.festival_days) / (x.u_base / 28))), 3)
                  when w.store_id is not null and coalesce(a.u_base, 0) > 0
                    then round(least(5, greatest(0.5, (a.u_before / s.festival_days) / (a.u_base / 28))), 3)
                  else round(1 + s.festival_pct / 100.0, 3) end as factor,
             case when w.store_id is not null and coalesce(x.u_base, 0) >= 5 then 'item'
                  when w.store_id is not null and coalesce(a.u_base, 0) > 0 then 'store'
                  else 'settings' end as basis
    ) f
   where dd::date between p_from and p_to
     and (p_product_id is null or it.product_id = p_product_id);
$$;
