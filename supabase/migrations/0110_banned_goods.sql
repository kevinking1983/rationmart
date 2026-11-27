-- 0110: Banned goods can never be listed (decided 26 Nov 2026, the "banned" pause build).
--
-- Cashfree refuses merchants selling alcohol, cigarettes and tobacco "and related products", and
-- prescription medicines. A fixed rule the team controls in Console > Settings (not AI):
--
-- 1. Three word lists, owner-editable (Settings > Banned goods), in banned_goods_words:
--    * banned words: a product whose name has one can never be added, renamed to it or put on sale
--      (starting with cigarette, cigar, beedi, gutka, khaini, zarda, pan masala, tobacco, hookah, vape,
--      e-cigarette, beer, wine, whisky, vodka, rum, gin, brandy, liquor, alcohol; plus the spellings
--      bidi, gutkha and whiskey of the same goods);
--    * medicine words: a product whose name has one is a medicine, on sale only once an admin marks it
--      "sold without prescription (OTC)" (starting with medicine, medicated, ors, nicotine,
--      paracetamol, antibiotic, ointment, suspension);
--    * allowed names: a banned or medicine word inside one of these does not count (starting with
--      ginger beer, rum & raisin, rum and raisin, wine vinegar, the owner's "start as allowed").
--    Matching is by whole words (and their plural with -s or -es), ignoring case and punctuation:
--    "rum" never matches "Rumali Roti", "gin" never "Ginger", but "Ginger Beer" needs its allowed
--    name. Only product names are read (not tags, descriptions or categories: "Non-Tobacco Blends"
--    is a shelf, not a product).
-- 2. Enforced on public.products by two triggers, so every way a product is added or renamed is
--    covered without changing each function: the images-v1 import and the CSV import
--    (staff_import_products), the Console's product form (a direct write), a B2B shop's own items
--    (partner_add_item, partner_update_item) and the store's own new product (admin_add_product,
--    0103; NOT replaced here: its insert runs the same check, core.banned_goods_hit, through the
--    trigger). A banned word: BANNED_GOODS:<word>. A medicine without the OTC mark cannot be on sale:
--    MEDICINE_NEEDS_OTC:<word> (saving it hidden, not on sale, is fine, and lists it for an admin to
--    mark). A load without a login (the seed, a migration) adds a medicine hidden instead of failing.
-- 3. Marks, per product, by an admin with a reason, logged (banned_goods_marks, banned_goods_log):
--    "allowed" (the banned words its name has now are fine for it; a rename to another banned word is
--    refused again) and "OTC" (sold without prescription). A mark puts a product the rule hid back
--    on sale and back on the active default lists it left.
-- 4. The check of every product: products that match (and have no mark) are hidden (not active) and
--    taken off the active default lists into "Batch N · banned goods · <date>" on the backup lists,
--    and listed for the owner (banned_goods_hidden; Settings > Banned goods). It runs once here (the
--    one-time check), and again whenever an admin changes a word list, so a new word hides what it
--    matches at once and a word taken off brings back what only it had hidden.
-- No extra bans for now: energy drinks, lighters and paan items stay allowed (looked at again in
-- the review of the list before launch).
--
-- Replaced or altered here: nothing existing is replaced. New triggers on public.products
-- (products_banned_goods before insert or update of name, is_active; products_banned_goods_after
-- after insert or update of name, is_active). New: banned_goods_words (with the settings-log trigger
-- of 0101, setting "banned_goods"), banned_goods_marks, banned_goods_hidden, banned_goods_log,
-- core.banned_goods_norm, core.banned_goods_matches, core.banned_goods_hit, core.banned_goods_batch,
-- core.banned_goods_check_one, public.banned_goods_check_all, public.banned_goods_check_names,
-- public.admin_banned_goods, public.admin_set_banned_words, public.admin_banned_goods_mark,
-- public.admin_banned_goods_unmark.
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- 1. Tables ---------------------------------------------------------------------------------------

create table public.banned_goods_words (
  word text primary key check (char_length(word) between 2 and 60 and word = lower(word)),
  kind text not null check (kind in ('banned', 'medicine', 'allowed')),
  added_at timestamptz not null default now(),
  added_by uuid references public.profiles (id) on delete set null
);
alter table public.banned_goods_words enable row level security;
create policy "banned_goods_words admin read" on public.banned_goods_words for select using (public.is_admin());
revoke all on table public.banned_goods_words from public, anon, authenticated;
grant select on table public.banned_goods_words to service_role;

insert into public.banned_goods_words (word, kind)
select w, 'banned' from unnest(array['cigarette', 'cigar', 'beedi', 'bidi', 'gutka', 'gutkha', 'khaini', 'zarda', 'pan masala', 'tobacco',
                                     'hookah', 'vape', 'e-cigarette', 'beer', 'wine', 'whisky', 'whiskey', 'vodka', 'rum', 'gin', 'brandy',
                                     'liquor', 'alcohol']) w
union all
select w, 'medicine' from unnest(array['medicine', 'medicated', 'ors', 'nicotine', 'paracetamol', 'antibiotic', 'ointment', 'suspension']) w
union all
select w, 'allowed' from unnest(array['ginger beer', 'rum & raisin', 'rum and raisin', 'wine vinegar']) w;

-- Every change to the lists is a settings change, logged under the admin (0101's log, "banned_goods").
create trigger log_setting_change after insert or update or delete on public.banned_goods_words
  for each row execute function core.log_setting_change('banned_goods', 'word');

-- An admin's mark on one product: "allowed" (the banned words in its name when marked) or "otc".
create table public.banned_goods_marks (
  product_id uuid not null references public.products (id) on delete cascade,
  kind text not null check (kind in ('allowed', 'otc')),
  words text[] not null default '{}',
  reason text not null check (char_length(reason) between 1 and 300),
  marked_by uuid references public.profiles (id) on delete set null,
  marked_at timestamptz not null default now(),
  primary key (product_id, kind)
);
alter table public.banned_goods_marks enable row level security;
create policy "banned_goods_marks admin read" on public.banned_goods_marks for select using (public.is_admin());
revoke all on table public.banned_goods_marks from public, anon, authenticated;
grant select on table public.banned_goods_marks to service_role;

-- Products the rule keeps hidden, waiting for an admin: why, and whether each was on sale before.
create table public.banned_goods_hidden (
  product_id uuid primary key references public.products (id) on delete cascade,
  kind text not null check (kind in ('banned', 'medicine')),
  word text not null,
  was_active boolean not null default true,
  hidden_at timestamptz not null default now()
);
alter table public.banned_goods_hidden enable row level security;
create policy "banned_goods_hidden admin read" on public.banned_goods_hidden for select using (public.is_admin());
revoke all on table public.banned_goods_hidden from public, anon, authenticated;
grant select on table public.banned_goods_hidden to service_role;

-- What happened to which product, under whom (no login: the system).
create table public.banned_goods_log (
  id bigint generated always as identity primary key,
  product_id uuid references public.products (id) on delete set null,
  product_name text not null,
  action text not null check (action in ('hidden', 'back_on_sale', 'allowed', 'otc', 'unmarked_allowed', 'unmarked_otc')),
  kind text check (kind in ('banned', 'medicine')),
  word text,
  reason text,
  admin_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now()
);
create index banned_goods_log_at on public.banned_goods_log (at desc, id desc);
create index banned_goods_log_product on public.banned_goods_log (product_id, at desc);
alter table public.banned_goods_log enable row level security;
create policy "banned_goods_log admin read" on public.banned_goods_log for select using (public.is_admin());
revoke all on table public.banned_goods_log from public, anon, authenticated;
grant select on table public.banned_goods_log to service_role;

-- 2. Matching ------------------------------------------------------------------------------------

-- Lower case, every run of other characters one space, a space at each end: whole words are then
-- found with strpos(' word '). "Rum & Raisin" and "rum & raisin" both read " rum raisin ".
create or replace function core.banned_goods_norm(p text)
returns text language sql immutable as $$
  select ' ' || trim(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', ' ', 'g')) || ' ';
$$;

-- Every banned and medicine word the name has (as a whole word, or its plural with -s or -es), once
-- the allowed names in it are taken out. Banned words first. Marks are not read here.
create or replace function core.banned_goods_matches(p_name text)
returns table (kind text, word text) language plpgsql stable security definer set search_path = public as $$
declare
  v text := core.banned_goods_norm(p_name);
  a text;
begin
  for a in select core.banned_goods_norm(w.word) from public.banned_goods_words w where w.kind = 'allowed'
            order by char_length(w.word) desc, w.word loop
    continue when a = '  ';
    while strpos(v, a) > 0 loop
      v := replace(v, a, ' ');
    end loop;
  end loop;
  return query
    select w.kind, w.word
      from public.banned_goods_words w
      cross join lateral (select rtrim(core.banned_goods_norm(w.word)) as n) x
     where w.kind in ('banned', 'medicine') and x.n <> ''
       and (strpos(v, x.n || ' ') > 0 or strpos(v, x.n || 's ') > 0 or strpos(v, x.n || 'es ') > 0)
     order by w.kind, w.word;
end;
$$;

-- The first word that keeps this name off sale, as {kind, word}, or null. The product's marks (by
-- id, or by slug for an import's row that turns out to be an existing product) cover it: "allowed"
-- the banned words it was marked for, "otc" every medicine word.
create or replace function core.banned_goods_hit(p_name text, p_product_id uuid default null, p_slug text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[];
  m record;
begin
  for m in select * from core.banned_goods_matches(p_name) loop
    if v_ids is null then
      v_ids := array(select p.id from public.products p where p.id = p_product_id or (p_slug is not null and p.slug = p_slug));
    end if;
    if m.kind = 'banned' and exists (select 1 from public.banned_goods_marks k where k.product_id = any (v_ids) and k.kind = 'allowed' and m.word = any (k.words)) then
      continue;
    end if;
    if m.kind = 'medicine' and exists (select 1 from public.banned_goods_marks k where k.product_id = any (v_ids) and k.kind = 'otc') then
      continue;
    end if;
    return jsonb_build_object('kind', m.kind, 'word', m.word);
  end loop;
  return null;
end;
$$;

-- 3. The triggers on products ---------------------------------------------------------------------

-- Before a product is added, renamed or put on sale: a banned word is refused; a medicine without
-- the OTC mark cannot be on sale (hidden is fine). Taking a product off sale is never refused.
create or replace function public.products_banned_goods()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name and (new.is_active is not distinct from old.is_active or not new.is_active) then
    return new;
  end if;
  v := core.banned_goods_hit(new.name, new.id, new.slug);
  if v is null then
    return new;
  end if;
  if v->>'kind' = 'banned' then
    raise exception 'BANNED_GOODS:%', v->>'word' using errcode = 'P0001';
  end if;
  if new.is_active then
    -- A load without a login (the seed, a migration): added hidden, listed for an admin to mark.
    if tg_op = 'INSERT' and core.default_list_actor() is null then
      new.is_active := false;
      return new;
    end if;
    raise exception 'MEDICINE_NEEDS_OTC:%', v->>'word' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger products_banned_goods before insert or update of name, is_active on public.products
  for each row execute function public.products_banned_goods();

-- After: a product hidden by the rule is listed for an admin; one renamed out of it leaves the list
-- (it stays off sale until someone puts it on sale: nothing goes on sale behind a person's back).
create or replace function public.products_banned_goods_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name and new.is_active is not distinct from old.is_active then
    return null;
  end if;
  v := core.banned_goods_hit(new.name, new.id, null);
  if v is null then
    delete from public.banned_goods_hidden where product_id = new.id;
  elsif not new.is_active then
    insert into public.banned_goods_hidden (product_id, kind, word, was_active)
    values (new.id, v->>'kind', v->>'word', true)
    on conflict (product_id) do nothing;
    if found then
      insert into public.banned_goods_log (product_id, product_name, action, kind, word, admin_id)
      values (new.id, new.name, 'hidden', v->>'kind', v->>'word', core.default_list_actor());
    else
      update public.banned_goods_hidden set kind = v->>'kind', word = v->>'word'
       where product_id = new.id and (kind, word) is distinct from (v->>'kind', v->>'word');
    end if;
  end if;
  return null;
end;
$$;
create trigger products_banned_goods_after after insert or update of name, is_active on public.products
  for each row execute function public.products_banned_goods_after();

-- 4. Hiding and bringing back ---------------------------------------------------------------------

-- The section's "banned goods" batch of the day (India time), made when there is none yet.
create or replace function core.banned_goods_batch(p_section text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  perform 1 from public.default_lists where section = p_section and slot = 'backup' for update;
  select number into v_n from public.default_list_batches
   where section = p_section and label = 'Batch ' || number || ' · banned goods · ' || core.default_list_today()
   order by number desc limit 1;
  return coalesce(v_n, core.default_list_new_batch(p_section, 'banned goods · ' || core.default_list_today()));
end;
$$;

-- One product against the rule now. It matches (no mark covers it): hidden (off sale), off every
-- active default list into the section's "banned goods" batch, listed. It no longer matches but the
-- rule had hidden it (a mark, or a word taken off a list): back on sale as it was, and back on the
-- active lists from the "banned goods" batches (a product without a photo stays there, 0103).
-- Returns 'hidden', 'back' or null (nothing changed).
create or replace function core.banned_goods_check_one(p_product_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  p public.products%rowtype;
  h public.banned_goods_hidden%rowtype;
  v jsonb;
  v_section text;
  v_changed boolean := false;
begin
  select * into p from public.products where id = p_product_id for update;
  if not found then
    return null;
  end if;
  v := core.banned_goods_hit(p.name, p.id, null);
  select * into h from public.banned_goods_hidden where product_id = p.id;
  if v is not null then
    if h.product_id is null then
      insert into public.banned_goods_hidden (product_id, kind, word, was_active) values (p.id, v->>'kind', v->>'word', p.is_active);
      v_changed := true;
    elsif (h.kind, h.word) is distinct from (v->>'kind', v->>'word') then
      update public.banned_goods_hidden set kind = v->>'kind', word = v->>'word' where product_id = p.id;
    end if;
    if p.is_active then
      update public.products set is_active = false, updated_at = now() where id = p.id;
      v_changed := true;
    end if;
    if p.owner_store_id is null then
      foreach v_section in array array(select d.section from public.default_list_items d where d.product_id = p.id and d.slot = 'active') loop
        perform core.default_list_to_backup(v_section, array[p.id], core.banned_goods_batch(v_section));
        perform core.default_list_noted(v_section, 'active', p.name || ' moved to the backup list: banned goods ("' || (v->>'word') || '")');
        v_changed := true;
      end loop;
    end if;
    if v_changed then
      insert into public.banned_goods_log (product_id, product_name, action, kind, word, admin_id)
      values (p.id, p.name, 'hidden', v->>'kind', v->>'word', core.default_list_actor());
      return 'hidden';
    end if;
    return null;
  end if;
  if h.product_id is null then
    return null;
  end if;
  delete from public.banned_goods_hidden where product_id = p.id;
  if h.was_active and not p.is_active and not p.is_basin then
    update public.products set is_active = true, updated_at = now() where id = p.id;
  end if;
  -- Back on the active lists it was parked from (only from the "banned goods" batches).
  for v_section in
    select distinct d.section from public.default_list_items d
      join public.default_list_batches b on b.section = d.section and b.number = d.batch
     where d.product_id = p.id and d.slot = 'backup' and b.label like 'Batch % · banned goods · %' and core.has_photo(p.images)
  loop
    insert into public.default_list_items (section, slot, product_id, price_override, listed)
    select d.section, 'active', d.product_id, d.price_override, d.listed from public.default_list_items d
     where d.section = v_section and d.slot = 'backup' and d.product_id = p.id
    on conflict (section, slot, product_id) do nothing;
    delete from public.default_list_items where section = v_section and slot = 'backup' and product_id = p.id;
    perform core.default_list_noted(v_section, 'active', p.name || ' moved back from the banned goods batch');
  end loop;
  insert into public.banned_goods_log (product_id, product_name, action, kind, word, admin_id)
  values (p.id, p.name, 'back_on_sale', h.kind, h.word, core.default_list_actor());
  return 'back';
end;
$$;

-- Every product against the rule now (the one-time check, and after every change to the lists).
-- Admins, the service key and the database itself. Returns {hidden, back}.
create or replace function public.banned_goods_check_all()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v text;
  v_hidden integer := 0;
  v_back integer := 0;
begin
  perform core.default_list_admin_or_service();
  for r in
    select p.id from public.products p
     where exists (select 1 from core.banned_goods_matches(p.name))
        or exists (select 1 from public.banned_goods_hidden h where h.product_id = p.id)
     order by p.name, p.id
  loop
    v := core.banned_goods_check_one(r.id);
    if v = 'hidden' then v_hidden := v_hidden + 1; elsif v = 'back' then v_back := v_back + 1; end if;
  end loop;
  return jsonb_build_object('hidden', v_hidden, 'back', v_back);
end;
$$;

-- For an import (the images-v1 catalogue import): the rows (each {slug, name}) the rule refuses or
-- keeps hidden, as {slug, name, kind, word}. Reads only. Admins and the service key.
create or replace function public.banned_goods_check_names(p_rows jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.default_list_admin_or_service();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('slug', x.slug, 'name', x.name, 'kind', x.hit->>'kind', 'word', x.hit->>'word') order by x.ord)
      from (select r.ord, r.e->>'slug' as slug, r.e->>'name' as name, core.banned_goods_hit(r.e->>'name', null, nullif(r.e->>'slug', '')) as hit
              from jsonb_array_elements(p_rows) with ordinality as r(e, ord)) x
     where x.hit is not null), '[]'::jsonb);
end;
$$;

-- 5. The Console ---------------------------------------------------------------------------------

-- Settings > Banned goods: the three lists, the products hidden (waiting for a decision), the marks
-- and the last 50 things that happened. Admins.
create or replace function public.admin_banned_goods()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'banned', coalesce((select jsonb_agg(w.word order by w.word) from public.banned_goods_words w where w.kind = 'banned'), '[]'::jsonb),
    'medicine', coalesce((select jsonb_agg(w.word order by w.word) from public.banned_goods_words w where w.kind = 'medicine'), '[]'::jsonb),
    'allowed', coalesce((select jsonb_agg(w.word order by w.word) from public.banned_goods_words w where w.kind = 'allowed'), '[]'::jsonb),
    'hidden', coalesce((
      select jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code,
                                          'kind', h.kind, 'word', h.word, 'hidden_at', h.hidden_at, 'shop', s.name) order by h.kind, p.name)
        from public.banned_goods_hidden h join public.products p on p.id = h.product_id left join public.stores s on s.id = p.owner_store_id), '[]'::jsonb),
    'marks', coalesce((
      select jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'unit_label', p.unit_label, 'kind', k.kind, 'words', k.words,
                                          'reason', k.reason, 'marked_at', k.marked_at, 'marked_by', pr.full_name, 'shop', s.name) order by k.kind, p.name)
        from public.banned_goods_marks k join public.products p on p.id = k.product_id
        left join public.profiles pr on pr.id = k.marked_by left join public.stores s on s.id = p.owner_store_id), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'product_id', l.product_id, 'product_name', l.product_name, 'action', l.action,
                                          'kind', l.kind, 'word', l.word, 'reason', l.reason, 'admin_name', pr.full_name) order by l.at desc, l.id desc)
        from (select * from public.banned_goods_log x order by x.at desc, x.id desc limit 50) l
        left join public.profiles pr on pr.id = l.admin_id), '[]'::jsonb));
end;
$$;

-- Replaces one list (p_kind: banned, medicine or allowed) and checks every product again. Words are
-- kept in lower case with single spaces; each 2 to 60 characters of letters, digits, spaces and
-- & ' . - ; at most 300 a list; a word can be on one list only (WORD_ON_OTHER_LIST:<word>). Returns
-- admin_banned_goods() with 'checked': {hidden, back}. Admins.
create or replace function public.admin_set_banned_words(p_kind text, p_words text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_words text[];
  v_bad text;
  v_checked jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind is null or p_kind not in ('banned', 'medicine', 'allowed') or p_words is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_words := array(select distinct w from (select trim(regexp_replace(lower(x), '\s+', ' ', 'g')) as w from unnest(p_words) x) y where w <> '' order by w);
  if cardinality(v_words) > 300 then
    raise exception 'TOO_MANY' using errcode = 'P0001';
  end if;
  select w into v_bad from unnest(v_words) w
   where char_length(w) not between 2 and 60 or w !~ '^[a-z0-9][a-z0-9 &''.-]*$' or core.banned_goods_norm(w) = '  ' limit 1;
  if v_bad is not null then
    raise exception 'BAD_WORD:%', v_bad using errcode = 'P0001';
  end if;
  select w.word into v_bad from public.banned_goods_words w where w.word = any (v_words) and w.kind <> p_kind order by w.word limit 1;
  if v_bad is not null then
    raise exception 'WORD_ON_OTHER_LIST:%', v_bad using errcode = 'P0001';
  end if;
  delete from public.banned_goods_words where kind = p_kind and not (word = any (v_words));
  insert into public.banned_goods_words (word, kind, added_by)
  select w, p_kind, core.default_list_actor() from unnest(v_words) w
  on conflict (word) do nothing;
  v_checked := public.banned_goods_check_all();
  return public.admin_banned_goods() || jsonb_build_object('checked', v_checked);
end;
$$;

-- An admin marks one product: 'allowed' (its name's banned words are fine for it: ginger beer, wine
-- colour) or 'otc' (a medicine sold without prescription), with the reason. A product the rule hid
-- goes back on sale. NOTHING_TO_ALLOW: its name has no banned word. Returns {back: boolean}. Admins.
create or replace function public.admin_banned_goods_mark(p_product_id uuid, p_kind text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.products%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_words text[] := '{}';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind is null or p_kind not in ('allowed', 'otc') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_reason is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into p from public.products where id = p_product_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_kind = 'allowed' then
    v_words := array(select m.word from core.banned_goods_matches(p.name) m where m.kind = 'banned');
    if cardinality(v_words) = 0 then
      raise exception 'NOTHING_TO_ALLOW' using errcode = 'P0001';
    end if;
  end if;
  insert into public.banned_goods_marks (product_id, kind, words, reason, marked_by)
  values (p.id, p_kind, v_words, v_reason, core.default_list_actor())
  on conflict (product_id, kind) do update set words = excluded.words, reason = excluded.reason, marked_by = excluded.marked_by, marked_at = now();
  insert into public.banned_goods_log (product_id, product_name, action, kind, word, reason, admin_id)
  values (p.id, p.name, p_kind, case when p_kind = 'allowed' then 'banned' else 'medicine' end, array_to_string(v_words, ', '), v_reason, core.default_list_actor());
  return jsonb_build_object('back', core.banned_goods_check_one(p.id) = 'back');
end;
$$;

-- An admin takes a mark off (with the reason, optional): the product is checked again at once and
-- hidden if its name needs the mark. Returns {hidden: boolean}. Admins.
create or replace function public.admin_banned_goods_unmark(p_product_id uuid, p_kind text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind is null or p_kind not in ('allowed', 'otc') or (p_reason is not null and char_length(p_reason) > 300) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select p.name into v_name from public.products p where p.id = p_product_id;
  delete from public.banned_goods_marks where product_id = p_product_id and kind = p_kind;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into public.banned_goods_log (product_id, product_name, action, kind, reason, admin_id)
  values (p_product_id, v_name, 'unmarked_' || p_kind, case when p_kind = 'allowed' then 'banned' else 'medicine' end,
          nullif(trim(coalesce(p_reason, '')), ''), core.default_list_actor());
  return jsonb_build_object('hidden', core.banned_goods_check_one(p_product_id) = 'hidden');
end;
$$;

-- 6. Who may call what ----------------------------------------------------------------------------

revoke execute on function core.banned_goods_norm(text) from public, anon, authenticated;
revoke execute on function core.banned_goods_matches(text) from public, anon, authenticated, service_role;
revoke execute on function core.banned_goods_hit(text, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function core.banned_goods_batch(text) from public, anon, authenticated, service_role;
revoke execute on function core.banned_goods_check_one(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.products_banned_goods() from public, anon, authenticated, service_role;
revoke execute on function public.products_banned_goods_after() from public, anon, authenticated, service_role;

revoke execute on function public.banned_goods_check_all() from public, anon;
grant execute on function public.banned_goods_check_all() to authenticated, service_role;
revoke execute on function public.banned_goods_check_names(jsonb) from public, anon;
grant execute on function public.banned_goods_check_names(jsonb) to authenticated, service_role;
revoke execute on function public.admin_banned_goods() from public, anon, service_role;
grant execute on function public.admin_banned_goods() to authenticated;
revoke execute on function public.admin_set_banned_words(text, text[]) from public, anon, service_role;
grant execute on function public.admin_set_banned_words(text, text[]) to authenticated;
revoke execute on function public.admin_banned_goods_mark(uuid, text, text) from public, anon, service_role;
grant execute on function public.admin_banned_goods_mark(uuid, text, text) to authenticated;
revoke execute on function public.admin_banned_goods_unmark(uuid, text, text) from public, anon, service_role;
grant execute on function public.admin_banned_goods_unmark(uuid, text, text) to authenticated;

-- 7. The one-time check: products already there that match are hidden and listed for the owner.
select public.banned_goods_check_all();
