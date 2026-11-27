-- 0107: Sizes > Find groups works with thousands of products (sizes build, 27 Nov 2026).
--
-- With the images-v1 list loaded (about 7,700 products) the Console's Find groups button stopped with
-- "canceling statement due to statement timeout": admin_sizes_propose did everything in one request,
-- and the Console's requests run as the logged-in role, which Supabase stops after 8 seconds.
-- Measured on a copy with the full list (7,714 products, 10 stores): 10.3 s in one go, of which about
-- 3 s were the 1,787 branded groups made one by one and the rest the 310 loose groups, whose stock
-- moves into a basin at every store (stock lines written per store, the slow part that has to stay).
--
-- Now:
-- * The branded groups are made in one statement (insert and update for all of them at once, the
--   default size still the one sold most in the last 90 days, else the smallest).
-- * admin_sizes_propose(p_max_ms) works in steps: it makes loose groups until p_max_ms milliseconds
--   have passed (always at least one), then stops and says how many loose items are left; once none
--   are left it makes the branded groups. 'done' says whether anything is left to do. The Console's
--   button calls it again and again (2 seconds a step) until done, with progress on screen. Each
--   step is its own transaction, so a step that fails leaves the earlier steps' groups in place and
--   pressing again carries on. Without p_max_ms (null, the default) it does everything in one call,
--   as before: the test system's catalog-import --find-groups and the database tests call it so.
-- * Two presses at once wait for each other (an advisory lock), so the same products are never
--   grouped twice.
-- What is grouped, and how, is unchanged.
--
-- Replaced here (latest definition in brackets): admin_sizes_propose() (0072), now
-- admin_sizes_propose(integer) (the old one is dropped; called with no argument it behaves as before).

-- The loose items Find groups would make into loose groups (the query of 0072's admin_sizes_propose):
-- one row per family and base unit, one product per size.
create or replace function core.sizes_loose_candidates()
returns table (family text, unit text, kind text, display text, ids uuid[])
language sql stable security definer set search_path = core, public as $$
  select x.family, x.unit, min(x.kind), min(x.display), array_agg(x.id order by x.amount)
    from (select p.id, public.size_family_name(p.name) as family, s.unit, s.amount,
                 trim(regexp_replace(p.name, '\s*\(loose\)\s*', ' ', 'gi')) as display,
                 public.loose_kind_for(p.name, c.slug, s.unit, s.amount) as kind
            from public.products p join public.categories c on c.id = p.category_id
            cross join lateral public.size_parse(p.unit_label) s
           where p.group_id is null and not p.is_basin and p.is_active and p.owner_store_id is null and p.brand_id is null
             and s.unit is not null) x
   where x.kind is not null
   group by x.family, x.unit
   -- one product per size: two products of the same size are different items, not sizes
   having count(*) = count(distinct x.amount)
   order by 1, 2;
$$;
revoke execute on function core.sizes_loose_candidates() from public, anon, authenticated, service_role;

-- Branded (and supplier-packed) products of the same brand and name that differ only by size, as
-- proposed groups for the owner's OK or Split, all in one statement; a set the owner split once is
-- not proposed again. Returns how many groups it made.
create or replace function core.sizes_propose_branded(p_actor uuid)
returns integer language plpgsql security definer set search_path = core, public as $$
declare
  v_made integer;
begin
  with cand as (
    select x.brand_id, x.family, min(x.name) as name, array_agg(x.id order by x.amount nulls last, x.unit_label) as ids
      from (select p.id, p.brand_id, p.name, p.unit_label, public.size_family_name(p.name) as family, s.amount
              from public.products p left join lateral public.size_parse(p.unit_label) s on true
             where p.group_id is null and not p.is_basin and p.is_active and p.owner_store_id is null) x
     group by x.brand_id, x.family
    having count(*) > 1 and count(distinct lower(x.unit_label)) = count(*)
  ), fresh as (
    select c.* from cand c
     where not exists (select 1 from public.product_groups g where g.status = 'split' and g.split_members @> c.ids)
  ), members as (
    -- Each product is in one candidate only, so its first product names the candidate.
    select f.ids[1] as key, m.id, m.n::integer as n, s.amount, s.unit
      from fresh f cross join lateral unnest(f.ids) with ordinality m(id, n)
      join public.products pp on pp.id = m.id left join lateral public.size_parse(pp.unit_label) s on true
  ), sold as (
    select i.product_id, sum(i.quantity) as sold
      from public.order_items i join public.orders o on o.id = i.order_id
     where i.product_id in (select id from members) and o.created_at > now() - interval '90 days'
       and o.status not in ('cancelled', 'pending_payment')
     group by i.product_id
  ), picked as (
    -- The default size: the one sold most in the last 90 days, else the smallest.
    select distinct on (m.key) m.key, m.id as default_id
      from members m left join sold s on s.product_id = m.id
     order by m.key, coalesce(s.sold, 0) desc, m.n
  ), made as (
    insert into public.product_groups (name, brand_id, kind, status, default_product_id, created_by)
    select f.name, f.brand_id, 'branded', 'proposed', pk.default_id, p_actor
      from fresh f join picked pk on pk.key = f.ids[1]
    returning id, default_product_id
  ), moved as (
    update public.products p
       set group_id = mk.id, size_amount = m.amount, size_unit = m.unit, size_sort = coalesce(m.amount, m.n), updated_at = now()
      from made mk join picked pk on pk.default_id = mk.default_product_id join members m on m.key = pk.key
     where p.id = m.id
    returning p.id
  )
  select count(*) into v_made from made;
  return v_made;
end;
$$;
revoke execute on function core.sizes_propose_branded(uuid) from public, anon, authenticated, service_role;

drop function public.admin_sizes_propose();

-- Finds groups among products not in one yet. Loose items (unbranded, weighed from a basin by their
-- kind) of one family become live loose groups, their stock moved into the basin. Branded (and
-- supplier-packed) products of the same brand and name that differ only by size become proposed
-- groups for the owner's OK or Split. With p_max_ms it stops making loose groups once that many
-- milliseconds have passed and the caller calls again until 'done'; without it, all in one call.
create or replace function public.admin_sizes_propose(p_max_ms integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_start timestamptz := clock_timestamp();
  v_total integer;
  v_loose integer := 0;
  v_loose_products integer := 0;
  v_branded integer := 0;
  v_branded_done boolean := false;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_max_ms is not null and p_max_ms < 1 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- One Find groups at a time: a second press waits for this step, then sees what it made.
  perform pg_advisory_xact_lock(hashtext('public.admin_sizes_propose'));
  -- Loose. Candidates never share a product, so making one leaves the others as they were.
  select count(*) into v_total from core.sizes_loose_candidates();
  for r in select * from core.sizes_loose_candidates() loop
    exit when v_loose > 0 and p_max_ms is not null and clock_timestamp() - v_start > make_interval(secs => p_max_ms / 1000.0);
    perform core.size_make_loose(initcap(r.display), r.ids, r.kind, auth.uid());
    v_loose := v_loose + 1;
    v_loose_products := v_loose_products + cardinality(r.ids);
  end loop;
  -- Branded, once no loose item is left (a loose item is never in a branded group), and only when
  -- this step still has time (else the next step does it first).
  if v_loose = v_total and (v_loose = 0 or p_max_ms is null or clock_timestamp() - v_start <= make_interval(secs => p_max_ms / 1000.0)) then
    v_branded := core.sizes_propose_branded(auth.uid());
    v_branded_done := true;
  end if;
  return jsonb_build_object('loose_groups', v_loose, 'loose_products', v_loose_products, 'branded_proposed', v_branded,
                            'loose_left', v_total - v_loose, 'done', v_branded_done);
end;
$$;
revoke execute on function public.admin_sizes_propose(integer) from public, anon;
grant execute on function public.admin_sizes_propose(integer) to authenticated, service_role;
