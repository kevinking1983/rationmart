-- Runs after the other tests. Banned goods can never be listed (0110): the starting word lists,
-- whole-word matching (rumali roti is not rum, ginger is not gin, ginger beer needs its allowed
-- name), refused wherever a product is added or renamed (the Console's form, the CSV import, a B2B
-- shop's own item, the store's own new product), medicines only with the OTC mark (the seed's
-- Electral hidden), a new word hiding what it matches into "Batch N · banned goods" and the
-- word taken off bringing it back, the allowed and OTC marks with their reasons, the log, and who
-- may do what. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_gd01 uuid := (select id from public.stores where code = 'GD01');
  v_rt01 uuid := (select id from public.stores where code = 'RT01');
  v_today text := to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon YYYY');
  v_sub uuid;
  v_electral uuid := (select id from public.products where slug = 'electral-ors-powder-pack-of-10');
  p1 uuid;
  x uuid;
  v jsonb;
  v_banned text[];
  v_name text;
begin
  if v_admin is null or v_user is null or v_gd01 is null or v_rt01 is null then raise exception 'test people or stores missing (run after smoke.sql)'; end if;
  select c.id into v_sub from public.categories c
   where c.owner_store_id is null and c.parent_id is not null and not exists (select 1 from public.categories k where k.parent_id = c.id)
   order by c.slug limit 1;

  -- 1. The starting lists, and whole-word matching.
  if (select count(*) from public.banned_goods_words where kind = 'banned' and word in ('cigarette', 'cigar', 'beedi', 'gutka', 'khaini', 'zarda', 'pan masala',
        'tobacco', 'hookah', 'vape', 'e-cigarette', 'beer', 'wine', 'whisky', 'vodka', 'rum', 'gin', 'brandy', 'liquor', 'alcohol')) <> 20 then
    raise exception 'the owner''s starting banned words are not all there';
  end if;
  if (select count(*) from public.banned_goods_words where kind = 'allowed' and word in ('ginger beer', 'rum & raisin', 'wine vinegar')) <> 3 then
    raise exception 'ginger beer, rum & raisin and wine vinegar should start as allowed';
  end if;
  if core.banned_goods_hit('Rumali Roti') is not null or core.banned_goods_hit('Ginger Garlic Paste') is not null
     or core.banned_goods_hit('Original Masala Chai') is not null or core.banned_goods_hit('Svami Ginger Beer') is not null
     or core.banned_goods_hit('Baskin Robbins Rum & Raisin Ice Cream') is not null or core.banned_goods_hit('Rum and Raisin Cake') is not null
     or core.banned_goods_hit('Borges Red Wine Vinegar') is not null or core.banned_goods_hit('Pass Pass Sweet Saunf') is not null
     or core.banned_goods_hit('Finish Dishwasher Detergent Tablets') is not null or core.banned_goods_hit('Red Bull Energy Drink') is not null then
    raise exception 'a name that is not a banned good matched';
  end if;
  if core.banned_goods_hit('Kingfisher Premium BEER') ->> 'word' is distinct from 'beer'
     or core.banned_goods_hit('Gold Flake Cigarettes') ->> 'word' is distinct from 'cigarette'
     or core.banned_goods_hit('Rajnigandha Pan-Masala') ->> 'word' is distinct from 'pan masala'
     or core.banned_goods_hit('Disposable E-Cigarette') ->> 'kind' is distinct from 'banned'
     or core.banned_goods_hit('Bombay Dry Gin, 750 ml') ->> 'word' is distinct from 'gin'
     or core.banned_goods_hit('Ginger Beer and Beer Mix') ->> 'word' is distinct from 'beer'
     or core.banned_goods_hit('BBlunt Wine Deep Burgundy Hair Colour') ->> 'word' is distinct from 'wine' then
    raise exception 'a banned good did not match: %', core.banned_goods_hit('Gold Flake Cigarettes');
  end if;
  if core.banned_goods_hit('Nicorette 4 mg Nicotine Gum') is distinct from '{"kind": "medicine", "word": "nicotine"}'::jsonb then
    raise exception 'nicotine gum is a medicine: %', core.banned_goods_hit('Nicorette 4 mg Nicotine Gum');
  end if;

  -- 2. The seed's Electral ORS (a medicine, loaded without a login) is hidden and listed.
  if v_electral is null then raise exception 'Electral missing from the seed'; end if;
  if (select is_active from public.products where id = v_electral)
     or not exists (select 1 from public.banned_goods_hidden where product_id = v_electral and kind = 'medicine' and word = 'ors') then
    raise exception 'Electral ORS should be hidden until an admin marks it OTC';
  end if;

  -- 3. Refused wherever a product is added or renamed (the admin is logged in).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_sub, 'Kingfisher Premium Beer', 'bg-test-beer', '650 ml', 20000, 20000);
    raise exception 'the product form added a beer';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:beer' then raise; end if;
  end;
  begin
    insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active) values (v_sub, 'Gold Flake Cigarettes', 'bg-test-cig', '10 pcs', 20000, 20000, false);
    raise exception 'a banned good was added hidden';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:cigarette' then raise; end if;
  end;
  select d.product_id into p1 from public.default_list_items d join public.products p on p.id = d.product_id
   where d.section = 'godown' and d.slot = 'active' and d.listed and core.has_photo(p.images) and p.is_active and p.owner_store_id is null
     and p.group_id is null and not p.is_basin
   order by d.product_id limit 1;
  if p1 is null then raise exception 'test product missing'; end if;
  v_name := (select name from public.products where id = p1);
  begin
    update public.products set name = v_name || ' Whisky' where id = p1;
    raise exception 'a product was renamed to a banned good';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:whisky' then raise; end if;
  end;
  -- The CSV import: that row is refused, the rest go in.
  v := public.staff_import_products(jsonb_build_array(
    jsonb_build_object('row', 2, 'slug', 'bg-test-wine', 'name', 'Sula Red Wine', 'unit_label', '750 ml', 'mrp', 90000, 'price', 90000,
                       'subcategories', jsonb_build_array((select slug from public.categories where id = v_sub))),
    jsonb_build_object('row', 3, 'slug', 'bg-test-ginger-beer', 'name', 'Svami Ginger Beer', 'unit_label', '250 ml', 'mrp', 9000, 'price', 9000,
                       'subcategories', jsonb_build_array((select slug from public.categories where id = v_sub)))));
  if (v->>'created')::int <> 1 or v->'errors' <> '[{"row": 2, "message": "BANNED_GOODS:wine"}]'::jsonb then
    raise exception 'the CSV import should refuse the wine row only: %', v;
  end if;
  -- A B2B shop's own item, and the store's own new product.
  begin
    perform public.partner_add_item(v_rt01, 'House Brandy', '750 ml', v_sub, 50000, 50000, 18);
    raise exception 'a shop added brandy';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:brandy' then raise; end if;
  end;
  begin
    perform public.admin_add_product(v_gd01, 'Hookah Flavour Pack', '50 g', v_sub, 30000, 30000);
    raise exception 'a store added a hookah pack';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:hookah' then raise; end if;
  end;
  x := public.partner_add_item(v_rt01, 'Rumali Roti', '5 pcs', v_sub, 6000, 6000, 5);
  begin
    perform public.partner_update_item(x, 'Rumali Roti with Rum', '5 pcs', 6000, 6000, 5);
    raise exception 'a shop renamed its item to rum';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:rum' then raise; end if;
  end;

  -- 4. Medicines: on sale only with the OTC mark; saved hidden they wait for it.
  begin
    insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_sub, 'Crocin Paracetamol Tablets', 'bg-test-para', '15 pcs', 3000, 3000);
    raise exception 'a medicine went on sale without the OTC mark';
  exception when others then
    if sqlerrm <> 'MEDICINE_NEEDS_OTC:paracetamol' then raise; end if;
  end;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active) values (v_sub, 'Crocin Paracetamol Tablets', 'bg-test-para', '15 pcs', 3000, 3000, false)
  returning id into x;
  if not exists (select 1 from public.banned_goods_hidden where product_id = x and kind = 'medicine') then raise exception 'a hidden medicine should be listed'; end if;
  begin
    update public.products set is_active = true where id = v_electral;
    raise exception 'Electral went on sale without the OTC mark';
  exception when others then
    if sqlerrm <> 'MEDICINE_NEEDS_OTC:ors' then raise; end if;
  end;
  begin
    perform public.admin_banned_goods_mark(v_electral, 'otc', '  ');
    raise exception 'a mark without a reason';
  exception when others then
    if sqlerrm <> 'REASON_REQUIRED' then raise; end if;
  end;
  v := public.admin_banned_goods_mark(v_electral, 'otc', 'ORS is sold over the counter');
  if not (v->>'back')::boolean or not (select is_active from public.products where id = v_electral)
     or exists (select 1 from public.banned_goods_hidden where product_id = v_electral) then
    raise exception 'the OTC mark should put Electral back on sale: %', v;
  end if;
  if not exists (select 1 from public.banned_goods_log where product_id = v_electral and action = 'otc' and admin_id = v_admin and reason = 'ORS is sold over the counter') then
    raise exception 'the OTC mark is not logged under the admin';
  end if;
  update public.products set name = 'Electral ORS Powder Sachets' where id = v_electral;  -- OTC holds through a rename

  -- 5. A new banned word hides what it matches (off the active lists, into the day's batch); the
  -- allowed mark brings it back; a rename to another banned word is refused; the mark taken off
  -- hides it again; the word taken off brings it back.
  update public.products set name = v_name || ' Sling Mix' where id = p1;
  v_banned := array(select word from public.banned_goods_words where kind = 'banned');
  begin
    perform public.admin_set_banned_words('banned', v_banned || array['ginger beer']);
    raise exception 'a word on two lists';
  exception when others then
    if sqlerrm <> 'WORD_ON_OTHER_LIST:ginger beer' then raise; end if;
  end;
  begin
    perform public.admin_set_banned_words('banned', v_banned || array['bad<word>']);
    raise exception 'a word with odd characters';
  exception when others then
    if sqlerrm <> 'BAD_WORD:bad<word>' then raise; end if;
  end;
  v := public.admin_set_banned_words('banned', v_banned || array['  Sling ']);
  if (v->'checked'->>'hidden')::int <> 1 or not (v->'banned') ? 'sling' then raise exception 'the new word should hide one product: %', v->'checked'; end if;
  if (select is_active from public.products where id = p1)
     or exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p1)
     or not exists (select 1 from public.default_list_items d join public.default_list_batches b on b.section = d.section and b.number = d.batch
                     where d.section = 'godown' and d.slot = 'backup' and d.product_id = p1 and b.label = 'Batch ' || b.number || ' · banned goods · ' || v_today) then
    raise exception 'the matching product should be hidden in the day''s banned goods batch';
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'banned_goods' and admin_id = v_admin and after->>'word' = 'sling') then
    raise exception 'the list change is not in the settings log';
  end if;
  if not exists (select 1 from jsonb_array_elements(public.admin_banned_goods()->'hidden') h where (h->>'product_id')::uuid = p1 and h->>'word' = 'sling') then
    raise exception 'the hidden product is not listed for the owner';
  end if;
  begin
    update public.products set is_active = true where id = p1;
    raise exception 'a hidden banned product went back on sale';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:sling' then raise; end if;
  end;
  begin
    perform public.admin_banned_goods_mark(x, 'allowed', 'not a banned word');
    raise exception 'allowed with nothing to allow';
  exception when others then
    if sqlerrm <> 'NOTHING_TO_ALLOW' then raise; end if;
  end;
  v := public.admin_banned_goods_mark(p1, 'allowed', 'A fruit drink mix, no alcohol');
  if not (v->>'back')::boolean or not (select is_active from public.products where id = p1)
     or not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p1)
     or exists (select 1 from public.default_list_items where section = 'godown' and slot = 'backup' and product_id = p1) then
    raise exception 'the allowed mark should bring the product back onto the active list: %', v;
  end if;
  begin
    update public.products set name = v_name || ' Sling Rum Mix' where id = p1;
    raise exception 'an allowed product was renamed to another banned word';
  exception when others then
    if sqlerrm <> 'BANNED_GOODS:rum' then raise; end if;
  end;
  v := public.admin_banned_goods_unmark(p1, 'allowed', 'checked again');
  if not (v->>'hidden')::boolean or (select is_active from public.products where id = p1) then raise exception 'taking the mark off should hide it again: %', v; end if;
  v := public.admin_set_banned_words('banned', v_banned);
  if (v->'checked'->>'back')::int <> 1 or not (select is_active from public.products where id = p1)
     or not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active' and product_id = p1) then
    raise exception 'taking the word off should bring the product back: %', v->'checked';
  end if;
  if (select count(*) from public.banned_goods_log where product_id = p1 and action in ('hidden', 'back_on_sale', 'allowed', 'unmarked_allowed')) <> 6 then
    raise exception 'the log should have hidden, allowed, back, unmarked, hidden, back: %',
      (select array_agg(action order by id) from public.banned_goods_log where product_id = p1);
  end if;

  -- 6. The import's check: by slug, so a marked product's row passes.
  v := public.banned_goods_check_names(jsonb_build_array(
    jsonb_build_object('slug', 'x-1', 'name', 'Old Monk Rum'),
    jsonb_build_object('slug', 'x-2', 'name', 'Svami Ginger Beer'),
    jsonb_build_object('slug', (select slug from public.products where id = v_electral), 'name', 'Electral ORS Powder'),
    jsonb_build_object('slug', 'x-3', 'name', 'Nicotex Nicotine Gum')));
  if v <> '[{"slug": "x-1", "name": "Old Monk Rum", "kind": "banned", "word": "rum"}, {"slug": "x-3", "name": "Nicotex Nicotine Gum", "kind": "medicine", "word": "nicotine"}]'::jsonb then
    raise exception 'the import check: %', v;
  end if;

  -- 7. Who may: admins only (the service key may check); a customer may not.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_banned_goods();
    raise exception 'a customer read the banned goods';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_set_banned_words('banned', '{}');
    raise exception 'a customer emptied the list';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_banned_goods_mark(p1, 'allowed', 'x');
    raise exception 'a customer marked a product';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.banned_goods_check_all();
    raise exception 'a customer ran the check';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.banned_goods_check_names('[]');
    raise exception 'a customer ran the import check';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
rollback;
