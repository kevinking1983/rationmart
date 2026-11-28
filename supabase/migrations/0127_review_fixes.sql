-- 0127: fixes from the codebase check after wave 2 of the customer redesign (fixes build, 28 Nov 2026).
--
-- 1. Home rows read the customer's own delivered orders through orders_user_idx (user_id, created_at)
--    instead of every delivered order in the window (real_delivered_orders is a security definer
--    function, so the planner could not push the customer filter into it): because_you_bought,
--    brands_you_buy (the per-product counts once, not once per brand and product), top_up_suggestions.
-- 2. Privacy (DPDP): deleting an account also removes the location answers the person gave to someone
--    else's request (their point and phone sit on the requester's row), the words read from their
--    handwritten lists (photo_request_lines.written) and the AI's readings of their lists, whoever
--    asked for the reading. Expired location answers are deleted by the nightly housekeeping job
--    (it used to happen only when the next request was made).
-- 3. core.first_name is 0120's again (null when there is no name, so "Someone" and "the customer"
--    show where 0120 meant them); the family cart's "Family member" is core.household_first_name.
-- 4. Store workers and support never see a photo list the customer has not sent yet (a draft).
-- 5. Invite links for a family cart: at most 20 a day per household (TOO_MANY_REQUESTS).
-- 6. Order share links and location request links are kept as a sha256 hash, like the family cart's
--    invite links (a copy of the table no longer opens anyone's order or point). Because the link
--    cannot be read back, each "Share" makes a new link; earlier links keep working until sharing is
--    turned off (at most 10 at once). my_order_share no longer returns a token.
-- 7. "Confirmed by message" needs the customer's reply after the store's latest message.
-- 8. AI reports also take the delivery-time estimate (delivery_time_estimate) and the delivery app's
--    voice assistant (rider_assistant).
--
-- Replaced (each from its latest definition): because_you_bought, brands_you_buy, top_up_suggestions
-- (0118); core.account_erase (0126); public.purge_housekeeping (0084); core.first_name (0122, back to
-- 0120's); family_cart, household_invite_preview, family_cart_to_cart, create_household_invite (0122);
-- create_order_share, my_order_share, order_by_share_token, create_location_request,
-- my_location_request, cancel_location_request, location_request_by_token, answer_location_request
-- (0120); record_photo_call (0121); report_ai_answer (0112).
-- Altered: order_shares (token -> token_hash; index order_shares_one_on dropped), location_requests
-- (token -> token_hash); policies "photo_requests workers read" (0015) and "photo_requests support
-- read" (0017).
-- New: core.token_hash, core.household_first_name, core.purge_location_requests.

-- ---------------------------------------------------------------------------------------------
-- 1. Home rows: the customer's own orders through their index
-- ---------------------------------------------------------------------------------------------
create or replace function public.because_you_bought(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  s public.home_row_settings := core.home_rows();
  v_items jsonb;
  r record;
begin
  if not s.because_on or not core.discover_personal(v_uid) then
    return null;
  end if;
  for r in
    select oi.product_id, max(coalesce(o.delivered_at, o.created_at)) as at, max(oi.line_total) as spent,
           (select count(*) from public.discover_pairs d where d.store_id = p_store_id and d.product_id = oi.product_id) as partners
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '60 days'
     group by oi.product_id
     order by max(coalesce(o.delivered_at, o.created_at)) desc, 4 desc, max(oi.line_total) desc
     limit 15
  loop
    continue when r.partners < s.row_min_items;
    v_items := core.discover_row(p_store_id, core.bought_with(p_store_id, r.product_id), s.row_items);
    if jsonb_array_length(v_items) >= s.row_min_items then
      return (select jsonb_build_object('product', jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'unit_label', p.unit_label,
                                                                     'image', (select x from unnest(p.images) x where nullif(trim(x), '') is not null limit 1)),
                                        'items', v_items)
                from public.products p where p.id = r.product_id);
    end if;
  end loop;
  return null;
end;
$$;

create or replace function public.brands_you_buy(p_store_id uuid, p_limit integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  s public.home_row_settings := core.home_rows();
  v_out jsonb := '[]'::jsonb;
  v_cards jsonb;
  v_limit integer := least(coalesce(p_limit, 6), 6, s.row_items);
  -- How many of the customer's delivered orders (180 days) had each product: read once.
  v_times jsonb;
  r record;
begin
  if not s.brands_on or not core.discover_personal(v_uid) then
    return v_out;
  end if;
  select coalesce(jsonb_object_agg(x.product_id, x.times), '{}'::jsonb) into v_times
    from (select oi.product_id, count(distinct o.id) as times
            from public.orders o
            join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
           where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '180 days'
           group by oi.product_id) x;
  if v_times = '{}'::jsonb then
    return v_out;
  end if;
  for r in
    select b.id, b.name, b.slug, b.logo_url, count(distinct o.id) as orders, max(coalesce(o.delivered_at, o.created_at)) as last_at
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
      join public.products p on p.id = oi.product_id
      join public.brands b on b.id = p.brand_id
     where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '180 days'
     group by b.id, b.name, b.slug, b.logo_url
     order by count(distinct o.id) desc, max(coalesce(o.delivered_at, o.created_at)) desc
     limit 15
  loop
    v_cards := core.discover_row(p_store_id,
                 (select array_agg(p.id order by
                            coalesce((v_times->>p.id::text)::integer, 0) desc,
                            (select count(*) from public.discover_pairs d where d.store_id = p_store_id and d.product_id = p.id) desc,
                            p.name)
                    from public.products p
                    join public.inventory i on i.store_id = p_store_id and i.product_id = p.id and i.listed
                   where p.brand_id = r.id and p.is_active),
                 2);
    continue when jsonb_array_length(v_cards) < 2;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.name, 'slug', r.slug, 'logo_url', r.logo_url,
                                                           'orders', r.orders, 'products', v_cards));
    exit when jsonb_array_length(v_out) >= v_limit;
  end loop;
  if jsonb_array_length(v_out) < 2 then
    return '[]'::jsonb;
  end if;
  return v_out;
end;
$$;

create or replace function public.top_up_suggestions(p_store_id uuid, p_limit integer default 6)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := core.discover_caller(p_store_id);
  s public.home_row_settings := core.home_rows();
  v_ids uuid[];
begin
  if not s.top_up_on or not core.discover_personal(v_uid) then
    return '[]'::jsonb;
  end if;
  with mine as (
    select oi.product_id, count(distinct o.id) as times, max(coalesce(o.delivered_at, o.created_at)) as last_at,
           extract(epoch from max(coalesce(o.delivered_at, o.created_at)) - min(coalesce(o.delivered_at, o.created_at))) / 86400
             / nullif(count(distinct o.id) - 1, 0) as gap_days
      from public.orders o join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '120 days'
     group by oi.product_id having count(distinct o.id) >= 2
  )
  select array_agg(m.product_id order by m.times desc, m.last_at) into v_ids
    from mine m
   where m.gap_days is null or (now() - m.last_at) >= make_interval(secs => m.gap_days * 86400 * 0.8);
  return coalesce((
    select jsonb_agg(c.card || jsonb_build_object('quantity', least(q.quantity, c.available)) order by c.n)
      from (select * from core.discover_cards(p_store_id, v_ids) order by n limit least(greatest(coalesce(p_limit, 6), 1), 12)) c
      cross join lateral (select mode() within group (order by oi.quantity) as quantity
                            from public.orders o
                            join public.order_items oi on oi.order_id = o.id and oi.product_id = c.product_id and oi.quantity > 0
                           where o.user_id = v_uid and o.status = 'delivered' and o.created_at >= now() - interval '120 days') q), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Names: 0120's first name again; the family cart's own
-- ---------------------------------------------------------------------------------------------
-- "Lakshmi" from "Lakshmi Devi"; null when there is no name (callers say "Someone", "the customer").
create or replace function core.first_name(p_full_name text)
returns text language sql immutable set search_path = public as $$
  select nullif(split_part(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g'), ' ', 1), '');
$$;
-- What the household sees of a person: the first word of their name, or "Family member".
create or replace function core.household_first_name(p_full_name text)
returns text language sql immutable set search_path = public as $$
  select coalesce(core.first_name(p_full_name), 'Family member');
$$;
revoke execute on function core.first_name(text), core.household_first_name(text) from public, anon, authenticated, service_role;

-- The family cart's views (latest: 0122), with the household's name for a person.
create or replace function public.family_cart()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  m public.household_members%rowtype;
  v_payer boolean;
  s public.family_cart_settings%rowtype;
  v_open public.family_cart_handoffs%rowtype;
  v_last public.family_cart_handoffs%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into s from public.family_cart_settings where id;
  select * into m from public.household_members where user_id = v_uid;
  if m.id is null then
    return jsonb_build_object('household', null, 'limits', jsonb_build_object('max_members', s.max_members, 'max_lines', s.max_lines));
  end if;
  v_payer := m.role = 'payer';
  select * into v_open from public.family_cart_handoffs where household_id = m.household_id and status = 'open';
  select * into v_last from public.family_cart_handoffs where household_id = m.household_id and status = 'ordered' order by closed_at desc limit 1;
  return jsonb_build_object(
    'household', jsonb_build_object(
      'id', m.household_id,
      'me', jsonb_build_object('member_id', m.id, 'role', m.role, 'can_order', v_payer, 'joined_at', m.joined_at),
      'members', coalesce((
        select jsonb_agg(jsonb_build_object('member_id', x.id, 'first_name', core.household_first_name(p.full_name), 'role', x.role,
                                            'joined_at', x.joined_at, 'me', x.user_id = v_uid)
                         order by (x.role = 'payer') desc, x.joined_at, x.id)
          from public.household_members x join public.profiles p on p.id = x.user_id
         where x.household_id = m.household_id), '[]'::jsonb),
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', l.id, 'product_id', l.product_id, 'slug', pr.slug, 'name', pr.name, 'unit_label', pr.unit_label,
                 'image', pr.images[1], 'price', pr.price, 'mrp', pr.mrp, 'quantity', l.quantity, 'note', l.note,
                 'added_by', core.household_first_name(p.full_name), 'mine', l.added_by = v_uid, 'added_at', l.added_at,
                 'can_change', l.added_by = v_uid or v_payer)
               order by l.added_at, l.id)
          from public.family_cart_items l
          join public.products pr on pr.id = l.product_id
          join public.profiles p on p.id = l.added_by
         where l.household_id = m.household_id and l.handoff_id is null), '[]'::jsonb),
      -- "<payer> is ordering these": in the payer's cart, waiting for the order.
      'ordering', case when v_open.id is not null then jsonb_build_object(
        'by', (select core.household_first_name(full_name) from public.profiles where id = v_open.payer_id),
        'since', v_open.moved_at,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', l.id, 'product_id', l.product_id, 'slug', pr.slug, 'name', pr.name, 'unit_label', pr.unit_label,
                   'image', pr.images[1], 'price', pr.price, 'mrp', pr.mrp, 'quantity', l.quantity, 'note', l.note,
                   'added_by', core.household_first_name(p.full_name), 'mine', l.added_by = v_uid, 'added_at', l.added_at, 'can_change', false)
                 order by l.added_at, l.id)
            from public.family_cart_items l
            join public.products pr on pr.id = l.product_id
            join public.profiles p on p.id = l.added_by
           where l.handoff_id = v_open.id), '[]'::jsonb)) end,
      -- "Ordered by <payer>".
      'last_order', case when v_last.id is not null then jsonb_build_object(
        'by', (select core.household_first_name(full_name) from public.profiles where id = v_last.payer_id),
        'at', v_last.closed_at,
        'lines_ordered', v_last.lines_ordered,
        'lines_returned', v_last.lines_returned,
        'cancelled', coalesce((select o.status::text in ('cancelled', 'refunded') from public.orders o where o.id = v_last.order_id), false)) end,
      'invites', case when v_payer then jsonb_build_object(
        'active', (select count(*) from public.household_invites i where i.household_id = m.household_id and i.stopped_at is null and i.expires_at > now()),
        'joined_by_link', (select coalesce(sum(i.uses), 0) from public.household_invites i where i.household_id = m.household_id)) end),
    'limits', jsonb_build_object('max_members', s.max_members, 'max_lines', s.max_lines));
end;
$$;

create or replace function public.household_invite_preview(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  i public.household_invites%rowtype;
  v_mine uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into i from public.household_invites where token_hash = encode(sha256(convert_to(coalesce(btrim(p_token), ''), 'UTF8')), 'hex');
  if i.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if i.stopped_at is not null or i.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  -- Someone alone in an empty household of their own moves over when joining (join_household).
  select m.household_id into v_mine from public.household_members m
   where m.user_id = auth.uid()
     and (m.household_id = i.household_id
          or exists (select 1 from public.household_members o where o.household_id = m.household_id and o.user_id <> m.user_id)
          or exists (select 1 from public.family_cart_items l where l.household_id = m.household_id));
  return jsonb_build_object(
    'status', case when v_mine = i.household_id then 'member'
                   when v_mine is not null then 'in_another'
                   when (select count(*) from public.household_members where household_id = i.household_id) >= (select max_members from public.family_cart_settings where id) then 'full'
                   else 'ok' end,
    'payer', (select core.household_first_name(p.full_name) from public.households h join public.profiles p on p.id = h.payer_id where h.id = i.household_id),
    'members', (select count(*) from public.household_members where household_id = i.household_id),
    'expires_at', i.expires_at);
end;
$$;

create or replace function public.family_cart_to_cart()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  m public.household_members%rowtype;
  v_handoff uuid;
  v_moved uuid[];
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = v_uid;
  if m.id is null then
    raise exception 'NOT_IN_HOUSEHOLD' using errcode = 'P0001';
  end if;
  if m.role <> 'payer' then
    raise exception 'PAYER_ONLY' using errcode = 'P0001';
  end if;
  perform 1 from public.households where id = m.household_id for update;
  if not exists (select 1 from public.family_cart_items where household_id = m.household_id and handoff_id is null) then
    raise exception 'LIST_EMPTY' using errcode = 'P0001';
  end if;
  select id into v_handoff from public.family_cart_handoffs where household_id = m.household_id and status = 'open';
  if v_handoff is null then
    insert into public.family_cart_handoffs (household_id, payer_id) values (m.household_id, v_uid) returning id into v_handoff;
  else
    -- The new lines count from now: an order placed before them is not theirs.
    update public.family_cart_handoffs set moved_at = now() where id = v_handoff;
  end if;
  with moved as (
    update public.family_cart_items set handoff_id = v_handoff
     where household_id = m.household_id and handoff_id is null
    returning id)
  select array_agg(id) into v_moved from moved;
  return jsonb_build_object(
    'handoff_id', v_handoff,
    'lines', (
      select jsonb_agg(x order by x->>'name')
        from (select jsonb_build_object(
                       'product_id', l.product_id, 'slug', pr.slug, 'name', pr.name, 'unit_label', pr.unit_label,
                       'quantity', least(sum(l.quantity), 50)::int,
                       'added_by', jsonb_agg(distinct core.household_first_name(p.full_name)),
                       'notes', coalesce(jsonb_agg(jsonb_build_object('by', core.household_first_name(p.full_name), 'note', l.note) order by l.added_at)
                                           filter (where l.note is not null), '[]'::jsonb)) as x
                from public.family_cart_items l
                join public.products pr on pr.id = l.product_id
                join public.profiles p on p.id = l.added_by
               where l.id = any(v_moved)
               group by l.product_id, pr.slug, pr.name, pr.unit_label) g));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Family cart invites: at most 20 a day per household (create_household_invite, latest: 0122)
-- ---------------------------------------------------------------------------------------------
-- The payer's invite link (the household is made on first use, with the caller as the payer). Each
-- call makes a new link; older ones keep working until they expire (at most 10 at once).
create or replace function public.create_household_invite()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  m public.household_members%rowtype;
  v_household uuid;
  v_token text;
  v_expires timestamptz;
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = v_uid;
  if m.id is null then
    insert into public.households (payer_id) values (v_uid) returning id into v_household;
    insert into public.household_pings (household_id) values (v_household);
    insert into public.household_members (household_id, user_id, role) values (v_household, v_uid, 'payer');
  elsif m.role <> 'payer' then
    raise exception 'PAYER_ONLY' using errcode = 'P0001';
  else
    v_household := m.household_id;
  end if;
  if (select count(*) from public.household_members where household_id = v_household) >= (select max_members from public.family_cart_settings where id) then
    raise exception 'HOUSEHOLD_FULL' using errcode = 'P0001';
  end if;
  -- A link per family member, not a stream of them.
  if (select count(*) from public.household_invites where household_id = v_household and created_at > now() - interval '1 day') >= 20 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = 'P0001';
  end if;
  -- 16 random bytes, as letters, digits, - and _ (22 characters) for the link.
  v_token := translate(rtrim(encode(uuid_send(gen_random_uuid()), 'base64'), '='), '+/', '-_');
  v_expires := now() + make_interval(days => (select invite_days from public.family_cart_settings where id));
  insert into public.household_invites (household_id, token_hash, created_by, expires_at)
  values (v_household, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_uid, v_expires);
  update public.household_invites set stopped_at = now()
   where id in (select id from public.household_invites
                 where household_id = v_household and stopped_at is null and expires_at > now()
                 order by created_at desc offset 10);
  return jsonb_build_object('token', v_token, 'expires_at', v_expires, 'household_id', v_household);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Share and location links kept as a hash (as household_invites, 0122)
-- ---------------------------------------------------------------------------------------------
-- sha256 (hex) of a link's token, as the family cart's invites.
create or replace function core.token_hash(p_token text)
returns text language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(coalesce(btrim(p_token), ''), 'UTF8')), 'hex');
$$;
revoke execute on function core.token_hash(text) from public, anon, authenticated, service_role;

alter table public.order_shares add column token_hash text;
update public.order_shares set token_hash = core.token_hash(token);
alter table public.order_shares alter column token_hash set not null, drop column token;
alter table public.order_shares add constraint order_shares_token_hash_key unique (token_hash);
-- Several links can be on at once (each Share makes one); stop_order_share stops them all.
drop index public.order_shares_one_on;
create index order_shares_order_on on public.order_shares (order_id, created_at desc) where stopped_at is null;
comment on column public.order_shares.token_hash is 'sha256 (hex) of the token in the link (0127): the link itself is never stored.';

alter table public.location_requests add column token_hash text;
update public.location_requests set token_hash = core.token_hash(token);
alter table public.location_requests alter column token_hash set not null, drop column token;
alter table public.location_requests add constraint location_requests_token_hash_key unique (token_hash);
comment on column public.location_requests.token_hash is 'sha256 (hex) of the token in the link (0127): the link itself is never stored.';

-- The customer's own order: a new link each time (the link cannot be read back). Earlier links keep
-- working until sharing is turned off; at most 10 at once (the oldest stop).
create or replace function public.create_order_share(p_order_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.status in ('cancelled', 'refunded') or core.share_closes_at(o) <= now() then
    raise exception 'ORDER_CLOSED' using errcode = 'P0001';
  end if;
  insert into public.order_shares (order_id, user_id, token_hash) values (o.id, auth.uid(), core.token_hash(v_token));
  update public.order_shares set stopped_at = now()
   where id in (select id from public.order_shares where order_id = o.id and stopped_at is null order by created_at desc, id offset 10);
  return v_token;
end;
$$;

-- The customer's order page: is sharing on (links: how many work), and until when it works.
create or replace function public.my_order_share(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('created_at', max(s.created_at), 'links', count(*), 'closes_at', core.share_closes_at(o),
                                    'working', core.share_closes_at(o) is null or core.share_closes_at(o) > now())
            from public.order_shares s where s.order_id = o.id and s.stopped_at is null
          having count(*) > 0);
end;
$$;

-- What the receiver sees: only the order's progress. No prices, no phone numbers, no street.
create or replace function public.order_by_share_token(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.order_shares%rowtype;
  o public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into s from public.order_shares where token_hash = core.token_hash(p_token);
  if not found or p_token is null then
    raise exception 'SHARE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if s.stopped_at is not null then
    raise exception 'SHARE_OFF' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = s.order_id;
  if core.share_closes_at(o) <= now() then
    raise exception 'SHARE_EXPIRED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'status', o.status,
    'channel', o.channel,
    'for_whom', o.for_whom,
    'placed_at', o.created_at,
    'promised_at', o.promised_at,
    'slot_start', o.slot_start,
    'slot_end', o.slot_end,
    'delivered_at', o.delivered_at,
    -- Each step once, when it first happened.
    'timeline', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'at', e.at) order by e.at)
                            from (select ev.status, min(ev.created_at) as at from public.order_events ev
                                   where ev.order_id = o.id and ev.status <> 'pending_payment' group by ev.status) e), '[]'::jsonb),
    'store_name', (select st.name from public.stores st where st.id = o.store_id),
    'rider_first_name', case when o.rider_id is not null then (select core.first_name(p.full_name) from public.profiles p where p.id = o.rider_id) end,
    'items', (select count(*) from public.order_items i where i.order_id = o.id),
    'units', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id),
    'area', nullif(concat_ws(' ', nullif(trim(o.address_snapshot->>'city'), ''), nullif(trim(o.address_snapshot->>'pincode'), '')), ''),
    'receiver_first_name', core.first_name(o.address_snapshot->>'recipient_name'),
    'from_first_name', (select core.first_name(p.full_name) from public.profiles p where p.id = o.user_id),
    'closes_at', core.share_closes_at(o),
    -- The customer opening their own link: the app can show the full order instead.
    'is_mine', o.user_id = auth.uid(),
    'order_id', case when o.user_id = auth.uid() then o.id end);
end;
$$;

-- Answers are personal data: kept two days past their expiry, then deleted (the nightly
-- housekeeping job, below).
create or replace function core.purge_location_requests()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  delete from public.location_requests where expires_at < now() - interval '2 days';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function core.purge_location_requests() from public, anon, authenticated, service_role;

create or replace function public.create_location_request(p_receiver_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(regexp_replace(trim(coalesce(p_receiver_name, '')), '\s+', ' ', 'g'), '');
  v_token text := replace(gen_random_uuid()::text, '-', '');
  r public.location_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  if v_name is null or char_length(v_name) > 60 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A link per receiver, not a stream of them.
  if (select count(*) from public.location_requests where user_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = 'P0001';
  end if;
  insert into public.location_requests (user_id, receiver_name, expires_at, token_hash)
  values (auth.uid(), v_name, now() + make_interval(hours => (core.for_others_settings()).location_request_hours), core.token_hash(v_token))
  returning * into r;
  return jsonb_build_object('id', r.id, 'token', v_token, 'expires_at', r.expires_at);
end;
$$;

-- The requester's checkout: waiting, answered (with the point and, when shared, the phone),
-- expired or cancelled.
create or replace function public.my_location_request(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token_hash = core.token_hash(p_token) and user_id = auth.uid();
  if not found then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
  v_status := core.location_request_status(r);
  return jsonb_build_object('id', r.id, 'token', btrim(p_token), 'receiver_name', r.receiver_name, 'status', v_status,
                            'created_at', r.created_at, 'expires_at', r.expires_at)
         || case when v_status = 'answered' then
              jsonb_build_object('answered_at', r.answered_at, 'lat', r.lat, 'lng', r.lng, 'line1', r.line1, 'landmark', r.landmark,
                                 'area', r.area, 'city', r.city, 'state', r.state, 'pincode', r.pincode,
                                 'phone', case when r.share_phone then r.phone end)
            else '{}'::jsonb end;
end;
$$;

create or replace function public.cancel_location_request(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  update public.location_requests set cancelled_at = coalesce(cancelled_at, now())
   where token_hash = core.token_hash(p_token) and user_id = auth.uid();
  if not found then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- The receiver's screen: "<first name> wants to send you something. Where should it go?"
create or replace function public.location_request_by_token(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token_hash = core.token_hash(p_token);
  if not found or p_token is null then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'from_first_name', coalesce((select core.first_name(p.full_name) from public.profiles p where p.id = r.user_id), 'Someone'),
    'receiver_name', r.receiver_name,
    'status', core.location_request_status(r),
    'expires_at', r.expires_at,
    'is_mine', r.user_id = auth.uid(),
    'answered_by_me', r.answered_by = auth.uid(),
    -- Someone else has answered: this person cannot change it.
    'answered_by_other', r.answered_by is not null and r.answered_by <> auth.uid())
    -- The receiver sees their own answer again (to change it while the link works).
    || case when r.answered_by = auth.uid() then
         jsonb_build_object('lat', r.lat, 'lng', r.lng, 'line1', r.line1, 'landmark', r.landmark, 'share_phone', r.share_phone)
       else '{}'::jsonb end;
end;
$$;

-- The receiver answers (and may change their answer while the link works).
create or replace function public.answer_location_request(p_token text, p_lat double precision, p_lng double precision,
                                                          p_line1 text, p_landmark text, p_share_phone boolean,
                                                          p_area text default null, p_city text default null,
                                                          p_state text default null, p_pincode text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.location_requests%rowtype;
  v_line1 text := nullif(regexp_replace(trim(coalesce(p_line1, '')), '\s+', ' ', 'g'), '');
  v_landmark text := nullif(regexp_replace(trim(coalesce(p_landmark, '')), '\s+', ' ', 'g'), '');
  v_area text := nullif(trim(coalesce(p_area, '')), '');
  v_city text := nullif(trim(coalesce(p_city, '')), '');
  v_state text := nullif(trim(coalesce(p_state, '')), '');
  v_pincode text := nullif(regexp_replace(coalesce(p_pincode, ''), '\s', '', 'g'), '');
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into r from public.location_requests where token_hash = core.token_hash(p_token) for update;
  if not found or p_token is null then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.user_id = auth.uid() then
    raise exception 'OWN_REQUEST' using errcode = 'P0001';
  end if;
  if r.cancelled_at is not null then
    raise exception 'REQUEST_CANCELLED' using errcode = 'P0001';
  end if;
  if r.expires_at <= now() then
    raise exception 'REQUEST_EXPIRED' using errcode = 'P0001';
  end if;
  if r.answered_by is not null and r.answered_by <> auth.uid() then
    raise exception 'ALREADY_ANSWERED' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or v_line1 is null or char_length(v_line1) > 200 or char_length(coalesce(v_landmark, '')) > 200
     or char_length(coalesce(v_area, '')) > 200 or char_length(coalesce(v_city, '')) > 80 or char_length(coalesce(v_state, '')) > 80
     or (v_pincode is not null and v_pincode !~ '^[1-9][0-9]{5}$') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.location_requests
     set answered_by = auth.uid(), answered_at = now(), lat = p_lat, lng = p_lng, line1 = v_line1, landmark = v_landmark,
         area = v_area, city = v_city, state = v_state, pincode = v_pincode,
         share_phone = coalesce(p_share_phone, false),
         phone = case when coalesce(p_share_phone, false) then (select p.phone from public.profiles p where p.id = auth.uid()) end
   where id = r.id;
  return public.location_request_by_token(p_token);
end;
$$;

-- The nightly housekeeping (latest: 0084) also deletes old location answers.
create or replace function public.purge_housekeeping()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.purge_housekeeping_base();
  perform public.ai_purge_readings();
  perform public.purge_area_waitlist();
  perform core.purge_location_requests();
end;
$$;
revoke execute on function public.purge_housekeeping() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Photo lists: a draft is the customer's alone until they send it
-- ---------------------------------------------------------------------------------------------
drop policy "photo_requests workers read" on public.photo_requests;
create policy "photo_requests workers read" on public.photo_requests for select using (status <> 'draft' and public.can_work_store(store_id));
drop policy "photo_requests support read" on public.photo_requests;
create policy "photo_requests support read" on public.photo_requests for select using (status <> 'draft' and public.is_support());

-- ---------------------------------------------------------------------------------------------
-- 7. "Confirmed by message": the customer answered the store's latest message
-- ---------------------------------------------------------------------------------------------
-- How the call went. no_answer: shown again after the team's retry time; call_later: at the time
-- the customer asked for (within a day); confirmed_by_message: the customer replied after the
-- store's latest message (NO_MESSAGE_SENT before any message, NO_REPLY while it waits for one).
-- A call made from another phone (nothing logged since the last outcome) still counts as an attempt.
create or replace function public.record_photo_call(p_request_id uuid, p_outcome text, p_note text default null, p_next_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype := core.photo_request_work(p_request_id);
  v_next timestamptz;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_last_outcome timestamptz;
  v_last_message bigint;
  v_counts boolean;
begin
  if p_outcome is null or p_outcome not in ('no_answer', 'call_later', 'confirmed', 'confirmed_by_message') or char_length(v_note) > 1000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_outcome = 'no_answer' then
    v_next := now() + make_interval(mins => (select retry_minutes from public.photo_order_settings where id));
  elsif p_outcome = 'call_later' then
    if p_next_at is null or p_next_at <= now() or p_next_at > now() + interval '24 hours' then
      raise exception 'BAD_TIME' using errcode = 'P0001';
    end if;
    v_next := p_next_at;
  elsif p_outcome = 'confirmed_by_message' then
    -- Events in the order they were written (ids), so a reply typed the same second still counts.
    select max(id) into v_last_message from public.photo_request_events where request_id = r.id and kind = 'message';
    if v_last_message is null then
      raise exception 'NO_MESSAGE_SENT' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.photo_request_events where request_id = r.id and kind = 'reply' and id > v_last_message) then
      raise exception 'NO_REPLY' using errcode = 'P0001';
    end if;
  end if;
  select max(created_at) into v_last_outcome from public.photo_request_events where request_id = r.id and kind = 'outcome';
  v_counts := p_outcome <> 'confirmed_by_message'
              and not exists (select 1 from public.photo_request_events where request_id = r.id and kind = 'call'
                               and (v_last_outcome is null or created_at > v_last_outcome));
  insert into public.photo_request_events (request_id, user_id, kind, outcome, body, next_call_at, by_user)
  values (r.id, r.user_id, 'outcome', p_outcome, v_note, v_next, auth.uid());
  update public.photo_requests
     set call_status = p_outcome, next_call_at = v_next, agreed_note = coalesce(v_note, agreed_note),
         call_attempts = call_attempts + case when v_counts then 1 else 0 end,
         called_by = auth.uid(), called_at = now()
   where id = r.id
  returning * into r;
  return jsonb_build_object('call_status', r.call_status, 'call_attempts', r.call_attempts, 'next_call_at', r.next_call_at, 'agreed_note', r.agreed_note);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. AI reports: the delivery-time estimate and the delivery app's voice assistant too
-- ---------------------------------------------------------------------------------------------
-- A customer (or a delivery partner, from the delivery app) reports an AI answer. At most 20 a day per person.
create or replace function public.report_ai_answer(p_feature text, p_answer text, p_reason text, p_asked text default null,
                                                   p_note text default null, p_recommendation_id uuid default null, p_surface text default 'app')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_rec uuid;
  v_answer text := left(core.ai_report_scrub(p_answer), 3000);
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if coalesce(p_feature, '') not in ('voice_order', 'smart_search', 'photo_search', 'lens_search', 'list_to_cart', 'photo_reading',
                                     'delivery_time_estimate', 'rider_assistant')
     or coalesce(p_reason, '') not in ('wrong', 'harmful', 'offensive', 'not_relevant', 'other')
     or coalesce(p_surface, '') not in ('website', 'app') or v_answer is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ai_reports where reporter_id = v_uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'REPORT_LIMIT' using errcode = 'P0001';
  end if;
  -- Only a suggestion made for this person is linked (never someone else's).
  select id into v_rec from public.ai_recommendations where id = p_recommendation_id and requested_by = v_uid;
  insert into public.ai_reports (feature, recommendation_id, reporter_id, surface, reason, note, asked, answer)
  values (p_feature, v_rec, v_uid, p_surface, p_reason, left(core.ai_report_scrub(p_note), 500), left(core.ai_report_scrub(p_asked), 1000), v_answer)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Deleting an account (core.account_erase, latest: 0126): location answers given to others,
--    the words read from the person's lists and the AI's readings of them
-- ---------------------------------------------------------------------------------------------
create or replace function core.account_erase(p_user uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_profile public.profiles%rowtype;
  v_kind text;
  v_erased jsonb := '{}'::jsonb;
  v_kept jsonb;
  v_n integer;
  v_auth boolean := true;
  v_set text;
  r record;
  -- Kept: money, orders, the B2B buyer's tax details, ratings, staff tables, and tables handled below.
  v_keep text[] := array['profiles', 'customer_dues', 'business_profiles', 'coupons', 'order_ratings', 'delivery_ratings',
                         'owners', 'store_members', 'support_agents', 'admin_auto_work', 'two_step_resets', 'photo_requests'];
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_kind := coalesce(core.account_kind(p_user), 'customer');

  if v_kind = 'customer' then
    -- The AI's readings of the person's handwritten lists hold their words, whoever asked for the
    -- reading (often the store): the text goes, the counts stay (0127). Before the lists themselves
    -- go, so the readings of deleted lists are found too.
    update public.ai_recommendations a
       set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(a.text_deleted_at, now())
     where a.subject_type = 'photo_request'
       and a.subject_id in (select pr.id::text from public.photo_requests pr where pr.user_id = p_user)
       and (a.input_summary is not null or a.output is not null or a.final_output is not null);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_readings', v_n); end if;
    -- Photo orders that never became an order go; those that did keep their photos with the bill.
    delete from public.photo_requests pr where pr.user_id = p_user and not exists (select 1 from public.orders o where o.photo_request_id = pr.id);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_requests', v_n); end if;
    -- Kept photo orders (they became orders): the customer's note and what was agreed on the
    -- store's confirmation call (0121) are the person's own words, so they go.
    update public.photo_requests set note = null, agreed_note = null
     where user_id = p_user and (note is not null or agreed_note is not null);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_notes', v_n); end if;
    -- The words the store read from the kept lists (the lines themselves stay with the bill).
    update public.photo_request_lines l set written = null
      from public.photo_requests pr
     where pr.id = l.request_id and pr.user_id = p_user and l.written is not null;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_lines', v_n); end if;
    -- The calls and messages on the person's photo orders (0121): the messages both ways and the
    -- call outcomes' notes hold the person's words, so the rows go (the loop below would remove them
    -- by user_id too; doing it here keeps it true if that column ever changes).
    delete from public.photo_request_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_events', v_n); end if;
    -- Shopping history (views, searches, cart changes).
    delete from public.analytics_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('analytics_events', v_n); end if;
    -- Everything else that belongs only to the person (it would go with the profile): addresses, cart,
    -- preferences, pairings, stock alerts, plans, reviews, push tokens, waitlists, sign-ups, and tables
    -- added later that point to the person the same way.
    for r in
      select c.conrelid::regclass::text as tbl, a.attname::text as col
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
         and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
         and a.attname = 'user_id'
         and c.conrelid::regclass::text <> all (v_keep)
       order by 1
    loop
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_erased := v_erased || jsonb_build_object(r.tbl, v_n); end if;
    end loop;
    -- Past orders: the street address goes, the area and pincode stay. The delivery point stays only
    -- where a rider was paid by the distance to it. A B2B order's buyer details stay (the invoice).
    update public.orders o
       set address_snapshot = jsonb_strip_nulls(jsonb_build_object(
             'label', o.address_snapshot->'label', 'area', o.address_snapshot->'area', 'city', o.address_snapshot->'city',
             'state', o.address_snapshot->'state', 'pincode', o.address_snapshot->'pincode', 'erased', true)
             || case when o.rider_id is not null
                       or exists (select 1 from public.rider_tab_lines l where l.order_id = o.id)
                       or exists (select 1 from public.failed_deliveries f where f.order_id = o.id)
                     then jsonb_strip_nulls(jsonb_build_object('lat', o.address_snapshot->'lat', 'lng', o.address_snapshot->'lng'))
                     else '{}'::jsonb end),
           customer_note = null
     where o.user_id = p_user and o.business_snapshot is null and o.address_snapshot is not null
       and not (o.address_snapshot ? 'erased');
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('order_addresses', v_n); end if;
    update public.orders set customer_note = null where user_id = p_user and customer_note is not null;
    update public.order_ratings set note = null where user_id = p_user and note is not null;
    -- Help requests stay (refund approvals hang on them); the customer's own words go.
    update public.support_messages set body = '(Removed when the account was deleted)', attachments = '{}'
     where author_id = p_user and body is distinct from '(Removed when the account was deleted)';
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('support_messages', v_n); end if;
  else
    -- A delivery partner: offline at once, live position and phones gone; pay records stay.
    delete from public.rider_locations where rider_id = p_user;
    delete from public.push_tokens where user_id = p_user;
    update public.rider_offers set status = 'cancelled', closed_at = now() where rider_id = p_user and status = 'offered';
  end if;

  -- Anything the person wrote on another customer's photo order (a store message, a call note): the
  -- words go, the record of the call stays for that order.
  update public.photo_request_events set body = null where by_user = p_user and body is not null;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_texts', v_n); end if;

  -- Where the person shared their own location for someone else's order (0120): their point and,
  -- when shared, their phone sit on the asker's request, so the request goes (an address made from
  -- it keeps its own copy, as any address does).
  delete from public.location_requests where answered_by = p_user;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('location_answers', v_n); end if;

  -- What was asked of the AI (the text); the counts stay for the AI scorecard.
  update public.ai_recommendations
     set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(text_deleted_at, now())
   where requested_by = p_user and (input_summary is not null or output is not null or final_output is not null);
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('ai_texts', v_n); end if;

  update public.profiles
     set full_name = case when v_kind = 'rider' then 'Deleted delivery partner' else 'Deleted customer' end,
         phone = null, email = null, avatar_url = null, referral_code = null
   where id = p_user;

  -- The login: no phone, no e-mail, no way back in. Columns and tables are checked first (the test
  -- database has a small copy of auth.users). Without the rights, the rest still counts and the
  -- Console shows that the login needs removing by hand.
  begin
    select string_agg(format('%I = %s', c.column_name, case c.column_name when 'raw_user_meta_data' then '''{}''::jsonb'
                                                                          when 'phone_change' then ''''''
                                                                          when 'email_change' then ''''''
                                                                          else 'null' end), ', ')
      into v_set
      from information_schema.columns c
     where c.table_schema = 'auth' and c.table_name = 'users'
       and c.column_name in ('phone', 'email', 'phone_change', 'email_change', 'raw_user_meta_data');
    if v_set is not null then
      execute format('update auth.users set %s where id = $1', v_set) using p_user;
    end if;
    if to_regclass('auth.identities') is not null then execute 'delete from auth.identities where user_id = $1' using p_user; end if;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id::text = $1::text' using p_user; end if;
    if to_regclass('auth.mfa_factors') is not null then execute 'delete from auth.mfa_factors where user_id = $1' using p_user; end if;
  exception when insufficient_privilege then
    v_auth := false;
  end;

  v_kept := jsonb_strip_nulls(jsonb_build_object(
    'orders', (select count(*) from public.orders where user_id = p_user or rider_id = p_user),
    'wallet_balance', v_profile.wallet_balance,
    'wallet_entries', (select count(*) from public.wallet_transactions where user_id = p_user),
    'dues', (select count(*) from public.customer_dues where user_id = p_user),
    'help_requests', (select count(*) from public.support_tickets where user_id = p_user),
    'business_details', (select count(*) from public.business_profiles where user_id = p_user)));
  return jsonb_build_object('kind', v_kind, 'erased', v_erased, 'kept', v_kept, 'login_removed', v_auth, 'by', p_by);
end;
$$;
revoke execute on function core.account_erase(uuid, uuid) from public, anon, authenticated, service_role;
