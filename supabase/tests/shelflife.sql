-- Runs after the other tests. The shelf life by kind research (0131): the researched rows load, every
-- row names its source (a web page) and how sure it is, nothing is marked reviewed (so the Console
-- shows them "to review"), every row is a catalogue kind, the short-life kinds the owner named (milk,
-- curd, bread, eggs, paneer) are 30 days or less while staples are long-life, and loading the
-- migration again never replaces a person's number. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  n integer;
  v jsonb;
begin
  if v_admin is null then raise exception 'test people missing (run after smoke.sql)'; end if;

  -- The rows load.
  select count(*) into n from public.shelf_life_rules;
  if n < 140 then raise exception 'researched rows missing: %', n; end if;

  -- Every row has a source link and how sure it is.
  if exists (select 1 from public.shelf_life_rules where source is null or source !~ '^https://' or confidence is null) then
    raise exception 'a researched row without a source: %',
      (select string_agg(category_slug, ', ') from public.shelf_life_rules where source is null or source !~ '^https://' or confidence is null);
  end if;

  -- Nothing is marked reviewed: a person decides.
  if exists (select 1 from public.shelf_life_rules where reviewed_by is not null or reviewed_at is not null) then
    raise exception 'a researched row is marked reviewed';
  end if;

  -- Every row is a catalogue kind (RationMart's own categories, not a shop partner's).
  if exists (select 1 from public.shelf_life_rules r where not exists (
       select 1 from public.categories c where c.slug = r.category_slug and c.owner_store_id is null)) then
    raise exception 'a researched row for no kind: %',
      (select string_agg(r.category_slug, ', ') from public.shelf_life_rules r
        where not exists (select 1 from public.categories c where c.slug = r.category_slug and c.owner_store_id is null));
  end if;

  -- Short-life (30 days or less) where the owner said so; staples long-life.
  if (select count(*) from public.shelf_life_rules where days <= 30 and category_slug in
       ('dairy-bread-eggs-milk', 'dairy-bread-eggs-curd-yogurt', 'dairy-bread-eggs-bread-pav', 'dairy-bread-eggs-eggs', 'dairy-bread-eggs-paneer-tofu')) <> 5 then
    raise exception 'milk, curd, bread, eggs and paneer should be short-life';
  end if;
  if (select count(*) from public.shelf_life_rules where days > 30 and category_slug in
       ('atta-rice-dal-atta', 'atta-rice-dal-rice', 'oil-ghee-masala-oil', 'bath-body-bathing-soaps')) <> 4 then
    raise exception 'atta, rice, oil and soap should be long-life';
  end if;

  -- The Console lists them with their kind's name, the wording and the source, waiting for review.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select x into v from jsonb_array_elements(public.admin_shelf_life_rules()) x where x->>'category_slug' = 'dairy-bread-eggs-milk';
  if v->>'category' <> 'Milk' or v->>'best_before' <> '2 days from packing' or v->>'source' is null or v->>'reviewed_at' is not null then
    raise exception 'the Console row for milk is wrong: %', v;
  end if;

  -- A product on a researched kind shows the kind's best before.
  if (select l.best_before from public.products p cross join lateral core.legal_details(array[p.id]) l
       join public.categories c on c.id = p.category_id
      where c.slug = 'atta-rice-dal-dal' and p.best_before is null and p.shelf_life_days is null limit 1) <> '1 year from packing' then
    raise exception 'a dal pack should show the kind''s best before';
  end if;

  -- A person's number is never replaced when the research is loaded again (the migration's insert).
  perform public.admin_shelf_life_set('dairy-bread-eggs-milk', 3);
  insert into public.shelf_life_rules (category_slug, days, source, confidence)
  values ('dairy-bread-eggs-milk', 2, 'https://amul.com/products/amul-taaza-info.php', 'high')
  on conflict (category_slug) do nothing;
  if (select concat_ws('|', days, reviewed_by = v_admin) from public.shelf_life_rules where category_slug = 'dairy-bread-eggs-milk') <> '3|t' then
    raise exception 'the research replaced a person''s number';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
rollback;
