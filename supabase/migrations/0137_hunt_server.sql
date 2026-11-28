-- 0137: the bug hunt's server fixes (build "hunt-server", 29 Nov 2026).
--
-- 1. The stock registers lost every line after the first 1,000. The Console reads them through the
--    API, which answers at most 1,000 rows of any list (max_rows in config.toml), so a busy location's
--    month of sales, or the net register of all locations (every item at every location), was cut
--    off without a word: the page, its "does not add up" count and the CSV download ("The CSV has
--    every line") were all short. The same registers now also come as one value holding every line,
--    which the row limit does not cut. Same checks, same lines, same order as the registers.
--
-- New: stock_register_rows(text, date, date, uuid, uuid). Nothing existing is replaced or altered
-- (stock_inward_register, stock_outward_register and stock_net_register stay for older Consoles).

create or replace function public.stock_register_rows(p_view text, p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
begin
  -- The registers check who may read them (stock_register_check) and hide costs as before; this
  -- only gathers their lines, in their own order, into one value.
  if p_view = 'inward' then
    return coalesce((select jsonb_agg(to_jsonb(r) - 'ordinality' order by r.ordinality)
                       from public.stock_inward_register(p_from, p_to, p_store_id, p_product_id) with ordinality r), '[]'::jsonb);
  elsif p_view = 'outward' then
    return coalesce((select jsonb_agg(to_jsonb(r) - 'ordinality' order by r.ordinality)
                       from public.stock_outward_register(p_from, p_to, p_store_id, p_product_id) with ordinality r), '[]'::jsonb);
  elsif p_view = 'net' then
    return coalesce((select jsonb_agg(to_jsonb(r) - 'ordinality' order by r.ordinality)
                       from public.stock_net_register(p_from, p_to, p_store_id, p_product_id) with ordinality r), '[]'::jsonb);
  end if;
  raise exception 'BAD_REQUEST' using errcode = 'P0001';
end;
$$;
revoke execute on function public.stock_register_rows(text, date, date, uuid, uuid) from public, anon;
grant execute on function public.stock_register_rows(text, date, date, uuid, uuid) to authenticated, service_role;
