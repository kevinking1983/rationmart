-- 0084: Browsing polish, ratings shown, "Notify me when back", and the "we don't deliver here yet"
-- waitlist (TODO: future items 6 and 7, audit 145, leftover 5).
--
-- 1. catalog_settings: the owner's settings for these features (Console > Settings): how many ratings
--    a product needs before its stars show (by price band: 5 under Rs 200, 3 from Rs 200 to Rs 1,000,
--    2 above), how long a customer can change a rating (7 days), how long the area waitlist is kept
--    (12 months at most). Read by everyone (display numbers only); changed by admins.
-- 2. Ratings: one rating per customer per product (the newest replaces older ones), written only
--    through rate_product, which locks a rating once the change window has passed (a newer delivery
--    of the product opens it again). my_product_ratings: the customer's stars on an order, filled in.
-- 3. browse_products: a category's products page by page (no 120/200 cut-off), sorted (shelf order,
--    price, popular) and filtered (veg, brand), one card per product with sizes; similar_products:
--    same shelf and same size.
-- 4. "Notify me when back" (stock_alerts, 0054) is counted in the unmet-demand report.
-- 5. area_waitlist: "Tell me when you deliver here", saved with consent for one message; admins see the
--    sign-ups on a map and send "we deliver here now" for a store's area themselves (never
--    automatic); deleted after the kept months by the nightly housekeeping.
--
-- Replaced: admin_unmet_demand (0035), purge_housekeeping (0042). Changed: product_reviews (new
-- column updated_at, older duplicate ratings removed, the owner write and public read policies
-- replaced by rate_product and an own-or-staff read).

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create table public.catalog_settings (
  id boolean primary key default true check (id),
  -- Ratings needed before stars show: price under rating_band_low, up to rating_band_high, above it.
  rating_min_low integer not null default 5 check (rating_min_low between 1 and 1000),
  rating_min_mid integer not null default 3 check (rating_min_mid between 1 and 1000),
  rating_min_high integer not null default 2 check (rating_min_high between 1 and 1000),
  rating_band_low bigint not null default 20000 check (rating_band_low > 0),        -- paise (Rs 200)
  rating_band_high bigint not null default 100000 check (rating_band_high > 0),     -- paise (Rs 1,000)
  -- Days after submitting that a customer can still change a rating; then it is locked.
  rating_edit_days integer not null default 7 check (rating_edit_days between 0 and 365),
  -- "Tell me when you deliver here" sign-ups are deleted after this many months (DPDP: 12 at most).
  area_waitlist_months integer not null default 12 check (area_waitlist_months between 1 and 12),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (rating_band_high > rating_band_low)
);
insert into public.catalog_settings default values;
alter table public.catalog_settings enable row level security;
create policy "catalog_settings public read" on public.catalog_settings for select using (true);
revoke all on table public.catalog_settings from public, anon, authenticated, service_role;
-- The numbers only (not who changed them last).
grant select (id, rating_min_low, rating_min_mid, rating_min_high, rating_band_low, rating_band_high, rating_edit_days, area_waitlist_months)
  on table public.catalog_settings to anon, authenticated;
grant select on table public.catalog_settings to service_role;
comment on table public.catalog_settings is 'Owner''s settings: ratings shown from a minimum count per price band, the rating change window, how long the area waitlist is kept.';

-- Whether a product's stars show: enough ratings for its price band (the apps do the same in
-- packages/api browse.ts ratingShown).
create or replace function public.rating_shown(p_price bigint, p_count integer)
returns boolean language sql stable set search_path = public as $$
  select coalesce(p_count, 0) > 0 and coalesce(p_count, 0) >= case
           when p_price < s.rating_band_low then s.rating_min_low
           when p_price <= s.rating_band_high then s.rating_min_mid
           else s.rating_min_high end
    from public.catalog_settings s;
$$;
revoke execute on function public.rating_shown(bigint, integer) from public;
grant execute on function public.rating_shown(bigint, integer) to anon, authenticated, service_role;

create or replace function public.admin_catalog_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' from public.catalog_settings s);
end;
$$;

create or replace function public.admin_set_catalog_settings(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    update public.catalog_settings set
      rating_min_low = coalesce((p_patch->>'rating_min_low')::int, rating_min_low),
      rating_min_mid = coalesce((p_patch->>'rating_min_mid')::int, rating_min_mid),
      rating_min_high = coalesce((p_patch->>'rating_min_high')::int, rating_min_high),
      rating_band_low = coalesce((p_patch->>'rating_band_low')::bigint, rating_band_low),
      rating_band_high = coalesce((p_patch->>'rating_band_high')::bigint, rating_band_high),
      rating_edit_days = coalesce((p_patch->>'rating_edit_days')::int, rating_edit_days),
      area_waitlist_months = coalesce((p_patch->>'area_waitlist_months')::int, area_waitlist_months),
      updated_at = now(), updated_by = auth.uid();
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  return (select to_jsonb(s) - 'id' from public.catalog_settings s);
end;
$$;
revoke execute on function public.admin_catalog_settings(), public.admin_set_catalog_settings(jsonb) from public, anon;
grant execute on function public.admin_catalog_settings(), public.admin_set_catalog_settings(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Ratings: one per customer per product, shown again on the order, locked after the window
-- ---------------------------------------------------------------------------------------------
alter table public.product_reviews add column updated_at timestamptz;

-- Earlier ratings of the same product by the same customer: the newest stays (it is the one they
-- see). The rating trigger (0004) refreshes each product's average.
delete from public.product_reviews r
 using public.product_reviews n
 where n.product_id = r.product_id and n.user_id = r.user_id
   and (n.created_at, n.id) > (r.created_at, r.id);

-- Written only through rate_product (it enforces the window); each customer reads their own.
drop policy if exists "reviews owner write" on public.product_reviews;
drop policy if exists "reviews public read" on public.product_reviews;
create policy "reviews own read" on public.product_reviews for select using (user_id = auth.uid() or public.is_staff());
revoke insert, update, delete, truncate on table public.product_reviews from anon, authenticated;
create index if not exists product_reviews_user_product_idx on public.product_reviews (user_id, product_id);

-- Whether a rating given at p_rated_at can still be changed from an order delivered at p_delivered:
-- within the window, or the order brought the product again after the rating (a new rating then).
create or replace function public.rating_open(p_rated_at timestamptz, p_delivered timestamptz)
returns boolean language sql stable set search_path = public as $$
  select p_rated_at is null
      or now() <= p_rated_at + make_interval(days => (select rating_edit_days from public.catalog_settings))
      or (p_delivered is not null and p_delivered > p_rated_at);
$$;
revoke execute on function public.rating_open(timestamptz, timestamptz) from public, anon;

-- The customer's stars for a product they received on this order. The newest rating replaces older
-- ones; a rating from an earlier delivery is changed in place until the window closes.
create or replace function public.rate_product(p_order_id uuid, p_product_id uuid, p_rating integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_delivered timestamptz;
  v_old public.product_reviews;
  v_row public.product_reviews;
  v_days integer := (select rating_edit_days from public.catalog_settings);
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_order_id is null or p_product_id is null or p_rating is null or p_rating not between 1 and 5 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select coalesce(o.delivered_at, o.created_at) into v_delivered
    from public.orders o
   where o.id = p_order_id and o.user_id = v_uid and o.status = 'delivered'
     and exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.product_id = p_product_id);
  if not found then
    raise exception 'REVIEW_NOT_ELIGIBLE' using errcode = 'P0001';
  end if;

  select * into v_old from public.product_reviews
   where product_id = p_product_id and user_id = v_uid
   order by created_at desc, id desc limit 1 for update;

  if v_old.id is null then
    insert into public.product_reviews (product_id, user_id, order_id, rating)
    values (p_product_id, v_uid, p_order_id, p_rating) returning * into v_row;
  elsif not public.rating_open(v_old.created_at, v_delivered) then
    raise exception 'RATING_LOCKED' using errcode = 'P0001';
  elsif v_delivered > v_old.created_at then
    -- Bought again after rating: this is a new rating (its own window), replacing the old one.
    update public.product_reviews set rating = p_rating, order_id = p_order_id, created_at = now(), updated_at = now()
     where id = v_old.id returning * into v_row;
  else
    update public.product_reviews set rating = p_rating, updated_at = now() where id = v_old.id returning * into v_row;
  end if;
  -- Older duplicates (data from before one-per-product) go: the newest is the customer's rating.
  delete from public.product_reviews where product_id = p_product_id and user_id = v_uid and id <> v_row.id;

  return jsonb_build_object('product_id', v_row.product_id, 'rating', v_row.rating, 'rated_at', v_row.created_at,
                            'editable_until', v_row.created_at + make_interval(days => v_days), 'locked', false);
end;
$$;

-- The customer's earlier stars for each product on one of their delivered orders, and whether they
-- can still change them (editable_until: when the window closes).
create or replace function public.my_product_ratings(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_delivered timestamptz;
  v_days integer := (select rating_edit_days from public.catalog_settings);
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select coalesce(o.delivered_at, o.created_at) into v_delivered
    from public.orders o where o.id = p_order_id and o.user_id = v_uid and o.status = 'delivered';
  if not found then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'product_id', x.product_id, 'rating', r.rating, 'rated_at', r.created_at,
             'editable_until', case when r.id is null or v_delivered > r.created_at then null else r.created_at + make_interval(days => v_days) end,
             'locked', r.id is not null and not public.rating_open(r.created_at, v_delivered)))
      from (select distinct oi.product_id from public.order_items oi where oi.order_id = p_order_id and oi.product_id is not null) x
      left join lateral (
        select pr.* from public.product_reviews pr where pr.product_id = x.product_id and pr.user_id = v_uid
         order by pr.created_at desc, pr.id desc limit 1) r on true), '[]'::jsonb);
end;
$$;
revoke execute on function public.rate_product(uuid, uuid, integer), public.my_product_ratings(uuid) from public, anon;
grant execute on function public.rate_product(uuid, uuid, integer), public.my_product_ratings(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Browsing: page by page, sorted and filtered; similar items
-- ---------------------------------------------------------------------------------------------
-- "1 Kg", "1kg", "1 kgs" are one size; "500 gm" and "500g" too.
create or replace function public.size_key(p_unit text)
returns text language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           lower(regexp_replace(coalesce(p_unit, ''), '[\s.]+', '', 'g')),
           '(kilograms?|kgs)$', 'kg'), '(grams?|gms?|grms?)$', 'g'), '(litres?|liters?|ltrs?|lt)$', 'l'),
           '(millilitres?|milliliters?|mls)$', 'ml'), '(pieces?|pcs|nos?)$', 'pc');
$$;

-- A page of a category's (or the whole location's) products for customers: only what the location
-- offers, in stock first, one card per product with sizes (its default size when offered here),
-- sorted by p_sort (shelf | price_asc | price_desc | popular: units sold here in 30 days) and
-- filtered by p_veg and p_brand. Returns the page's product ids in order, the total and the brands
-- on offer (for the filter). Works for visitors without a login (the catalogue).
create or replace function public.browse_products(
  p_store_id uuid, p_category_ids uuid[] default null, p_sort text default 'shelf', p_veg boolean default null,
  p_brand text default null, p_offset integer default 0, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 40), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_result jsonb;
begin
  if p_store_id is null or coalesce(p_sort, 'shelf') not in ('shelf', 'price_asc', 'price_desc', 'popular') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  with offered as (
    select p.id, p.name, p.is_veg, b.name as brand, coalesce(i.price_override, p.price) as price,
           public.available(i) > 0 and p.orderable as in_stock,
           case when g.status = 'ok' then g.id end as group_id,
           case when g.status = 'ok' then g.default_product_id end as default_id,
           (select min(pc.sort_order) from public.product_categories pc
             where pc.product_id = p.id and (p_category_ids is null or pc.category_id = any (p_category_ids))) as shelf_order
      from public.products p
      join public.inventory i on i.product_id = p.id and i.store_id = p_store_id and i.listed
      left join public.brands b on b.id = p.brand_id
      left join public.product_groups g on g.id = p.group_id
     where p.is_active and not p.is_basin
  ),
  shelved as (
    select * from offered where p_category_ids is null or shelf_order is not null
  ),
  -- One card per product with sizes: the default size when it is here, else its first on the shelf.
  cards as (
    select distinct on (coalesce(s.group_id, s.id)) s.*,
           bool_or(s.in_stock) over w as any_in_stock,
           coalesce(min(s.price) filter (where s.in_stock) over w, min(s.price) over w) as card_price,
           min(s.shelf_order) over w as card_order,
           array_agg(s.id) over w as members
      from shelved s
    window w as (partition by coalesce(s.group_id, s.id))
     order by coalesce(s.group_id, s.id), (s.id = s.default_id) desc, s.in_stock desc, s.shelf_order nulls last, s.name
  ),
  filtered as (
    select c.* from cards c
     where (p_veg is null or c.is_veg = p_veg)
       and (nullif(trim(p_brand), '') is null or c.brand = trim(p_brand))
  ),
  sold as (
    select oi.product_id, sum(oi.quantity) as units
      from public.order_items oi join public.orders o on o.id = oi.order_id
     where p_sort = 'popular' and o.store_id = p_store_id and o.status <> 'cancelled' and o.created_at >= now() - interval '30 days'
     group by oi.product_id
  ),
  ranked as (
    select f.id, f.any_in_stock, f.card_price, f.card_order, f.name,
           coalesce((select sum(s.units) from sold s where s.product_id = any (f.members)), 0) as units
      from filtered f
  ),
  ordered as (
    select r.id, row_number() over (order by r.any_in_stock desc,
             case when p_sort = 'price_asc' then r.card_price end asc nulls last,
             case when p_sort = 'price_desc' then r.card_price end desc nulls last,
             case when p_sort = 'popular' then r.units end desc nulls last,
             r.card_order nulls last, r.name, r.id) as n
      from ranked r
  )
  select jsonb_build_object(
    'ids', coalesce((select jsonb_agg(o.id order by o.n) from ordered o where o.n > v_offset and o.n <= v_offset + v_limit), '[]'::jsonb),
    'total', (select count(*) from ordered),
    'brands', coalesce((select jsonb_agg(jsonb_build_object('name', x.brand, 'count', x.n) order by x.n desc, x.brand)
                          from (select c.brand, count(*) as n from cards c where c.brand is not null and (p_veg is null or c.is_veg = p_veg)
                                 group by c.brand order by count(*) desc, c.brand limit 30) x), '[]'::jsonb),
    'has_veg', exists (select 1 from cards c where c.is_veg is not null)
  ) into v_result;
  return v_result;
end;
$$;
revoke execute on function public.browse_products(uuid, uuid[], text, boolean, text, integer, integer) from public;
grant execute on function public.browse_products(uuid, uuid[], text, boolean, text, integer, integer) to anon, authenticated, service_role;

-- "Similar items" on a product page: offered here, on the same shelf and the same size, in stock
-- first (AI suggestions come later). Not the product itself or its other sizes.
create or replace function public.similar_products(p_store_id uuid, p_product_id uuid, p_limit integer default 12)
returns setof uuid language sql stable set search_path = public as $$
  select p.id
    from public.products me
    join public.products p on p.category_id = me.category_id and p.id <> me.id
                          and (me.group_id is null or p.group_id is distinct from me.group_id)
                          and public.size_key(p.unit_label) = public.size_key(me.unit_label)
    join public.inventory i on i.product_id = p.id and i.store_id = p_store_id and i.listed
   where me.id = p_product_id and p.is_active and not p.is_basin
   order by public.available(i) > 0 and p.orderable desc, abs(coalesce(i.price_override, p.price) - me.price), p.name
   limit greatest(1, least(coalesce(p_limit, 12), 40));
$$;
revoke execute on function public.similar_products(uuid, uuid, integer) from public;
grant execute on function public.similar_products(uuid, uuid, integer) to anon, authenticated, service_role;
revoke execute on function public.size_key(text) from public;
grant execute on function public.size_key(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. Unmet demand: "Notify me when back" taps and area waitlist sign-ups count too
-- ---------------------------------------------------------------------------------------------
-- From 0035, with: people waiting for an item to come back (stock_alerts made in the period, per
-- item: notify_me), the total of them, and the "deliver here" waitlist sign-ups (area_waitlist).
create table public.area_waitlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  area text check (area is null or length(area) <= 120),
  pincode text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  -- The customer's "yes" to one "we deliver here now" message about this place.
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  notified_store_id uuid references public.stores (id) on delete set null,
  notified_by uuid references public.profiles (id) on delete set null
);
create index area_waitlist_user_idx on public.area_waitlist (user_id);
create index area_waitlist_waiting_idx on public.area_waitlist (created_at) where notified_at is null;
alter table public.area_waitlist enable row level security;
create policy "area_waitlist own read" on public.area_waitlist for select using (user_id = auth.uid());
revoke all on table public.area_waitlist from public, anon, authenticated, service_role;
grant select on table public.area_waitlist to authenticated;
grant all on table public.area_waitlist to service_role;
comment on table public.area_waitlist is 'People asking to be told when RATION delivers where they are (consent for one message). Deleted after catalog_settings.area_waitlist_months.';

create or replace function public.admin_unmet_demand(p_days integer default 7, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365)));
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  with ev as (
    select * from public.analytics_events
     where created_at >= v_from and (p_store_id is null or store_id = p_store_id)
  ),
  searches as (
    select query, count(*) as times, count(distinct coalesce(user_id::text, session_id)) as people,
           count(*) filter (where results = 0) as no_results, max(created_at) as last_at
      from ev where event = 'search' and query is not null and (results = 0 or available = 0)
     group by query order by count(*) desc limit 50
  ),
  oos_views as (
    select e.store_id, e.product_id, count(*) as views, count(distinct coalesce(e.user_id::text, e.session_id)) as people
      from ev e where e.event = 'product_view' and e.available <= 0 and e.product_id is not null
     group by e.store_id, e.product_id
  ),
  outages as (
    select o.store_id, o.product_id,
           sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 3600.0 as hours,
           bool_or(o.ended_at is null) as out_now
      from public.stock_outages o
     where coalesce(o.ended_at, now()) > v_from and (p_store_id is null or o.store_id = p_store_id)
     group by o.store_id, o.product_id
  ),
  -- "Notify me when back" (product page or the assistant), asked in the period.
  waiting as (
    select a.store_id, a.product_id, count(*) as people
      from public.stock_alerts a
     where a.created_at >= v_from and (p_store_id is null or a.store_id = p_store_id)
     group by a.store_id, a.product_id
  ),
  items as (
    select coalesce(v.store_id, u.store_id, w.store_id) as store_id, coalesce(v.product_id, u.product_id, w.product_id) as product_id,
           coalesce(v.views, 0) as views, coalesce(v.people, 0) as people, round(coalesce(u.hours, 0)::numeric, 1) as hours_out,
           coalesce(u.out_now, false) as out_now, coalesce(w.people, 0) as notify_me
      from oos_views v
      full join outages u on u.store_id = v.store_id and u.product_id = v.product_id
      full join waiting w on w.store_id = coalesce(v.store_id, u.store_id) and w.product_id = coalesce(v.product_id, u.product_id)
     order by coalesce(w.people, 0) + coalesce(v.views, 0) desc, coalesce(u.hours, 0) desc limit 50
  ),
  checkouts as (
    select distinct on (coalesce(user_id::text, session_id)) coalesce(user_id::text, session_id) as who, user_id, created_at
      from ev where event = 'checkout_view' order by coalesce(user_id::text, session_id), created_at
  )
  select jsonb_build_object(
    'days', greatest(1, least(coalesce(p_days, 7), 365)),
    'searches', coalesce((select jsonb_agg(to_jsonb(s)) from searches s), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('store_id', i.store_id, 'store', st.name, 'product_id', i.product_id, 'item_code', p.item_code,
                                                           'name', p.name, 'unit_label', p.unit_label, 'views_while_out', i.views, 'people', i.people,
                                                           'hours_out', i.hours_out, 'out_now', i.out_now, 'notify_me', i.notify_me))
                       from items i join public.products p on p.id = i.product_id join public.stores st on st.id = i.store_id), '[]'::jsonb),
    'notify_me', (select coalesce(sum(people), 0) from waiting),
    'checkouts', jsonb_build_object(
      'started', (select count(*) from checkouts),
      'ordered', (select count(*) from checkouts c where c.user_id is not null and exists (
                    select 1 from public.orders o where o.user_id = c.user_id and o.created_at between c.created_at - interval '5 minutes' and c.created_at + interval '2 hours'))),
    'checkout_errors', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'times', times)) from (
                          select coalesce(payload->>'code', 'unknown') as code, count(*) as times from ev where event = 'checkout_error' group by 1 order by 2 desc limit 20) x), '[]'::jsonb),
    'waitlist', (select count(*) from public.waitlist w where w.created_at >= v_from),
    'area_waitlist', (select count(*) from public.area_waitlist a where a.created_at >= v_from)
  ) into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. "Tell me when you deliver here"
-- ---------------------------------------------------------------------------------------------
-- A customer whose place no dark store or godown serves asks for one message when one does. Their
-- consent is the tick on the screen (p_consent); a second sign-up within 500 m of an earlier one
-- updates it. At most 5 places per customer.
create or replace function public.join_area_waitlist(p_lat double precision, p_lng double precision, p_area text default null,
                                                     p_pincode text default null, p_consent boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_pin text := nullif(regexp_replace(coalesce(p_pincode, ''), '\D', '', 'g'), '');
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_pin is not null and v_pin !~ '^[1-9][0-9]{5}$' then
    v_pin := null;
  end if;
  if (public.find_serving_location('dark_store', p_lat, p_lng)).id is not null or (public.find_serving_location('godown', p_lat, p_lng)).id is not null then
    raise exception 'ALREADY_SERVED' using errcode = 'P0001';
  end if;
  select id into v_id from public.area_waitlist
   where user_id = v_uid and public.km_between(lat, lng, p_lat, p_lng) <= 0.5
   order by created_at desc limit 1;
  if v_id is not null then
    update public.area_waitlist set lat = p_lat, lng = p_lng, area = left(nullif(trim(p_area), ''), 120), pincode = v_pin,
           consent_at = now(), created_at = now(), notified_at = null, notified_store_id = null, notified_by = null
     where id = v_id;
    return v_id;
  end if;
  if (select count(*) from public.area_waitlist where user_id = v_uid) >= 5 then
    raise exception 'WAITLIST_LIMIT' using errcode = 'P0001';
  end if;
  insert into public.area_waitlist (user_id, lat, lng, area, pincode)
  values (v_uid, p_lat, p_lng, left(nullif(trim(p_area), ''), 120), v_pin) returning id into v_id;
  return v_id;
end;
$$;

-- Whether the customer is already on the list for this place (within 500 m), not yet told.
create or replace function public.area_waitlist_joined(p_lat double precision, p_lng double precision)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.area_waitlist
     where user_id = auth.uid() and notified_at is null and public.km_between(lat, lng, p_lat, p_lng) <= 0.5);
$$;

-- The customer takes their consent back: every place they asked about is deleted.
create or replace function public.leave_area_waitlist()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  delete from public.area_waitlist where user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.join_area_waitlist(double precision, double precision, text, text, boolean),
  public.area_waitlist_joined(double precision, double precision), public.leave_area_waitlist() from public, anon;
grant execute on function public.join_area_waitlist(double precision, double precision, text, text, boolean),
  public.area_waitlist_joined(double precision, double precision), public.leave_area_waitlist() to authenticated, service_role;

-- Admins: the sign-ups for the map (no phone numbers: the place, when, whether told), and each dark
-- store and godown with how many sign-ups inside its area are still waiting.
create or replace function public.admin_area_waitlist()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'months', (select area_waitlist_months from public.catalog_settings),
    'signups', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'lat', a.lat, 'lng', a.lng, 'area', a.area, 'pincode', a.pincode,
                                                             'created_at', a.created_at, 'notified_at', a.notified_at,
                                                             'notified_store', (select s.name from public.stores s where s.id = a.notified_store_id)) order by a.created_at desc)
                           from public.area_waitlist a), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind, 'lat', s.lat, 'lng', s.lng,
                                                            'waiting', (select count(*) from public.area_waitlist a where a.notified_at is null and public.location_serves(s, a.lat, a.lng))) order by s.name)
                          from public.stores s where s.kind in ('dark_store', 'godown')), '[]'::jsonb));
end;
$$;

-- An admin's "Notify the waitlist for this store's area" (never automatic): one push to each waiting
-- sign-up inside the store's delivery area, through notify-order (AREA_OPEN), each marked told.
-- Returns how many were told.
create or replace function public.admin_notify_area_waitlist(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores;
  v_url text;
  v_key text;
  v_row record;
  n integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = p_store_id and kind in ('dark_store', 'godown');
  if v_store.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if to_regclass('vault.decrypted_secrets') is not null and to_regnamespace('net') is not null then
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  end if;
  for v_row in
    update public.area_waitlist a set notified_at = now(), notified_store_id = v_store.id, notified_by = auth.uid()
     where a.notified_at is null and public.location_serves(v_store, a.lat, a.lng)
    returning a.id, a.user_id, a.area
  loop
    n := n + 1;
    if v_url is not null and v_key is not null then
      perform net.http_post(
        url := v_url || '/notify-order',
        body := jsonb_build_object('type', 'AREA_OPEN', 'table', 'area_waitlist',
                                   'record', jsonb_build_object('user_id', v_row.user_id, 'store_id', v_store.id, 'kind', v_store.kind, 'area', v_row.area)),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
        timeout_milliseconds := 5000
      );
    end if;
  end loop;
  return n;
end;
$$;
revoke execute on function public.admin_area_waitlist(), public.admin_notify_area_waitlist(uuid) from public, anon;
grant execute on function public.admin_area_waitlist(), public.admin_notify_area_waitlist(uuid) to authenticated, service_role;

-- Kept up to the set months (12 at most), then deleted.
create or replace function public.purge_area_waitlist()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  delete from public.area_waitlist
   where created_at < now() - make_interval(months => (select area_waitlist_months from public.catalog_settings));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.purge_area_waitlist() from public, anon, authenticated;

-- From 0042: the nightly housekeeping also deletes old area waitlist sign-ups.
create or replace function public.purge_housekeeping()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.purge_housekeeping_base();
  perform public.ai_purge_readings();
  perform public.purge_area_waitlist();
end;
$$;
revoke execute on function public.purge_housekeeping() from public, anon, authenticated;
