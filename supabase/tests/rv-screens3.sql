-- rv-screens3 (0202): Account > Messages pages never drop a message. Messages written in one go share their time
-- exactly (a recall's notice for each of a customer's orders, a released plan's 2-day windows); paging with the last
-- shown message's time used to skip the rest of such a group. Everything is rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_store uuid := (select id from public.stores order by code limit 1);
  v_u uuid;
  v_orders uuid[] := '{}';
  v_o uuid;
  v_res jsonb;
  v_before timestamptz;
  v_ids uuid[] := '{}';
  v_pages integer;
  v_size integer;
begin
  if v_store is null then
    raise exception 'no store (run after the seeds)';
  end if;
  insert into auth.users (phone) values ('919999920201') returning id into v_u;
  for i in 1..3 loop
    insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total)
    values (v_u, v_store, '{"area": "Market"}'::jsonb, 'delivered', 'cod', 10000, 10000) returning id into v_o;
    v_orders := v_orders || v_o;
  end loop;
  -- As admin_recall_send does: one notice per order, in one transaction (the same planned_at), and an older message.
  perform public.message_add(v_u, 'order', 'Older', 'An older message', v_orders[1], null, false, v_store);
  update public.notify_sends set planned_at = planned_at - interval '1 hour' where user_id = v_u;
  for i in 1..3 loop
    perform public.message_add(v_u, 'recall', 'Safety notice', 'A safety notice for order ' || i, v_orders[i], null, false, v_store);
  end loop;
  perform set_config('request.jwt.claim.sub', v_u::text, true);

  -- Every page size: each message exactly once, newest first, and no empty "Show older" page.
  for v_size in 1..5 loop
    v_ids := '{}';
    v_before := null;
    v_pages := 0;
    loop
      v_res := public.my_messages(v_before, v_size);
      v_pages := v_pages + 1;
      if jsonb_array_length(v_res->'messages') = 0 and v_pages > 1 then
        raise exception 'size %: page % is empty although "more" was said', v_size, v_pages;
      end if;
      v_ids := v_ids || (select coalesce(array_agg((e->>'id')::uuid), '{}') from jsonb_array_elements(v_res->'messages') e);
      exit when not (v_res->>'more')::boolean or v_pages > 10;
      v_before := (v_res->'messages'->-1->>'at')::timestamptz;
    end loop;
    if cardinality(v_ids) <> 4 or (select count(distinct x) from unnest(v_ids) x) <> 4 then
      raise exception 'size %: % messages seen of 4 (% distinct)', v_size, cardinality(v_ids), (select count(distinct x) from unnest(v_ids) x);
    end if;
    if (select title from public.notify_sends where id = v_ids[4]) <> 'Older' then
      raise exception 'size %: not newest first', v_size;
    end if;
  end loop;

  -- A page of 2 inside the group of 3 takes the whole group, then the older one.
  v_res := public.my_messages(null, 2);
  if jsonb_array_length(v_res->'messages') <> 3 or not (v_res->>'more')::boolean then raise exception 'first page: %', v_res; end if;
  -- A page that ends exactly at the end: no "more".
  v_res := public.my_messages(null, 4);
  if jsonb_array_length(v_res->'messages') <> 4 or (v_res->>'more')::boolean then raise exception 'one page: %', v_res; end if;
  if (v_res->>'unread')::int <> 4 or (v_res->>'keep_days')::int < 1 then raise exception 'unread or keep days: %', v_res; end if;
end $$;

rollback;
