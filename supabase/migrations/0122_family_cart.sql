-- 0122: The family cart (decided 28 Nov 2026: "Family cart: members add with notes, one person
-- approves and pays, live updates"; mockup screen 8, Cook tonight and family cart).
--
-- 1. A household: one payer (households.payer_id, the person who checks and pays) and the members
--    (household_members, role payer or member). A person is in one household at a time. The payer
--    invites by a link (household_invites): create_household_invite() makes the household on first
--    use and returns a token the app puts in a link shared through WhatsApp or any app (no SMS).
--    Only a hash of the token is kept. Links work until they expire (Settings > Family cart) or the
--    payer stops them; join_household(token) needs a login. Members leave; the payer removes a
--    member or hands the payer role to one; a payer who is alone ends the household by leaving.
-- 2. The shared list (family_cart_items): members add a product size with a quantity and a note
--    ("the green one, not the red"), change or remove their own lines; the payer changes any line.
-- 3. The payer moves the list into their own cart in one tap (family_cart_to_cart). The cart lives
--    on the phone or in the browser (the apps' cart store; public.carts is not used by them), so it
--    returns the lines for the client cart. The lines stay as "<payer> is ordering these" until the
--    payer's order goes through: then members see "Ordered by <payer>" and the lines that were in
--    the order leave the list; any the payer took out of the cart before ordering come back to the
--    list (nothing a member asked for disappears unseen). The payer can also put them all back.
--    Only the payer can move the list. The order is matched when it is really placed (paid, cash on
--    delivery, or waiting for the shop), not while an online payment is still open.
-- 4. Live updates: Supabase realtime, as the order and help screens use it. household_pings (one
--    row per household, in the realtime publication) changes with every change to the household;
--    the apps listen to it and read family_cart() again. The ping row carries no names or items.
-- 5. Privacy: members see each other's first names only (never a phone, address or full name).
--    Nobody outside the household sees anything: the tables have no row rules for customers and are
--    read only through the functions here. Deleting an account removes the person's membership,
--    their lines and their invite links (core.account_erase removes household_members rows, and the
--    trigger here removes the rest); a payer's deletion ends the household. my_family_cart_data()
--    is the family cart part of the customer's data export.
--
-- Settings (Console > Settings > Family cart; fixed settings the team controls, not AI):
-- family_cart_settings (most people in a household, days an invite link works, most lines).
--
-- New tables: family_cart_settings, households, household_members, household_invites,
-- family_cart_handoffs, family_cart_items, household_pings.
-- New functions: family_cart, create_household_invite, stop_household_invites, household_invite_preview,
-- join_household, leave_household, remove_household_member, set_household_payer, family_cart_add,
-- family_cart_update, family_cart_remove, family_cart_to_cart, family_cart_put_back, my_family_cart_data,
-- admin_family_cart_settings, admin_update_family_cart_settings, in_household (the row rule helper);
-- core.first_name, core.family_cart_return_lines, core.household_ping (trigger), core.household_member_gone
-- (trigger), core.family_cart_order_placed (trigger).
-- New trigger on an existing table: family_cart_ordered on public.orders (a deferred constraint
-- trigger, after insert or a status change; it never stops an order: any error is only a warning).
-- Nothing existing is replaced. As in 0062, nothing here runs through PUBLIC or without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create table public.family_cart_settings (
  id boolean primary key default true check (id),
  -- The payer included.
  max_members integer not null default 8 check (max_members between 2 and 20),
  -- How long an invite link works.
  invite_days integer not null default 7 check (invite_days between 1 and 30),
  -- Lines waiting on the list at once.
  max_lines integer not null default 60 check (max_lines between 10 and 200),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.family_cart_settings (id) values (true) on conflict do nothing;
alter table public.family_cart_settings enable row level security;  -- no policies: the functions below
revoke all on table public.family_cart_settings from public, anon, authenticated;
grant select on table public.family_cart_settings to service_role;
create trigger log_setting_change after update on public.family_cart_settings
  for each row execute function core.log_setting_change('family_cart');

-- ---------------------------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------------------------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  -- The one who checks the list and pays (also the payer row in household_members).
  payer_id uuid not null unique references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.household_members (
  -- Shown to the household instead of the person's account id.
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- Named user_id so the account erase (0112) removes it with the person's other rows.
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  role text not null check (role in ('payer', 'member')),
  joined_at timestamptz not null default now(),
  unique (household_id, user_id)
);
create unique index household_members_one_payer on public.household_members (household_id) where role = 'payer';

create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- sha256 (hex) of the token in the link: the link itself is never stored.
  token_hash text not null unique,
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  stopped_at timestamptz,
  uses integer not null default 0
);
create index household_invites_household_idx on public.household_invites (household_id);

-- One tap of "Move to my cart": the lines go to the payer's cart and wait for the order.
create table public.family_cart_handoffs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  payer_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'ordered', 'put_back')),
  moved_at timestamptz not null default now(),
  closed_at timestamptz,
  order_id uuid references public.orders (id) on delete set null,
  lines_ordered integer not null default 0,
  -- Lines the payer took out of the cart before ordering: back on the list.
  lines_returned integer not null default 0
);
create unique index family_cart_handoffs_one_open on public.family_cart_handoffs (household_id) where status = 'open';
create index family_cart_handoffs_payer_open on public.family_cart_handoffs (payer_id) where status = 'open';

create table public.family_cart_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- A product is one size (0072).
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 50),
  note text check (char_length(note) between 1 and 140),
  added_by uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  -- Set while the line is in the payer's cart waiting for the order; null: on the list.
  handoff_id uuid references public.family_cart_handoffs (id) on delete cascade
);
-- Adding the same size again adds to one's own line on the list.
create unique index family_cart_items_one_per_person on public.family_cart_items (household_id, product_id, added_by) where handoff_id is null;
create index family_cart_items_household_idx on public.family_cart_items (household_id);
create index family_cart_items_handoff_idx on public.family_cart_items (handoff_id) where handoff_id is not null;
create index family_cart_items_added_by_idx on public.family_cart_items (added_by);

-- Realtime: one row per household that changes with every change to it (no names, no items).
create table public.household_pings (
  household_id uuid primary key references public.households (id) on delete cascade,
  changed_at timestamptz not null default now()
);

-- Read only through the functions below; nobody outside the household sees anything.
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.family_cart_handoffs enable row level security;
alter table public.family_cart_items enable row level security;
alter table public.household_pings enable row level security;
revoke all on table public.households, public.household_members, public.household_invites, public.family_cart_handoffs,
  public.family_cart_items, public.household_pings from public, anon, authenticated;
grant select on table public.households, public.household_members, public.household_invites, public.family_cart_handoffs,
  public.family_cart_items, public.household_pings to service_role;

-- The row rule helper (the realtime subscription applies it): is the caller in this household?
create or replace function public.in_household(p_household uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.household_members m where m.household_id = p_household and m.user_id = auth.uid());
$$;
revoke execute on function public.in_household(uuid) from public, anon;
grant execute on function public.in_household(uuid) to authenticated, service_role;

create policy "household_pings members read" on public.household_pings for select to authenticated using (public.in_household(household_id));
grant select on table public.household_pings to authenticated;
alter publication supabase_realtime add table public.household_pings;

-- ---------------------------------------------------------------------------------------------
-- 3. Helpers and triggers
-- ---------------------------------------------------------------------------------------------
-- What the household sees of a person: the first word of their name.
create or replace function core.first_name(p_full_name text)
returns text language sql immutable set search_path = public as $$
  select coalesce(nullif(split_part(regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g'), ' ', 1), ''), 'Family member');
$$;
revoke execute on function core.first_name(text) from public, anon, authenticated, service_role;

-- Every change to a household tells its members' apps (once per transaction).
create or replace function core.household_ping()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_household uuid := case when tg_op = 'DELETE' then old.household_id else new.household_id end;
begin
  update public.household_pings set changed_at = now() where household_id = v_household and changed_at is distinct from now();
  if tg_op = 'UPDATE' and old.household_id is distinct from new.household_id then
    update public.household_pings set changed_at = now() where household_id = old.household_id and changed_at is distinct from now();
  end if;
  return null;
end;
$$;
revoke execute on function core.household_ping() from public, anon, authenticated, service_role;
create trigger household_ping after insert or update or delete on public.family_cart_items
  for each row execute function core.household_ping();
create trigger household_ping after insert or update or delete on public.household_members
  for each row execute function core.household_ping();
create trigger household_ping after insert or update or delete on public.family_cart_handoffs
  for each row execute function core.household_ping();

-- A person leaves (left, removed, or their account was deleted): their lines and invite links go
-- with them. The payer leaving ends the household (the functions below let a payer leave only when
-- alone; an account deletion cannot wait, and nobody else is made the payer without being asked).
create or replace function core.household_member_gone()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'payer' then
    delete from public.households where id = old.household_id and payer_id = old.user_id;
  else
    delete from public.family_cart_items where household_id = old.household_id and added_by = old.user_id;
    delete from public.household_invites where household_id = old.household_id and created_by = old.user_id;
    -- Orders they made from the list while they were the payer ("Ordered by <name>").
    delete from public.family_cart_handoffs where household_id = old.household_id and payer_id = old.user_id;
    update public.family_cart_items set updated_by = null where household_id = old.household_id and updated_by = old.user_id;
  end if;
  return null;
end;
$$;
revoke execute on function core.household_member_gone() from public, anon, authenticated, service_role;
create trigger household_member_gone after delete on public.household_members
  for each row execute function core.household_member_gone();

-- Lines of a handoff go back on the list. Where the person added the same size again meanwhile,
-- the two lines become one (quantities added, at most 50; the newer note kept when both have one).
-- Returns how many lines came back.
create or replace function core.family_cart_return_lines(p_handoff uuid, p_except uuid[] default '{}')
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
begin
  for r in select * from public.family_cart_items where handoff_id = p_handoff and not (product_id = any(coalesce(p_except, '{}'))) order by added_at loop
    update public.family_cart_items l
       set quantity = least(l.quantity + r.quantity, 50), note = coalesce(l.note, r.note), updated_at = now()
     where l.household_id = r.household_id and l.product_id = r.product_id and l.added_by = r.added_by and l.handoff_id is null;
    if found then
      delete from public.family_cart_items where id = r.id;
    else
      update public.family_cart_items set handoff_id = null where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function core.family_cart_return_lines(uuid, uuid[]) from public, anon, authenticated, service_role;

-- The payer's order went through: "Ordered by <payer>". Lines whose size is in the order leave the
-- list; the rest come back to it. Matched at commit, once the order's lines are written, and only
-- for an order that is really placed (an online payment still open, or a cancelled order, is not).
-- An order is never stopped by this: any error only leaves a warning.
create or replace function core.family_cart_order_placed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o record;
  h record;
  v_products uuid[];
  v_ordered integer;
  v_returned integer;
begin
  begin
    select id, user_id, status::text as status, created_at into o from public.orders where id = new.id;
    if not found or o.status in ('pending_payment', 'cancelled', 'refunded') then
      return null;
    end if;
    select * into h from public.family_cart_handoffs
     where payer_id = o.user_id and status = 'open' and moved_at <= o.created_at
     for update;
    if not found then
      return null;
    end if;
    select array_agg(distinct product_id) into v_products from public.order_items where order_id = o.id;
    if v_products is null or not exists (select 1 from public.family_cart_items where handoff_id = h.id and product_id = any(v_products)) then
      return null;  -- another order of the payer's, not this list
    end if;
    delete from public.family_cart_items where handoff_id = h.id and product_id = any(v_products);
    get diagnostics v_ordered = row_count;
    v_returned := core.family_cart_return_lines(h.id, v_products);
    update public.family_cart_handoffs
       set status = 'ordered', closed_at = now(), order_id = o.id, lines_ordered = v_ordered, lines_returned = v_returned
     where id = h.id;
  exception when others then
    raise warning 'family cart: order % not matched: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
revoke execute on function core.family_cart_order_placed() from public, anon, authenticated, service_role;
create constraint trigger family_cart_ordered after insert or update of status on public.orders
  deferrable initially deferred
  for each row when (new.status::text not in ('pending_payment', 'cancelled', 'refunded'))
  execute function core.family_cart_order_placed();

-- ---------------------------------------------------------------------------------------------
-- 4. What the household sees
-- ---------------------------------------------------------------------------------------------
-- The caller's family cart: the members (first names), the list, what the payer is ordering, the
-- last order and, for the payer, the invite links. household is null when the caller is in none.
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
        select jsonb_agg(jsonb_build_object('member_id', x.id, 'first_name', core.first_name(p.full_name), 'role', x.role,
                                            'joined_at', x.joined_at, 'me', x.user_id = v_uid)
                         order by (x.role = 'payer') desc, x.joined_at, x.id)
          from public.household_members x join public.profiles p on p.id = x.user_id
         where x.household_id = m.household_id), '[]'::jsonb),
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', l.id, 'product_id', l.product_id, 'slug', pr.slug, 'name', pr.name, 'unit_label', pr.unit_label,
                 'image', pr.images[1], 'price', pr.price, 'mrp', pr.mrp, 'quantity', l.quantity, 'note', l.note,
                 'added_by', core.first_name(p.full_name), 'mine', l.added_by = v_uid, 'added_at', l.added_at,
                 'can_change', l.added_by = v_uid or v_payer)
               order by l.added_at, l.id)
          from public.family_cart_items l
          join public.products pr on pr.id = l.product_id
          join public.profiles p on p.id = l.added_by
         where l.household_id = m.household_id and l.handoff_id is null), '[]'::jsonb),
      -- "<payer> is ordering these": in the payer's cart, waiting for the order.
      'ordering', case when v_open.id is not null then jsonb_build_object(
        'by', (select core.first_name(full_name) from public.profiles where id = v_open.payer_id),
        'since', v_open.moved_at,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', l.id, 'product_id', l.product_id, 'slug', pr.slug, 'name', pr.name, 'unit_label', pr.unit_label,
                   'image', pr.images[1], 'price', pr.price, 'mrp', pr.mrp, 'quantity', l.quantity, 'note', l.note,
                   'added_by', core.first_name(p.full_name), 'mine', l.added_by = v_uid, 'added_at', l.added_at, 'can_change', false)
                 order by l.added_at, l.id)
            from public.family_cart_items l
            join public.products pr on pr.id = l.product_id
            join public.profiles p on p.id = l.added_by
           where l.handoff_id = v_open.id), '[]'::jsonb)) end,
      -- "Ordered by <payer>".
      'last_order', case when v_last.id is not null then jsonb_build_object(
        'by', (select core.first_name(full_name) from public.profiles where id = v_last.payer_id),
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

-- ---------------------------------------------------------------------------------------------
-- 5. Invites, joining and leaving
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

-- The payer stops every invite link (people already in stay).
create or replace function public.stop_household_invites()
returns integer language plpgsql security definer set search_path = public as $$
declare
  m public.household_members%rowtype;
  n integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = auth.uid();
  if m.id is null or m.role <> 'payer' then
    raise exception 'PAYER_ONLY' using errcode = 'P0001';
  end if;
  update public.household_invites set stopped_at = now() where household_id = m.household_id and stopped_at is null and expires_at > now();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The invite (before joining): who asked and whether it still works. Nothing about the household
-- when the link does not work.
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
    'payer', (select core.first_name(p.full_name) from public.households h join public.profiles p on p.id = h.payer_id where h.id = i.household_id),
    'members', (select count(*) from public.household_members where household_id = i.household_id),
    'expires_at', i.expires_at);
end;
$$;

-- Join by the link. A person alone in a household of their own with nothing on its list (they made
-- a link nobody used yet) moves over; anyone else leaves their household first.
create or replace function public.join_household(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  i public.household_invites%rowtype;
  m public.household_members%rowtype;
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into i from public.household_invites where token_hash = encode(sha256(convert_to(coalesce(btrim(p_token), ''), 'UTF8')), 'hex');
  if i.id is null then
    raise exception 'INVITE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if i.stopped_at is not null or i.expires_at <= now() then
    raise exception 'INVITE_EXPIRED' using errcode = 'P0001';
  end if;
  perform 1 from public.households where id = i.household_id for update;
  select * into m from public.household_members where user_id = v_uid;
  if m.household_id = i.household_id then
    return public.family_cart();
  end if;
  if m.id is not null then
    if m.role = 'payer'
       and not exists (select 1 from public.household_members where household_id = m.household_id and user_id <> v_uid)
       and not exists (select 1 from public.family_cart_items where household_id = m.household_id) then
      delete from public.household_members where id = m.id;  -- ends the empty household (trigger)
    else
      raise exception 'ALREADY_IN_HOUSEHOLD' using errcode = 'P0001';
    end if;
  end if;
  if (select count(*) from public.household_members where household_id = i.household_id) >= (select max_members from public.family_cart_settings where id) then
    raise exception 'HOUSEHOLD_FULL' using errcode = 'P0001';
  end if;
  insert into public.household_members (household_id, user_id, role) values (i.household_id, v_uid, 'member');
  update public.household_invites set uses = uses + 1 where id = i.id;
  return public.family_cart();
end;
$$;

-- Leave the household: a member's lines go with them. The payer hands the payer role to someone
-- first, unless they are alone (then the household ends).
create or replace function public.leave_household()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  m public.household_members%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = auth.uid();
  if m.id is null then
    raise exception 'NOT_IN_HOUSEHOLD' using errcode = 'P0001';
  end if;
  if m.role = 'payer' and exists (select 1 from public.household_members where household_id = m.household_id and user_id <> m.user_id) then
    raise exception 'PAYER_HAND_OVER' using errcode = 'P0001';
  end if;
  delete from public.household_members where id = m.id;
  return public.family_cart();
end;
$$;

-- The payer removes a member (their lines go with them).
create or replace function public.remove_household_member(p_member_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.household_members%rowtype;
  x public.household_members%rowtype;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into me from public.household_members where user_id = auth.uid();
  if me.id is null or me.role <> 'payer' then
    raise exception 'PAYER_ONLY' using errcode = 'P0001';
  end if;
  select * into x from public.household_members where id = p_member_id and household_id = me.household_id;
  if x.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if x.id = me.id then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';  -- the payer leaves instead
  end if;
  delete from public.household_members where id = x.id;
  return public.family_cart();
end;
$$;

-- The payer hands the payer role to a member (who then checks and pays). Lines waiting in the old
-- payer's cart come back to the list first, so the new payer can move them.
create or replace function public.set_household_payer(p_member_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.household_members%rowtype;
  x public.household_members%rowtype;
  v_open uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into me from public.household_members where user_id = auth.uid();
  if me.id is null or me.role <> 'payer' then
    raise exception 'PAYER_ONLY' using errcode = 'P0001';
  end if;
  select * into x from public.household_members where id = p_member_id and household_id = me.household_id;
  if x.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if x.id = me.id then
    return public.family_cart();
  end if;
  select id into v_open from public.family_cart_handoffs where household_id = me.household_id and status = 'open' for update;
  if v_open is not null then
    perform core.family_cart_return_lines(v_open);
    update public.family_cart_handoffs set status = 'put_back', closed_at = now() where id = v_open;
  end if;
  update public.household_members set role = 'member' where id = me.id;
  update public.household_members set role = 'payer' where id = x.id;
  update public.households set payer_id = x.user_id where id = me.household_id;
  return public.family_cart();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The list
-- ---------------------------------------------------------------------------------------------
-- Add a size (again: added to one's own line). The note, when given, replaces the line's note.
create or replace function public.family_cart_add(p_product_id uuid, p_quantity integer default 1, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  m public.household_members%rowtype;
  v_note text := nullif(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = v_uid;
  if m.id is null then
    raise exception 'NOT_IN_HOUSEHOLD' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity not between 1 and 50 or char_length(v_note) > 140 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.products where id = p_product_id and is_active and not is_basin) then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0001';
  end if;
  perform 1 from public.households where id = m.household_id for update;
  update public.family_cart_items
     set quantity = least(quantity + p_quantity, 50), note = coalesce(v_note, note), updated_by = v_uid, updated_at = now()
   where household_id = m.household_id and product_id = p_product_id and added_by = v_uid and handoff_id is null
  returning id into v_id;
  if v_id is null then
    if (select count(*) from public.family_cart_items where household_id = m.household_id and handoff_id is null) >= (select max_lines from public.family_cart_settings where id) then
      raise exception 'LIST_FULL' using errcode = 'P0001';
    end if;
    insert into public.family_cart_items (household_id, product_id, quantity, note, added_by, updated_by)
    values (m.household_id, p_product_id, p_quantity, v_note, v_uid, v_uid);
  end if;
  return public.family_cart();
end;
$$;

-- Change a line on the list: one's own, or any line for the payer. p_note null or blank: no note.
create or replace function public.family_cart_update(p_line_id uuid, p_quantity integer, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  m public.household_members%rowtype;
  l public.family_cart_items%rowtype;
  v_note text := nullif(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = v_uid;
  if m.id is null then
    raise exception 'NOT_IN_HOUSEHOLD' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity not between 1 and 50 or char_length(v_note) > 140 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into l from public.family_cart_items where id = p_line_id and household_id = m.household_id for update;
  if l.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if l.handoff_id is not null then
    raise exception 'BEING_ORDERED' using errcode = 'P0001';
  end if;
  if l.added_by <> v_uid and m.role <> 'payer' then
    raise exception 'NOT_YOURS' using errcode = 'P0001';
  end if;
  update public.family_cart_items set quantity = p_quantity, note = v_note, updated_by = v_uid, updated_at = now()
   where id = l.id and (quantity, note) is distinct from (p_quantity, v_note);
  return public.family_cart();
end;
$$;

-- Take a line off the list: one's own, or any line for the payer.
create or replace function public.family_cart_remove(p_line_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  m public.household_members%rowtype;
  l public.family_cart_items%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = v_uid;
  if m.id is null then
    raise exception 'NOT_IN_HOUSEHOLD' using errcode = 'P0001';
  end if;
  select * into l from public.family_cart_items where id = p_line_id and household_id = m.household_id for update;
  if l.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if l.handoff_id is not null then
    raise exception 'BEING_ORDERED' using errcode = 'P0001';
  end if;
  if l.added_by <> v_uid and m.role <> 'payer' then
    raise exception 'NOT_YOURS' using errcode = 'P0001';
  end if;
  delete from public.family_cart_items where id = l.id;
  return public.family_cart();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. The payer orders
-- ---------------------------------------------------------------------------------------------
-- "Move to my cart": the payer only. The lines on the list go to the payer's cart and wait for the
-- order; returns them by size (quantities added up, at most 50) for the app's or website's cart,
-- with who asked and their notes. Moving again while an order waits adds the new lines to it.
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
                       'added_by', jsonb_agg(distinct core.first_name(p.full_name)),
                       'notes', coalesce(jsonb_agg(jsonb_build_object('by', core.first_name(p.full_name), 'note', l.note) order by l.added_at)
                                           filter (where l.note is not null), '[]'::jsonb)) as x
                from public.family_cart_items l
                join public.products pr on pr.id = l.product_id
                join public.profiles p on p.id = l.added_by
               where l.id = any(v_moved)
               group by l.product_id, pr.slug, pr.name, pr.unit_label) g));
end;
$$;

-- The payer puts the waiting lines back on the list (not ordering them after all).
create or replace function public.family_cart_put_back()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  m public.household_members%rowtype;
  v_open uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = auth.uid();
  if m.id is null or m.role <> 'payer' then
    raise exception 'PAYER_ONLY' using errcode = 'P0001';
  end if;
  select id into v_open from public.family_cart_handoffs where household_id = m.household_id and status = 'open' for update;
  if v_open is not null then
    perform core.family_cart_return_lines(v_open);
    update public.family_cart_handoffs set status = 'put_back', closed_at = now() where id = v_open;
  end if;
  return public.family_cart();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. The customer's own data (the family cart part of their data export)
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_family_cart_data()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  m public.household_members%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into m from public.household_members where user_id = v_uid;
  return jsonb_build_object(
    'household', case when m.id is not null then jsonb_build_object(
      'role', m.role, 'joined_at', m.joined_at,
      'members', (select count(*) from public.household_members where household_id = m.household_id)) end,
    'lines_added', coalesce((
      select jsonb_agg(jsonb_build_object('product', pr.name, 'unit_label', pr.unit_label, 'quantity', l.quantity, 'note', l.note,
                                          'added_at', l.added_at, 'waiting_for_order', l.handoff_id is not null) order by l.added_at)
        from public.family_cart_items l join public.products pr on pr.id = l.product_id
       where l.added_by = v_uid), '[]'::jsonb),
    'invite_links', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', i.created_at, 'expires_at', i.expires_at, 'stopped_at', i.stopped_at, 'uses', i.uses) order by i.created_at)
        from public.household_invites i where i.created_by = v_uid), '[]'::jsonb),
    'orders_from_the_list', coalesce((
      select jsonb_agg(jsonb_build_object('moved_at', h.moved_at, 'status', h.status, 'closed_at', h.closed_at,
                                          'order_number', (select o.order_number from public.orders o where o.id = h.order_id),
                                          'lines_ordered', h.lines_ordered, 'lines_returned', h.lines_returned) order by h.moved_at)
        from public.family_cart_handoffs h where h.payer_id = v_uid), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Settings (admins)
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_family_cart_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('max_members', s.max_members, 'invite_days', s.invite_days, 'max_lines', s.max_lines,
                                    'updated_at', s.updated_at, 'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    -- Counts only: who is in which household is the family's own.
                                    'households', (select count(*) from public.households),
                                    'members', (select count(*) from public.household_members))
            from public.family_cart_settings s where s.id);
end;
$$;

create or replace function public.admin_update_family_cart_settings(p_max_members integer, p_invite_days integer, p_max_lines integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_max_members is null or p_max_members not between 2 and 20 or p_invite_days is null or p_invite_days not between 1 and 30
     or p_max_lines is null or p_max_lines not between 10 and 200 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.family_cart_settings
     set max_members = p_max_members, invite_days = p_invite_days, max_lines = p_max_lines, updated_by = auth.uid(), updated_at = now()
   where id and (max_members, invite_days, max_lines) is distinct from (p_max_members, p_invite_days, p_max_lines);
  return public.admin_family_cart_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Grants (as in 0062: nothing without a login)
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.family_cart(), public.create_household_invite(), public.stop_household_invites(),
  public.household_invite_preview(text), public.join_household(text), public.leave_household(), public.remove_household_member(uuid),
  public.set_household_payer(uuid), public.family_cart_add(uuid, integer, text), public.family_cart_update(uuid, integer, text),
  public.family_cart_remove(uuid), public.family_cart_to_cart(), public.family_cart_put_back(), public.my_family_cart_data(),
  public.admin_family_cart_settings(), public.admin_update_family_cart_settings(integer, integer, integer) from public, anon;
grant execute on function public.family_cart(), public.create_household_invite(), public.stop_household_invites(),
  public.household_invite_preview(text), public.join_household(text), public.leave_household(), public.remove_household_member(uuid),
  public.set_household_payer(uuid), public.family_cart_add(uuid, integer, text), public.family_cart_update(uuid, integer, text),
  public.family_cart_remove(uuid), public.family_cart_to_cart(), public.family_cart_put_back(), public.my_family_cart_data(),
  public.admin_family_cart_settings(), public.admin_update_family_cart_settings(integer, integer, integer) to authenticated, service_role;
