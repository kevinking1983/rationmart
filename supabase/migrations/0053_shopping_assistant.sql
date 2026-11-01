-- 0053: the shopping assistant (voice ordering, product photos, AI search), under the company
-- rule (CLAUDE.md): AI recommends and serves; the customer decides.
--
-- * Three AI features in the register, each starting Off: voice_order (what a customer says or
--   types becomes items and quantities), photo_search (a photo of a product or its pack becomes a
--   search) and smart_search (a typed request becomes catalogue searches and filters). Photos of
--   written lists stay with list_to_cart.
-- * Any of the 12 languages the apps offer (English, Telugu, Hindi, Tamil, Kannada, Malayalam,
--   Marathi, Bengali, Gujarati, Punjabi, Odia, Urdu), mixed speech and Latin-script spellings
--   included. The AI gives an English catalogue word for each item plus the word as said, so
--   search (with the Telugu and Hindi words of 0041) finds it.
-- * The AI only reads words. RATION then matches them to real products, prices and stock at the
--   customer's location (ai_store_candidates, the AI service's read function); nothing the AI says
--   becomes a product or a price. The customer confirms, and the items go in through the normal
--   add-to-cart path. Accepting or cancelling is recorded with ai_decide as for the other features.
-- * A daily allowance per feature (voice ordering is used more often than the others) and a limit
--   of 12 requests a minute per person and feature (a stuck microphone or a loop cannot run up a bill).
-- * The customer's own pairings ("Suggest onions every time I add tomatoes"): saved only when the
--   customer says yes, through customer_set_pairing (never by the AI), shown and removable in What
--   RATION remembers, and deleted by "Forget all my preferences".
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------------------------
-- 1. The register: three new features (Off), a daily allowance per feature, a per-minute limit
-- ---------------------------------------------------------------------------------------------
alter table public.ai_features
  add column daily_allowance integer check (daily_allowance is null or daily_allowance between 1 and 5000);
comment on column public.ai_features.daily_allowance is 'Uses per person per day; empty: 30 (support agents and admins at least 200)';

insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, daily_allowance) values
  ('voice_order', 'Voice ordering',
   'Turns what a customer says or types ("add 1 tomato and half kg onions") into items and quantities. RATION matches them to real products, prices and stock at the customer''s location, asks which one when several fit, and the customer confirms before anything goes in the cart. English and Indian languages; app, website and B2B ordering.',
   'Share of suggested items the customer adds unchanged; fewer searches per order.', 'The customer searches and adds items themselves.', 10, '{local,gemini}', 120),
  ('photo_search', 'Find a product from a photo',
   'Reads a photo of a product or its pack and searches the location''s catalogue for it or the closest items. The photo is not kept.',
   'Share of photo searches where the customer adds an item.', 'The customer types a search.', 10, '{gemini}', 30),
  ('smart_search', 'AI search',
   'Turns a typed request in any of the apps'' languages ("breakfast things under 100", "something for dal tadka") into catalogue searches and filters. Results are real products from the location; the normal search is unchanged.',
   'Share of AI searches where the customer adds an item.', 'The normal search.', 10, '{local,gemini}', 60)
on conflict (key) do nothing;

-- ai_begin's checks: the feature's own daily allowance, and at most 12 requests a minute.
create or replace function public.ai_begin_checks(p_feature text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f public.ai_features%rowtype;
  v_spent numeric;
  v_today integer;
  v_minute integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into f from public.ai_features where key = p_feature;
  if not found or f.mode = 'off' or (f.mode = 'admins_only' and not public.is_admin()) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  v_spent := (select coalesce(sum(cost_usd), 0) from public.ai_recommendations
               where feature = p_feature and created_at >= date_trunc('month', now()));
  if f.monthly_budget_usd <= 0 or v_spent >= f.monthly_budget_usd then
    raise exception 'AI_BUDGET_REACHED' using errcode = 'P0001';
  end if;
  select count(*), count(*) filter (where created_at >= now() - interval '1 minute') into v_today, v_minute
    from public.ai_recommendations
   where requested_by = auth.uid() and feature = p_feature and created_at >= now() - interval '1 day';
  if v_minute >= 12 then
    raise exception 'AI_TOO_FAST' using errcode = 'P0001';
  end if;
  if v_today >= (case when public.is_support() then greatest(coalesce(f.daily_allowance, 30), 200) else coalesce(f.daily_allowance, 30) end) then
    raise exception 'AI_LIMIT_REACHED' using errcode = 'P0001';
  end if;
  return jsonb_build_object('model', f.model, 'mode', f.mode, 'route', to_jsonb(f.route),
                            'local_model', f.local_model, 'gemini_model', f.gemini_model);
end;
$$;

-- Admins: the register also edits the daily allowance (empty: the standard 30 a day).
create or replace function public.admin_update_ai_feature(p_key text, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_route text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch ? 'route' then
    select array_agg(x) into v_route from jsonb_array_elements_text(p_patch->'route') x;
    if v_route is null or not (v_route <@ array['local', 'gemini', 'anthropic']::text[]) or cardinality(v_route) > 3
       or cardinality(v_route) <> (select count(distinct x) from unnest(v_route) x) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end if;
  if p_patch ? 'daily_allowance' and nullif(p_patch->>'daily_allowance', '') is not null
     and (p_patch->>'daily_allowance' !~ '^\d+$' or (p_patch->>'daily_allowance')::numeric not between 1 and 5000) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.ai_features set
    mode = coalesce(p_patch->>'mode', mode),
    owner = case when p_patch ? 'owner' then nullif(trim(p_patch->>'owner'), '') else owner end,
    monthly_budget_usd = coalesce((p_patch->>'monthly_budget_usd')::numeric, monthly_budget_usd),
    success_measure = coalesce(nullif(trim(p_patch->>'success_measure'), ''), success_measure),
    fallback = coalesce(nullif(trim(p_patch->>'fallback'), ''), fallback),
    last_reviewed = case when p_patch ? 'last_reviewed' then nullif(p_patch->>'last_reviewed', '')::date else last_reviewed end,
    notes = case when p_patch ? 'notes' then nullif(trim(p_patch->>'notes'), '') else notes end,
    route = coalesce(v_route, route),
    local_model = coalesce(nullif(trim(p_patch->>'local_model'), ''), local_model),
    gemini_model = coalesce(nullif(trim(p_patch->>'gemini_model'), ''), gemini_model),
    model = coalesce(nullif(trim(p_patch->>'model'), ''), model),
    daily_allowance = case when p_patch ? 'daily_allowance' then nullif(p_patch->>'daily_allowance', '')::integer else daily_allowance end,
    updated_by = auth.uid()
   where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Matching words to the location's real products (the AI service's read function)
-- ---------------------------------------------------------------------------------------------
-- For each search term: the location's orderable products that match it (search_products: the
-- same search customers use, Telugu and Hindi words included), in stock first, with the price
-- and stock there, the pack size as an amount (1 kg -> 1000 g) and whether this customer bought
-- it before (their usual; only when they allow suggestions from their orders). Optional filters:
-- a highest price (paise) and vegetarian only. This is read after the AI answered, never sent to it.
create or replace function public.ai_store_candidates(p_store_id uuid, p_terms text[], p_per_term integer default 5,
                                                      p_max_price bigint default null, p_veg_only boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_per integer := greatest(1, least(coalesce(p_per_term, 5), 10));
  v_personal boolean;
  v_usual uuid[];
  v jsonb := '[]'::jsonb;
  i integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  v_personal := coalesce((select personal_suggestions from public.customer_preferences where user_id = v_uid), true);
  v_usual := case when v_personal then
               array(select distinct oi.product_id from public.real_delivered_orders(now() - interval '180 days') o
                       join public.order_items oi on oi.order_id = o.id
                      where o.user_id = v_uid and o.store_id = p_store_id)
             else '{}'::uuid[] end;
  for i in 1 .. least(coalesce(array_length(p_terms, 1), 0), 25) loop
    v := v || jsonb_build_array(jsonb_build_object('term', p_terms[i], 'candidates',
           (select coalesce(jsonb_agg(jsonb_build_object(
                     'product_id', c.id, 'slug', c.slug, 'name', c.name, 'brand', c.brand_name, 'unit', c.unit_label,
                     'price', c.price, 'mrp', c.mrp, 'available', c.available > 0, 'image', c.images[1], 'is_veg', c.is_veg,
                     'amount', ua.amount, 'base', ua.base, 'usual', c.id = any (v_usual)) order by c.ord), '[]'::jsonb)
              from (select s.*, row_number() over (order by (s.available > 0) desc, s.rank desc, s.name) as ord
                      from public.search_products(p_store_id, left(coalesce(p_terms[i], ''), 80), 30) s
                     where s.orderable
                       and (p_max_price is null or s.price <= p_max_price)
                       and (not coalesce(p_veg_only, false) or s.is_veg is not false)) c
              left join lateral (select u.amount, u.base from public.unit_amount(c.unit_label) u limit 1) ua on true
             where c.ord <= v_per)));
  end loop;
  return v;
end;
$$;
revoke execute on function public.ai_store_candidates(uuid, text[], integer, bigint, boolean) from public, anon, authenticated, service_role;
grant execute on function public.ai_store_candidates(uuid, text[], integer, bigint, boolean) to ai_service;

-- ---------------------------------------------------------------------------------------------
-- 3. The customer's own pairings, and items that go with what was just added (fixed rules)
-- ---------------------------------------------------------------------------------------------
create table public.customer_pairings (
  user_id uuid not null references public.profiles (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,   -- when this is added
  suggest_id uuid not null references public.products (id) on delete cascade,   -- suggest this
  created_at timestamptz not null default now(),
  primary key (user_id, product_id, suggest_id),
  check (product_id <> suggest_id)
);
alter table public.customer_pairings enable row level security;
create policy "customer_pairings own read" on public.customer_pairings for select using (user_id = auth.uid());
revoke all on table public.customer_pairings from public, anon, authenticated, service_role;
grant select on table public.customer_pairings to authenticated;
grant all on table public.customer_pairings to service_role;

-- Saved or removed only by the customer (the "yes" in the app, or Remove in What RATION remembers).
create or replace function public.customer_set_pairing(p_product_id uuid, p_suggest_id uuid, p_on boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_product_id is null or p_suggest_id is null or p_product_id = p_suggest_id then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not coalesce(p_on, true) then
    delete from public.customer_pairings where user_id = v_uid and product_id = p_product_id and suggest_id = p_suggest_id;
    return;
  end if;
  if (select count(*) from public.products where id in (p_product_id, p_suggest_id) and is_active) <> 2 then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if (select count(*) from public.customer_pairings where user_id = v_uid) >= 50 then
    raise exception 'PAIRING_LIMIT' using errcode = 'P0001';
  end if;
  insert into public.customer_pairings (user_id, product_id, suggest_id) values (v_uid, p_product_id, p_suggest_id) on conflict do nothing;
end;
$$;
revoke execute on function public.customer_set_pairing(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.customer_set_pairing(uuid, uuid, boolean) to authenticated;

-- Items to offer after the customer added p_product_ids, each with its reason: the customer's own
-- pairings first ("mine"), then items the team linked as going with it ("goes_with", product
-- links), then items often bought with it (at least 3 real orders in 90 days, "together"). Only
-- items orderable and in stock at the location, and not already among p_product_ids.
create or replace function public.assistant_related(p_store_id uuid, p_product_ids uuid[], p_limit integer default 3)
returns table (product_id uuid, for_product_id uuid, kind text, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[] := coalesce(p_product_ids[1:10], '{}');
begin
  return query
  with sellable as (
    select i.product_id from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and p.is_active and p.orderable and public.available(i) > 0 and not (i.product_id = any (v_ids))
  ),
  mine as (
    select c.suggest_id as pid, c.product_id as for_id, 'mine'::text as kind, 'You asked to see this with ' || p.name as reason, 3.0::numeric as score
      from public.customer_pairings c join public.products p on p.id = c.product_id
     where v_uid is not null and c.user_id = v_uid and c.product_id = any (v_ids)
  ),
  goes_with as (
    select l.related_id, l.product_id, 'goes_with'::text, 'Goes with ' || p.name, 2.0::numeric
      from public.product_links l join public.products p on p.id = l.product_id
     where l.kind = 'complement' and l.product_id = any (v_ids)
  ),
  base as (
    select o.id, oi.product_id from public.real_delivered_orders(now() - interval '90 days') o join public.order_items oi on oi.order_id = o.id
  ),
  together as (
    select b2.product_id, b1.product_id, 'together'::text, 'Often bought with ' || max(p.name),
           (count(distinct b1.id)::numeric / 1000)
      from base b1 join base b2 on b2.id = b1.id and b2.product_id <> b1.product_id
      join public.products p on p.id = b1.product_id
     where b1.product_id = any (v_ids)
     group by b2.product_id, b1.product_id having count(distinct b1.id) >= 3
  )
  select x.pid, x.for_id, x.kind, x.reason
    from (select distinct on (u.pid) u.*
            from (select * from mine union all select * from goes_with union all select * from together) u
            join sellable s on s.product_id = u.pid
           order by u.pid, u.score desc) x
   order by x.score desc, x.reason
   limit greatest(1, least(coalesce(p_limit, 3), 10));
end;
$$;
revoke execute on function public.assistant_related(uuid, uuid[], integer) from public, service_role;
grant execute on function public.assistant_related(uuid, uuid[], integer) to anon, authenticated;

-- What RATION remembers now lists the pairings too; forgetting preferences deletes them.
create or replace function public.customer_memory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'preferences', (select to_jsonb(p) - 'user_id' from public.customer_preferences p where p.user_id = v_uid),
    'never_substitute', coalesce((select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'name', pr.name, 'unit_label', pr.unit_label) order by pr.name)
                                    from public.customer_product_prefs c join public.products pr on pr.id = c.product_id where c.user_id = v_uid and c.never_substitute), '[]'::jsonb),
    'pairings', coalesce((select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'name', a.name, 'unit_label', a.unit_label,
                                                              'suggest_id', c.suggest_id, 'suggest_name', b.name, 'suggest_unit_label', b.unit_label)
                                           order by a.name, b.name)
                            from public.customer_pairings c join public.products a on a.id = c.product_id join public.products b on b.id = c.suggest_id
                           where c.user_id = v_uid), '[]'::jsonb),
    'history', jsonb_build_object(
      'searches', (select count(*) from public.analytics_events where user_id = v_uid and event = 'search'),
      'views', (select count(*) from public.analytics_events where user_id = v_uid and event = 'product_view'),
      'cart_changes', (select count(*) from public.analytics_events where user_id = v_uid and event in ('add_to_cart', 'remove_from_cart')),
      'recent_searches', coalesce((select jsonb_agg(q) from (select query as q from public.analytics_events
                                     where user_id = v_uid and event = 'search' and query is not null group by query order by max(created_at) desc limit 10) x), '[]'::jsonb),
      'since', (select min(created_at) from public.analytics_events where user_id = v_uid))
  );
end;
$$;

create or replace function public.customer_forget_preferences()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  delete from public.customer_preferences where user_id = auth.uid();
  delete from public.customer_product_prefs where user_id = auth.uid();
  delete from public.customer_pairings where user_id = auth.uid();
end;
$$;
