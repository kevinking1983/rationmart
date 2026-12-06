-- 0190: where each customer came from, and one welcome benefit per home kept Off (sources build; next-level review
-- points 151 and 152, scheduled 6 Dec 2026). Fixed rules and plain figures; nothing here is AI.
--
-- Point 151, built on what exists (invite links carry the code since 0166, profiles.referred_by, Console > Coupons):
-- 1. Ways in: an admin makes a labelled link for each poster, leaflet or message (source_links, Reports > Where
--    customers came from: https://<website>/from/<label>, and its QR code drawn by the website). Opening it keeps the
--    label: on the website in the tab's session storage (no cookie, nothing else), in the app through the link; once
--    the person is logged in, the app or website hands it to the account (note_my_arrival), where it waits for the
--    first order. Only labels an admin made are kept. The app also says once which app the account first used (the
--    Play Store build, another Android build, the website), for "Play Store".
-- 2. Saved once per account at the first order (customer_sources): the link's label, or a friend's invite
--    (referred_by), or the coupon (its code), or the Play Store, or don't know, in that order. A trigger on orders
--    does it when a customer's first 10-minute, 2-day or morning order is placed (an online order once it is paid);
--    B2B orders never count (customers and businesses kept apart). place_order is not replaced.
-- 3. An optional one-tap "How did you hear about us?" on the order page after the first order (Friend, Poster,
--    WhatsApp, Google, Other, or Skip): how_heard_ask / how_heard_answer, once per account.
-- 4. Reports > Where customers came from (report_customer_sources_core / admin_customer_sources): per source, new
--    customers a week, their first order amount and how many ordered again within 30 days; per coupon, how many used
--    it, how many were new customers, the discount given and how many came back; the "How did you hear" answers. It
--    takes Console 2's lists (p_exclude, p_only): a customer's first order is their first that passes them.
--    Only the label is kept: no third-party or advertising trackers, nothing sent to other companies (the privacy
--    policy says so). Account deletion removes the account's row (it points to the person, 0112's loop).
--
-- Point 152, built and kept Off (owner, 6 Dec 2026): the welcome coupon stays one per customer account (Uses per
-- customer, unchanged). Behind a Settings switch (welcome_rules.per_home_on, Off; Settings > Customers > One welcome
-- offer per home; settings log 'welcome_rules'), a fixed rule:
--    - a home is the same map spot (within welcome_rules.home_metres, 30 m to start) and the same house, flat or door
--      (the address's first line, letters and digits only); different flats are different homes;
--    - a second account at a home that already had a welcome benefit (a first-order coupon on a live order, or a
--      referral's welcome reward) is refused the first-order coupon at checkout: WELCOME_USED_AT_HOME, "This welcome
--      offer was already used at this address" (trigger welcome_home_coupon_check on coupon_redemptions, as 0087's
--      targeting check; the place-order Edge Function notes the refusal, welcome_refusal_note; never when Console 2
--      brings back an order it voided, ration.restoring);
--    - no referral reward when the friend and the inviter share a home, or the friend's home already had one
--      (reward_referral_on_delivery, the money build's 0161 definition with one block added);
--    - an admin may allow one by hand, logged under them with the reason (admin_welcome_allow; a referral reward then
--      paid, or kept owed while the wallet is Off, as 0161);
--    - Console > Coupons lists the welcome benefits refused (admin_welcome_refusals).
--    While Off nothing changes for anyone: the check reads the switch and stops. The switch is on the "Built, waiting
--    for you" card (core.setup_switches).
--
-- New: tables source_links, customer_sources, welcome_rules, welcome_refusals; functions core.customer_source_save,
-- core.customer_source_stamp (trigger), public.note_my_arrival, public.how_heard_ask, public.how_heard_answer,
-- public.admin_source_links, public.admin_save_source_link, public.admin_archive_source_link,
-- public.report_customer_sources_core, public.admin_customer_sources, core.welcome_rules, public.admin_welcome_rules,
-- public.admin_set_welcome_rules, core.home_door, core.same_home, core.welcome_allowed, core.welcome_home_taken,
-- core.welcome_home_coupon_check (trigger), core.welcome_referral_refused, public.welcome_refusal_note,
-- public.admin_welcome_refusals, public.admin_welcome_allow; triggers customer_source_on_insert and
-- customer_source_on_paid on orders, welcome_home_coupon_check on coupon_redemptions, log_setting_change on
-- welcome_rules.
-- Replaced here (latest definition in brackets): public.reward_referral_on_delivery (0161), with the per-home block;
-- core.setup_switches (0178), with welcome_rules.per_home_on added as a ready feature.
-- As in 0062: nothing here is callable without a login; welcome_refusal_note only by the server (service role).

-- ---------------------------------------------------------------------------------------------
-- 1. Point 151: labelled links and where each customer came from
-- ---------------------------------------------------------------------------------------------
-- An admin's link for one poster, leaflet or message. The label is the link's last part (rationmart.in/from/<label>):
-- small letters, digits and dashes, 2 to 40 characters. Archived links stop being kept from then on; customers
-- already counted under one stay counted.
create table public.source_links (
  label text primary key check (label ~ '^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$'),
  title text not null check (length(trim(title)) between 1 and 120),
  kind text not null default 'poster' check (kind in ('poster', 'leaflet', 'message', 'other')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references public.profiles (id) on delete set null
);
alter table public.source_links enable row level security;  -- read and written through the functions below
revoke all on table public.source_links from public, anon, authenticated, service_role;
comment on table public.source_links is 'Labelled links for posters, leaflets and messages (0190, point 151; Reports > Where customers came from).';

-- One row per customer account: the label a link brought (kept until the first order), the app it first used, the
-- "How did you hear" answer, and, from the first order on, where it came from (saved once).
create table public.customer_sources (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  link_label text,
  link_at timestamptz,
  first_app text check (first_app in ('web', 'play', 'android', 'ios')),
  heard text check (heard in ('friend', 'poster', 'whatsapp', 'google', 'other', 'skipped')),
  heard_at timestamptz,
  source text check (source in ('link', 'friend', 'coupon', 'play_store', 'unknown')),
  -- The link's label (source link) or the coupon's code (source coupon).
  source_detail text,
  first_order_id uuid references public.orders (id) on delete set null,
  first_order_at timestamptz,
  created_at timestamptz not null default now(),
  check ((source is null) = (first_order_at is null))
);
create index customer_sources_first_order_idx on public.customer_sources (first_order_at) where source is not null;
alter table public.customer_sources enable row level security;  -- read and written through the functions below
revoke all on table public.customer_sources from public, anon, authenticated, service_role;
comment on table public.customer_sources is 'Where each customer came from, saved once at the first order (0190, point 151). Only the label: no trackers.';

-- Where an account came from, at its first order: the link's label, a friend's invite, the coupon, the Play Store,
-- or don't know. Once: a saved source never changes.
create or replace function core.customer_source_save(p_user uuid, p_order uuid, p_at timestamptz, p_coupon text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_coupon text := nullif(upper(trim(coalesce(p_coupon, ''))), '');
  v_friend boolean := exists (select 1 from public.profiles where id = p_user and referred_by is not null);
begin
  insert into public.customer_sources (user_id) values (p_user) on conflict (user_id) do nothing;
  update public.customer_sources s
     set source = case when s.link_label is not null then 'link' when v_friend then 'friend' when v_coupon is not null then 'coupon'
                       when s.first_app = 'play' then 'play_store' else 'unknown' end,
         source_detail = case when s.link_label is not null then s.link_label when v_friend then null else v_coupon end,
         first_order_id = p_order, first_order_at = p_at
   where s.user_id = p_user and s.source is null;
end;
$$;

-- A customer's order placed (or paid): their first saves where they came from. B2B orders never count, nor staff.
create or replace function core.customer_source_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.channel = 'b2b' or new.status in ('pending_payment', 'cancelled') then
    return new;
  end if;
  if exists (select 1 from public.customer_sources s where s.user_id = new.user_id and s.source is not null) then
    return new;
  end if;
  if not exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'customer') then
    return new;
  end if;
  perform core.customer_source_save(new.user_id, new.id, new.created_at, new.coupon_code);
  return new;
end;
$$;
create trigger customer_source_on_insert after insert on public.orders
  for each row when (new.channel is distinct from 'b2b' and new.status not in ('pending_payment', 'cancelled'))
  execute function core.customer_source_stamp();
-- An online order counts once paid (it leaves pending_payment for placed).
create trigger customer_source_on_paid after update of status on public.orders
  for each row when (old.status = 'pending_payment' and new.status not in ('pending_payment', 'cancelled') and new.channel is distinct from 'b2b')
  execute function core.customer_source_stamp();

-- Customers who ordered before this build: their first live order, with what is known (a friend's invite or a
-- coupon; no link or app was kept then).
do $$
declare
  r record;
begin
  for r in
    select distinct on (o.user_id) o.user_id, o.id, o.created_at, o.coupon_code
      from public.orders o join public.profiles p on p.id = o.user_id and p.role = 'customer'
     where o.channel is distinct from 'b2b' and o.status not in ('pending_payment', 'cancelled')
     order by o.user_id, o.created_at, o.id
  loop
    perform core.customer_source_save(r.user_id, r.id, r.created_at, r.coupon_code);
  end loop;
end $$;

-- The app or website, once the person is logged in: the label a link brought (a link an admin made and has not
-- archived) and the app in use. Both kept only until the first order, and only the first of each.
-- p_app: web, play (the Play Store build), android (another Android build) or ios.
create or replace function public.note_my_arrival(p_label text default null, p_app text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_label text := lower(trim(coalesce(p_label, '')));
  v_app text := case when p_app in ('web', 'play', 'android', 'ios') then p_app end;
  v_known boolean;
  s public.customer_sources%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  v_known := v_label <> '' and exists (select 1 from public.source_links l where l.label = v_label and l.archived_at is null);
  insert into public.customer_sources (user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.customer_sources
     set link_at = case when link_label is null and v_known then now() else link_at end,
         link_label = case when link_label is null and v_known then v_label else link_label end,
         first_app = coalesce(first_app, v_app)
   where user_id = v_uid and source is null;
  select * into s from public.customer_sources where user_id = v_uid;
  -- known: the label is one of the admins' links; kept: the account holds it now; ordered: the source is saved.
  return jsonb_build_object('known', v_known, 'kept', v_known and s.link_label = v_label, 'ordered', s.source is not null);
end;
$$;

-- Whether the order page asks "How did you hear about us?": after the account's first order, until answered or
-- skipped. p_order_id: the order just placed (an online order still being paid counts too).
create or replace function public.how_heard_ask(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.orders o where o.id = p_order_id and o.user_id = auth.uid() and o.channel is distinct from 'b2b')
     and not exists (select 1 from public.customer_sources s where s.user_id = auth.uid() and s.heard is not null)
     and coalesce((select s.first_order_id = p_order_id or s.source is null from public.customer_sources s where s.user_id = auth.uid()), true)
     and not exists (select 1 from public.orders o where o.user_id = auth.uid() and o.id <> p_order_id and o.channel is distinct from 'b2b'
                                                    and o.status not in ('pending_payment', 'cancelled') and o.created_at < (select created_at from public.orders where id = p_order_id));
$$;

-- The one-tap answer (or skipped), once.
create or replace function public.how_heard_answer(p_answer text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_answer is null or p_answer not in ('friend', 'poster', 'whatsapp', 'google', 'other', 'skipped') then
    raise exception 'BAD_ANSWER' using errcode = 'P0001';
  end if;
  insert into public.customer_sources (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update public.customer_sources set heard = p_answer, heard_at = now() where user_id = auth.uid() and heard is null;
  return found;
end;
$$;

-- The admins' links, with the website they live on (Console > Company's website) and how many accounts each holds:
-- customers counted under it (ordered) and accounts waiting for their first order.
create or replace function public.admin_source_links()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return jsonb_build_object(
    'website', (select nullif(trim(b.website), '') from core.brands b where b.id = public.default_brand_id()),
    'links', coalesce((select jsonb_agg(jsonb_build_object(
        'label', l.label, 'title', l.title, 'kind', l.kind, 'created_at', l.created_at,
        'created_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = l.created_by),
        'archived_at', l.archived_at,
        'customers', (select count(*) from public.customer_sources s where s.source = 'link' and s.source_detail = l.label),
        'waiting', (select count(*) from public.customer_sources s where s.source is null and s.link_label = l.label))
        order by l.archived_at is not null, l.created_at desc, l.label)
      from public.source_links l), '[]'::jsonb));
end;
$$;

-- A new link, or a new title or kind for one (its label never changes: printed QR codes carry it).
create or replace function public.admin_save_source_link(p_label text, p_title text, p_kind text default 'poster')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_label text := lower(trim(coalesce(p_label, '')));
begin
  perform core.require_admin();
  if v_label !~ '^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$' then
    raise exception 'BAD_LABEL' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_title, ''))) not between 1 and 120 or coalesce(p_kind, '') not in ('poster', 'leaflet', 'message', 'other') then
    raise exception 'BAD_LINK' using errcode = 'P0001';
  end if;
  insert into public.source_links (label, title, kind, created_by) values (v_label, trim(p_title), p_kind, auth.uid())
  on conflict (label) do update set title = excluded.title, kind = excluded.kind;
  return public.admin_source_links();
end;
$$;

create or replace function public.admin_archive_source_link(p_label text, p_archived boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.require_admin();
  update public.source_links
     set archived_at = case when p_archived then coalesce(archived_at, now()) end,
         archived_by = case when p_archived then coalesce(archived_by, auth.uid()) end
   where label = lower(trim(coalesce(p_label, '')));
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return public.admin_source_links();
end;
$$;

-- Reports > Where customers came from, for the last p_weeks India weeks (Monday to Sunday, this one included; 1 to
-- 26, 8 when none). A new customer is one whose first live 10-minute, 2-day or morning order (not a B2B one) falls
-- in those weeks; with Console 2's lists, their first order that passes them, and only orders that pass count as
-- coming back. Ordered again: another such order within 30 days of the first ("still inside": first order under
-- 30 days ago, not back yet). Per coupon: its redemptions on such orders in the weeks.
create or replace function public.report_customer_sources_core(p_weeks integer default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_weeks integer := least(greatest(coalesce(p_weeks, 8), 1), 26);
  v_this date := (date_trunc('week', core.ist_today()::timestamp))::date;
  v_first date := v_this - 7 * (least(greatest(coalesce(p_weeks, 8), 1), 26) - 1);
  v_from timestamptz := core.ist_day_start(v_this - 7 * (least(greatest(coalesce(p_weeks, 8), 1), 26) - 1));
begin
  return (
    with lo as (
      select o.id, o.user_id, o.created_at, o.total, o.discount
        from public.orders o join public.profiles p on p.id = o.user_id and p.role = 'customer'
       where o.channel is distinct from 'b2b' and o.status not in ('cancelled', 'pending_payment')
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), f as (
      select distinct on (lo.user_id) lo.user_id, lo.id, lo.created_at, lo.total from lo order by lo.user_id, lo.created_at, lo.id
    ), nf as (
      select f.user_id, f.id, f.created_at, f.total,
             (date_trunc('week', f.created_at at time zone 'Asia/Kolkata'))::date as week,
             coalesce(s.source, 'unknown') as source,
             case when s.source in ('link') then s.source_detail end as detail,
             s.heard,
             exists (select 1 from lo b where b.user_id = f.user_id and b.id <> f.id and b.created_at >= f.created_at
                                          and b.created_at <= f.created_at + interval '30 days') as back,
             f.created_at > now() - interval '30 days' as inside
        from f left join public.customer_sources s on s.user_id = f.user_id
       where f.created_at >= v_from
    ), wk as (
      select (v_first + 7 * g)::date as week from generate_series(0, v_weeks - 1) g
    ), src as (
      select nf.source, nf.detail, count(*) as new_customers, sum(nf.total) as first_total, round(avg(nf.total))::bigint as first_avg,
             count(*) filter (where nf.back) as came_back, count(*) filter (where not nf.back and nf.inside) as still_inside,
             (select jsonb_agg((select count(*) from nf x where x.source = nf.source and x.detail is not distinct from nf.detail and x.week = wk.week) order by wk.week) from wk) as weeks
        from nf group by nf.source, nf.detail
    ), cu as (
      select c.id, c.code, c.title, c.first_order_only, o.id as order_id, o.user_id, o.discount,
             exists (select 1 from f where f.id = o.id) as new_customer,
             exists (select 1 from lo b where b.user_id = o.user_id and b.id <> o.id and b.created_at >= o.created_at
                                          and b.created_at <= o.created_at + interval '30 days') as back
        from public.coupon_redemptions r join public.coupons c on c.id = r.coupon_id join lo o on o.id = r.order_id
       where o.created_at >= v_from
    ), cs as (
      select cu.code, max(cu.title) as title, bool_or(cu.first_order_only) as first_order_only, count(*) as used,
             count(distinct cu.user_id) as customers, count(*) filter (where cu.new_customer) as new_customers,
             coalesce(sum(cu.discount), 0) as discount, count(distinct cu.user_id) filter (where cu.back) as came_back
        from cu group by cu.code
    )
    select jsonb_build_object(
      'weeks', (select jsonb_agg(wk.week order by wk.week) from wk), 'this_week', v_this,
      'lists', p_exclude is not null or p_only is not null,
      'sources', coalesce((select jsonb_agg(jsonb_build_object(
          'source', src.source, 'detail', src.detail,
          'title', case when src.source = 'link' then (select l.title from public.source_links l where l.label = src.detail) end,
          'kind', case when src.source = 'link' then (select l.kind from public.source_links l where l.label = src.detail) end,
          'new_customers', src.new_customers, 'weeks', src.weeks, 'first_order_total', src.first_total, 'first_order_avg', src.first_avg,
          'came_back', src.came_back, 'still_inside', src.still_inside)
          order by array_position(array['link', 'friend', 'coupon', 'play_store', 'unknown'], src.source), src.new_customers desc, src.detail)
        from src), '[]'::jsonb),
      'totals', (select jsonb_build_object('new_customers', count(*), 'first_order_total', coalesce(sum(nf.total), 0),
                                           'first_order_avg', round(avg(nf.total))::bigint, 'came_back', count(*) filter (where nf.back),
                                           'still_inside', count(*) filter (where not nf.back and nf.inside),
                                           'weeks', (select jsonb_agg((select count(*) from nf x where x.week = wk.week) order by wk.week) from wk))
                   from nf),
      'heard', coalesce((select jsonb_agg(jsonb_build_object('answer', h.answer, 'customers', h.n)
                                          order by array_position(array['friend', 'poster', 'whatsapp', 'google', 'other', 'skipped', 'none'], h.answer))
                           from (select coalesce(nf.heard, 'none') as answer, count(*) as n from nf group by 1) h), '[]'::jsonb),
      'coupons', coalesce((select jsonb_agg(to_jsonb(cs) order by cs.used desc, cs.code) from cs), '[]'::jsonb),
      -- Not about orders: accounts holding a link's label that have not ordered yet.
      'waiting', (select count(*) from public.customer_sources s where s.source is null and s.link_label is not null)
    )
  );
end;
$$;

create or replace function public.admin_customer_sources(p_weeks integer default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return public.report_customer_sources_core(p_weeks, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Point 152: one welcome benefit per home (built, kept Off)
-- ---------------------------------------------------------------------------------------------
create table public.welcome_rules (
  id boolean primary key default true check (id),
  -- Off: nothing changes for anyone (the owner, 6 Dec 2026: "build it but keep it off").
  per_home_on boolean not null default false,
  -- The same map spot: two pins this close (metres), with the same house, flat or door.
  home_metres integer not null default 30 check (home_metres between 5 and 200),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.welcome_rules (id) values (true);
alter table public.welcome_rules enable row level security;  -- read through the functions below
revoke all on table public.welcome_rules from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.welcome_rules
  for each row execute function core.log_setting_change('welcome_rules');
comment on table public.welcome_rules is 'One welcome offer per home (0190, point 152): the switch (Off) and how near is the same spot (Console > Settings).';

-- The welcome benefits refused at a shared home (Console > Coupons), and the ones an admin then allowed by hand.
create table public.welcome_refusals (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('coupon', 'referral')),
  coupon_code text,
  -- The friend's delivered order (a referral); none for a coupon (the order was not placed).
  order_id uuid references public.orders (id) on delete set null,
  -- The account that had the home's welcome benefit, or the inviter who shares the home.
  other_user_id uuid references public.profiles (id) on delete set null,
  why text not null check (why in ('home_used', 'inviter_home')),
  -- The house, flat or building line and the area, for the person deciding (no phone number).
  home text,
  refused_at timestamptz not null default now(),
  allowed_by uuid references public.profiles (id) on delete set null,
  allowed_at timestamptz,
  allow_reason text
);
create index welcome_refusals_user_idx on public.welcome_refusals (user_id, refused_at desc);
create index welcome_refusals_refused_idx on public.welcome_refusals (refused_at desc);
alter table public.welcome_refusals enable row level security;  -- read and written through the functions below
revoke all on table public.welcome_refusals from public, anon, authenticated, service_role;

create or replace function core.welcome_rules()
returns public.welcome_rules language sql stable security definer set search_path = public as $$
  select r from public.welcome_rules r where r.id;
$$;

create or replace function public.admin_welcome_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select to_jsonb(r) - 'id' - 'updated_by' || jsonb_build_object('updated_by_name', coalesce(p.full_name, p.phone))
            from public.welcome_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

-- Only the values sent change; a value outside its range is refused (BAD_RULES).
create or replace function public.admin_set_welcome_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.welcome_rules%rowtype := core.welcome_rules();
begin
  perform core.require_admin();
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' or v.id is null then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end if;
  begin
    v.per_home_on := coalesce((p_rules->>'per_home_on')::boolean, v.per_home_on);
    v.home_metres := coalesce((p_rules->>'home_metres')::integer, v.home_metres);
    update public.welcome_rules set per_home_on = v.per_home_on, home_metres = v.home_metres, updated_at = now(), updated_by = auth.uid()
     where id and (per_home_on, home_metres) is distinct from (v.per_home_on, v.home_metres);
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_welcome_rules();
end;
$$;

-- The house, flat or door as compared: the address's first line, small letters and digits only ("Flat 101, Sri
-- Towers" and "flat-101 sri towers" are the same door; flat 101 and flat 102 are not).
create or replace function core.home_door(p_line text)
returns text language sql immutable as $$
  select lower(regexp_replace(coalesce(p_line, ''), '[^A-Za-z0-9]+', '', 'g'));
$$;

-- Two addresses (an order's snapshot or a saved address as jsonb) are one home: the same door and pins this close.
create or replace function core.same_home(p_a jsonb, p_b jsonb, p_metres integer)
returns boolean language sql immutable set search_path = public as $$
  select core.home_door(p_a->>'line1') <> '' and core.home_door(p_a->>'line1') = core.home_door(p_b->>'line1')
     and coalesce(p_a->>'lat', '') ~ '^-?[0-9.]+$' and coalesce(p_a->>'lng', '') ~ '^-?[0-9.]+$'
     and coalesce(p_b->>'lat', '') ~ '^-?[0-9.]+$' and coalesce(p_b->>'lng', '') ~ '^-?[0-9.]+$'
     and extensions.st_dwithin(extensions.st_point((p_a->>'lng')::double precision, (p_a->>'lat')::double precision)::extensions.geography,
                               extensions.st_point((p_b->>'lng')::double precision, (p_b->>'lat')::double precision)::extensions.geography,
                               coalesce(p_metres, 30)::double precision);
$$;

-- An admin allowed this account's welcome benefit by hand.
create or replace function core.welcome_allowed(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.welcome_refusals w where w.user_id = p_user and w.allowed_at is not null);
$$;

-- Another account that already had a welcome benefit at this home: a first-order coupon on a live customer order,
-- or a referral's welcome reward (paid, or kept owed while the wallet is Off). Null when none.
create or replace function core.welcome_home_taken(p_user uuid, p_home jsonb, p_skip_order uuid default null)
returns uuid language sql stable security definer set search_path = public as $$
  with m as (select coalesce((core.welcome_rules()).home_metres, 30) as metres)
  select x.user_id from (
    select o.user_id, o.created_at
      from public.coupon_redemptions r
      join public.coupons c on c.id = r.coupon_id and c.first_order_only
      join public.orders o on o.id = r.order_id
     where r.user_id <> p_user and o.id is distinct from p_skip_order
       and o.status not in ('cancelled', 'pending_payment') and o.channel is distinct from 'b2b'
       and core.same_home(o.address_snapshot, p_home, (select metres from m))
    union all
    select o.user_id, o.created_at
      from public.orders o
     where o.user_id <> p_user and o.id is distinct from p_skip_order
       and (o.id in (select w.order_id from public.wallet_transactions w where w.kind = 'referral' and w.order_id is not null and w.user_id = o.user_id)
            or o.id in (select x.order_id from public.referral_rewards_owed x where x.friend_id = o.user_id))
       and core.same_home(o.address_snapshot, p_home, (select metres from m))
  ) x order by x.created_at limit 1;
$$;

-- place_order writes each redemption (0087's targeting check is the same kind of trigger): while the switch is On, a
-- first-order coupon is refused to a second account at a home that already had a welcome benefit, unless an admin
-- allowed this account. Off: it reads the switch and stops. B2B orders are never checked.
create or replace function core.welcome_home_coupon_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_rules public.welcome_rules%rowtype := core.welcome_rules();
  v_order public.orders%rowtype;
begin
  if v_rules.id is null or not v_rules.per_home_on then
    return new;
  end if;
  -- Console 2 bringing back an order it voided (ration.restoring) is no new welcome offer.
  if coalesce(current_setting('ration.restoring', true), '') = 'on' then
    return new;
  end if;
  if not exists (select 1 from public.coupons c where c.id = new.coupon_id and c.first_order_only) then
    return new;
  end if;
  select * into v_order from public.orders where id = new.order_id;
  if v_order.id is null or v_order.channel = 'b2b' or core.welcome_allowed(new.user_id) then
    return new;
  end if;
  if core.welcome_home_taken(new.user_id, v_order.address_snapshot, v_order.id) is not null then
    raise exception 'WELCOME_USED_AT_HOME' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger welcome_home_coupon_check before insert on public.coupon_redemptions
  for each row execute function core.welcome_home_coupon_check();

-- The home as the person deciding reads it: the house, flat or building line and the area (no phone number).
create or replace function core.welcome_home_text(p_home jsonb)
returns text language sql immutable as $$
  select left(concat_ws(', ', nullif(trim(p_home->>'line1'), ''), nullif(trim(p_home->>'line2'), ''), nullif(trim(p_home->>'pincode'), '')), 200);
$$;

-- The server notes a coupon refused at checkout (the refusal itself rolled the order back): the place-order Edge
-- Function, after WELCOME_USED_AT_HOME. Worked out again here, so only a real refusal is listed; once a day per
-- account at most.
create or replace function public.welcome_refusal_note(p_user_id uuid, p_address_id uuid, p_coupon_code text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_rules public.welcome_rules%rowtype := core.welcome_rules();
  v_home jsonb;
  v_other uuid;
begin
  if v_rules.id is null or not v_rules.per_home_on or core.welcome_allowed(p_user_id) then
    return false;
  end if;
  select to_jsonb(a) - 'location' into v_home from public.addresses a where a.id = p_address_id and a.user_id = p_user_id;
  if v_home is null then
    return false;
  end if;
  v_other := core.welcome_home_taken(p_user_id, v_home, null);
  if v_other is null then
    return false;
  end if;
  if not exists (select 1 from public.welcome_refusals w where w.user_id = p_user_id and w.kind = 'coupon' and w.allowed_at is null
                                                          and w.refused_at > now() - interval '1 day') then
    insert into public.welcome_refusals (user_id, kind, coupon_code, other_user_id, why, home)
    values (p_user_id, 'coupon', nullif(upper(trim(coalesce(p_coupon_code, ''))), ''), v_other, 'home_used', core.welcome_home_text(v_home));
  end if;
  return true;
end;
$$;

-- A friend's first delivered order: while the switch is On, no referral reward when the friend and the inviter share
-- a home (one of the inviter's saved addresses or live orders), or another account at the friend's home already had a
-- welcome benefit. The refusal is listed (once per order); an admin may allow it by hand. True: refused.
create or replace function core.welcome_referral_refused(p_order public.orders, p_referrer uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_rules public.welcome_rules%rowtype := core.welcome_rules();
  v_other uuid;
  v_why text;
begin
  if v_rules.id is null or not v_rules.per_home_on or p_order.channel = 'b2b' or core.welcome_allowed(p_order.user_id) then
    return false;
  end if;
  if exists (select 1 from public.addresses a where a.user_id = p_referrer and core.same_home(to_jsonb(a) - 'location', p_order.address_snapshot, v_rules.home_metres))
     or exists (select 1 from public.orders o where o.user_id = p_referrer and o.status not in ('cancelled', 'pending_payment')
                                                and core.same_home(o.address_snapshot, p_order.address_snapshot, v_rules.home_metres)) then
    v_other := p_referrer;
    v_why := 'inviter_home';
  else
    v_other := core.welcome_home_taken(p_order.user_id, p_order.address_snapshot, p_order.id);
    v_why := 'home_used';
  end if;
  if v_other is null then
    return false;
  end if;
  if not exists (select 1 from public.welcome_refusals w where w.order_id = p_order.id and w.kind = 'referral') then
    insert into public.welcome_refusals (user_id, kind, order_id, other_user_id, why, home)
    values (p_order.user_id, 'referral', p_order.id, v_other, v_why, core.welcome_home_text(p_order.address_snapshot));
  end if;
  return true;
end;
$$;

-- As 0161, with the amount from the setting and the reward kept owed while the wallet is Off; sources build (0190,
-- point 152): one welcome benefit per home, while its switch is On (the block marked below; Off: nothing changes).
create or replace function public.reward_referral_on_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referrer uuid;
  v_reward bigint := coalesce((select referral_reward from public.wallet_settings where id), 5000);
begin
  if new.status <> 'delivered' or old.status = 'delivered' then return new; end if;
  select referred_by into v_referrer from public.profiles where id = new.user_id;
  if v_referrer is null then return new; end if;
  -- only the first delivered order counts
  if exists (select 1 from public.orders where user_id = new.user_id and status = 'delivered' and id <> new.id) then return new; end if;
  if exists (select 1 from public.wallet_transactions where kind = 'referral' and order_id = new.id) then return new; end if;
  if v_reward <= 0 then return new; end if;
  -- sources build (0190, point 152): no reward inside one home while "One welcome offer per home" is On.
  if core.welcome_referral_refused(new, v_referrer) then return new; end if;
  -- The reward is wallet money (0114): while the wallet is Off it is kept owed and paid when it is On (0161).
  if not core.wallet_on() then
    insert into public.referral_rewards_owed (order_id, friend_id, referrer_id, amount)
    values (new.id, new.user_id, v_referrer, v_reward) on conflict (order_id) do nothing;
    return new;
  end if;
  perform core.pay_referral_reward(new.id, new.user_id, v_referrer, v_reward);
  return new;
end;
$$;

-- Console > Coupons: the welcome benefits refused at a shared home, newest first, with who had the home's benefit.
create or replace function public.admin_welcome_refusals(p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return jsonb_build_object(
    'on', coalesce((core.welcome_rules()).per_home_on, false),
    'refusals', coalesce((select jsonb_agg(x order by x.refused_at desc, x.id desc) from (
        select w.id, w.kind, w.coupon_code, w.order_id, (select o.order_number from public.orders o where o.id = w.order_id) as order_number,
               w.why, w.home, w.refused_at, w.user_id,
               (select coalesce(nullif(trim(p.full_name), ''), 'Customer ' || right(p.id::text, 4)) from public.profiles p where p.id = w.user_id) as user_name,
               w.other_user_id,
               (select coalesce(nullif(trim(p.full_name), ''), 'Customer ' || right(p.id::text, 4)) from public.profiles p where p.id = w.other_user_id) as other_name,
               w.allowed_at, w.allow_reason, (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = w.allowed_by) as allowed_by_name
          from public.welcome_refusals w
         order by w.refused_at desc, w.id desc
         limit least(greatest(coalesce(p_limit, 100), 1), 500)) x), '[]'::jsonb));
end;
$$;

-- An admin allows one by hand, with a reason, logged under them: the account's welcome benefit is not checked again.
-- A refused referral reward is paid now (kept owed while the wallet is Off), as the delivery would have done.
create or replace function public.admin_welcome_allow(p_id bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.welcome_refusals%rowtype;
  v_referrer uuid;
  v_reward bigint := coalesce((select referral_reward from public.wallet_settings where id), 5000);
begin
  perform core.require_admin();
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into w from public.welcome_refusals where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if w.allowed_at is not null then
    raise exception 'ALREADY_ALLOWED' using errcode = 'P0001';
  end if;
  update public.welcome_refusals set allowed_by = auth.uid(), allowed_at = now(), allow_reason = left(trim(p_reason), 300) where id = p_id;
  if w.kind = 'referral' and w.order_id is not null and v_reward > 0
     and not exists (select 1 from public.wallet_transactions t where t.kind = 'referral' and t.order_id = w.order_id)
     and not exists (select 1 from public.referral_rewards_owed x where x.order_id = w.order_id) then
    select referred_by into v_referrer from public.profiles where id = w.user_id;
    if v_referrer is not null then
      if core.wallet_on() then
        perform core.pay_referral_reward(w.order_id, w.user_id, v_referrer, v_reward);
      else
        insert into public.referral_rewards_owed (order_id, friend_id, referrer_id, amount)
        values (w.order_id, w.user_id, v_referrer, v_reward) on conflict (order_id) do nothing;
      end if;
    end if;
  end if;
  return public.admin_welcome_refusals(100);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. "Built, waiting for you" (0178): the new switch, a ready feature kept Off
-- ---------------------------------------------------------------------------------------------
-- As 0178, with welcome_rules.per_home_on added (marked).
create or replace function core.setup_switches()
returns table (key text, table_name text, column_name text, feature boolean, label text, does text, href text)
language sql immutable as $$
  select x.table_name || '.' || x.column_name, x.table_name, x.column_name, x.feature, x.label, x.does, x.href
    from (values
      -- Ready features: listed on the card while Off.
      ('b2b_auto_price_settings', 'enabled', true, 'Automatic B2B prices',
       'Sets the wholesale shops'' loose staples and vegetables from the government''s mandi and retail prices every hour; a move over 30 % waits for you.',
       '/settings#b2b-auto-prices'),
      ('busy_rules', 'is_on', true, 'When riders are busy',
       'Stretches the 10-minute promise, or pauses new 10-minute orders, when a store has too many open orders per rider online.',
       '/riders/rules'),
      ('notify_settings', 'is_on', true, 'Reminders to customers',
       'Sends each customer a reminder when an item they buy often is due again (the reminders'' sender).',
       '/notifications'),
      ('reviewer_login_settings', 'is_on', true, 'Reviewer logins and the demo store',
       'Lets the app stores'' reviewers log in with a fixed code and order from the demo store.',
       '/settings#reviewer-logins'),
      ('wallet_settings', 'is_on', true, 'Wallet',
       'Customers see and spend their RATION wallet; refunds can go to it.',
       '/settings#wallet'),
      ('app_download_settings', 'is_on', true, 'Get the app on the website',
       'Shows a "Get the app" button and a weekly popup on the website, with the link to the customer app.',
       '/settings#app-download'),
      ('ordering_settings', 'customer_ordering_open', true, 'Customers can order',
       'Opens ordering to customers in the app and on the website (the owner''s switch).',
       '/settings#owner'),
      ('payment_settings', 'online_on', true, 'Pay online',
       'Customers pay online (UPI, cards, net banking) at checkout.',
       '/settings#payment-options'),
      ('payment_settings', 'cod_on', true, 'Pay on delivery',
       'Customers pay the rider in cash or UPI at the door.',
       '/settings#payment-options'),
      ('standing_settings', 'is_on', true, 'Standing orders made ahead',
       'Makes businesses'' standing orders ahead of their day, so stock and riders are planned.',
       '/settings#standing-orders'),
      ('stock_level_settings', 'alerts_on', true, 'Low-stock alerts',
       'Alerts the store and admins when an item falls to its stock level.',
       '/settings#low-stock-levels'),
      ('delivery_rules', 'group_on', true, 'Grouping orders on one trip',
       'Lets a rider take nearby 10-minute orders together on one trip.',
       '/riders/rules'),
      -- sources build (0190, point 152): built and kept Off; turning it on is the owner's To-do (review, S).
      ('welcome_rules', 'per_home_on', true, 'One welcome offer per home',
       'Refuses the welcome coupon and the referral reward to a second account at the same home (the same map spot and flat), with a list of refusals an admin may allow.',
       '/settings#welcome-per-home'),
      -- Not features: choices within a feature, or a mode that is Off on purpose.
      ('ai_features', 'keep_for_training', false, 'Keep AI requests for training', 'A per-feature privacy choice of the owner (DPDP), not a feature.', null),
      ('combo_names', 'active', false, 'A combo''s name in use', 'One row''s choice on Home rows.', null),
      ('door_rules', 'code_b2b', false, 'Delivery code for B2B orders', 'A rule within At the door.', null),
      ('home_row_settings', 'because_on', false, 'Home row: because you bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'big_packs_on', false, 'Home row: big packs', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'brands_on', false, 'Home row: brands', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'combos_on', false, 'Home row: combos', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'deals_on', false, 'Home row: deals', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'different_on', false, 'Home row: something different', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'fresh_on', false, 'Home row: fresh', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'new_on', false, 'Home row: new', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'recent_on', false, 'Home row: recently bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'regional_on', false, 'Home row: regional', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'top_up_on', false, 'Home row: top up', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'trending_on', false, 'Home row: trending', 'A choice of what the home screen shows.', null),
      ('morning_settings', 'end_message_on', false, 'Morning deliveries: the end message', 'A choice within morning deliveries.', null),
      ('notify_settings', 'group_items', false, 'Reminders: group items', 'A rule within the reminders.', null),
      ('notify_settings', 'no_same_hook', false, 'Reminders: no same hook twice', 'A rule within the reminders.', null),
      ('notify_settings', 'pack_adjust', false, 'Reminders: adjust for pack size', 'A rule within the reminders.', null),
      ('notify_settings', 'skip_offers_off', false, 'Reminders: skip customers with offers off', 'A rule within the reminders.', null),
      ('notify_settings', 'store_hours_only', false, 'Reminders: store hours only', 'A rule within the reminders.', null),
      ('opening_soon_settings', 'is_on', false, 'Opening soon', 'The before-opening mode: Off once the first store opens, on purpose.', null),
      ('payment_settings', 'card_on', false, 'Pay online: cards', 'A method within Pay online.', null),
      ('payment_settings', 'netbanking_on', false, 'Pay online: net banking', 'A method within Pay online.', null),
      ('payment_settings', 'upi_on', false, 'Pay online: UPI', 'A method within Pay online.', null),
      ('pricing_settings', 'staples_never_surged', false, 'Staples never surged', 'A rule within the price guard.', null),
      ('server_settings', 'laptop_ai_rule', false, 'The laptop rule for AI buttons', 'A rule within the cloud server.', null),
      ('support_settings', 'approve_full_order', false, 'Approval for a whole order''s refund', 'A rule within support limits.', null)
    ) as x (table_name, column_name, feature, label, does, href);
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Grants (as in 0062: nothing without a login; the cores only for the database owner, Console 2)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.customer_source_save(uuid, uuid, timestamptz, text), core.customer_source_stamp(),
  core.welcome_rules(), core.home_door(text), core.same_home(jsonb, jsonb, integer), core.welcome_allowed(uuid),
  core.welcome_home_taken(uuid, jsonb, uuid), core.welcome_home_coupon_check(), core.welcome_home_text(jsonb),
  core.welcome_referral_refused(public.orders, uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.report_customer_sources_core(integer, uuid[], uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.welcome_refusal_note(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.welcome_refusal_note(uuid, uuid, text) to service_role;
revoke execute on function public.note_my_arrival(text, text), public.how_heard_ask(uuid), public.how_heard_answer(text),
  public.admin_source_links(), public.admin_save_source_link(text, text, text), public.admin_archive_source_link(text, boolean),
  public.admin_customer_sources(integer), public.admin_welcome_rules(), public.admin_set_welcome_rules(jsonb),
  public.admin_welcome_refusals(integer), public.admin_welcome_allow(bigint, text)
  from public, anon, service_role;
grant execute on function public.note_my_arrival(text, text), public.how_heard_ask(uuid), public.how_heard_answer(text),
  public.admin_source_links(), public.admin_save_source_link(text, text, text), public.admin_archive_source_link(text, boolean),
  public.admin_customer_sources(integer), public.admin_welcome_rules(), public.admin_set_welcome_rules(jsonb),
  public.admin_welcome_refusals(integer), public.admin_welcome_allow(bigint, text)
  to authenticated;
-- reward_referral_on_delivery keeps its grants (replaced in place, a trigger's function).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.report_customer_sources_core(integer, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.welcome_refusal_note(uuid, uuid, text) from ai_service';
  end if;
end $$;
