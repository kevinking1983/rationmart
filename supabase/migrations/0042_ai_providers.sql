-- 0042: more than one AI provider, and what is kept from photos.
--
-- * Each AI feature has a route: the providers it tries in order (the small model on RATION's own
--   computer, Google Gemini, Anthropic Claude). The AI service skips a provider that is not set up
--   or cannot do the job (photos need one that reads images) and falls through to the next; when
--   none answers, people do it by hand. The register shows which provider answered.
-- * Supplier bill photos are always kept with the purchase order (and the goods-received entry
--   they came with), whether or not the AI read them.
-- * Customers' list photos are not kept by RATION unless the customer sends the photo to the store
--   as a photo order (that flow stores it). The AI's reading of anything that was not accepted is
--   kept for 30 days to check how well the AI reads, then its text is deleted.

alter table public.ai_features
  add column route text[] not null default '{gemini}'
    check (route <@ array['local', 'gemini', 'anthropic']::text[] and cardinality(route) between 1 and 3),
  add column local_model text not null default 'gemma3:4b',
  add column gemini_model text not null default 'gemini-flash-latest';
comment on column public.ai_features.model is 'Anthropic model, used when the route includes anthropic';

update public.ai_features set route = case key
  when 'support_reply_draft' then '{local,gemini}'   -- local for English tickets; Telugu and Hindi go to Gemini
  when 'list_to_cart' then '{local,gemini}'          -- typed lines the fixed rules could not match; photos go to Gemini
  when 'bill_reader' then '{gemini}'                 -- photos
  when 'ask_data' then '{local,gemini}'              -- every figure is checked against the reports
  else route end;

alter table public.ai_recommendations
  add column provider text check (provider is null or provider in ('local', 'gemini', 'anthropic', 'rules')),
  add column attempts jsonb not null default '[]',   -- [{provider, error}] tried before the one that answered
  add column text_deleted_at timestamptz;

-- ai_record_recommendation gains the provider and the attempts (called only by the AI service).
drop function public.ai_record_recommendation(text, text, text, jsonb, jsonb, text, text, text, text, integer, integer, integer, numeric);
create function public.ai_record_recommendation(
  p_feature text, p_subject_type text, p_subject_id text, p_input_summary jsonb, p_output jsonb,
  p_model text, p_service_version text, p_status text default 'pending', p_error text default null,
  p_latency_ms integer default null, p_input_tokens integer default null, p_output_tokens integer default null, p_cost_usd numeric default null,
  p_provider text default null, p_attempts jsonb default '[]'
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_mode text := (select mode from public.ai_features where key = p_feature);
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if v_mode is null or v_mode = 'off' or (v_mode = 'admins_only' and not public.is_admin()) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, status, error,
                                         latency_ms, input_tokens, output_tokens, cost_usd, provider, attempts)
  values (p_feature, p_subject_type, p_subject_id, auth.uid(), p_input_summary, p_output, p_model, p_service_version,
          case when p_status = 'failed' then 'failed' else 'pending' end, left(p_error, 2000),
          p_latency_ms, p_input_tokens, p_output_tokens, p_cost_usd,
          case when p_provider in ('local', 'gemini', 'anthropic', 'rules') then p_provider end,
          case when jsonb_typeof(p_attempts) = 'array' then p_attempts else '[]'::jsonb end)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.ai_record_recommendation(text, text, text, jsonb, jsonb, text, text, text, text, integer, integer, integer, numeric, text, jsonb) from public, anon, authenticated;
grant execute on function public.ai_record_recommendation(text, text, text, jsonb, jsonb, text, text, text, text, integer, integer, integer, numeric, text, jsonb) to ai_service;

-- ai_begin also returns the route and models.
create or replace function public.ai_begin_checks(p_feature text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f public.ai_features%rowtype;
  v_spent numeric;
  v_today integer;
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
  v_today := (select count(*) from public.ai_recommendations
               where requested_by = auth.uid() and feature = p_feature and created_at >= now() - interval '1 day');
  if v_today >= (case when public.is_support() then 200 else 30 end) then
    raise exception 'AI_LIMIT_REACHED' using errcode = 'P0001';
  end if;
  return jsonb_build_object('model', f.model, 'mode', f.mode, 'route', to_jsonb(f.route),
                            'local_model', f.local_model, 'gemini_model', f.gemini_model);
end;
$$;

-- Admins: the register also edits the route and models.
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
    updated_by = auth.uid()
   where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- The register: suggestions per provider too.
drop function public.admin_ai_feature_stats(integer);
create function public.admin_ai_feature_stats(p_days integer default 30)
returns table (feature text, suggestions bigint, accepted bigint, edited bigint, rejected bigint, failed bigint, pending bigint, cost_usd numeric,
               avg_latency_ms numeric, by_provider jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    with r as (
      select * from public.ai_recommendations
       where created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
    )
    select r.feature, count(*), count(*) filter (where r.status = 'accepted'), count(*) filter (where r.status = 'edited'),
           count(*) filter (where r.status = 'rejected'), count(*) filter (where r.status = 'failed'), count(*) filter (where r.status = 'pending'),
           coalesce(sum(r.cost_usd), 0), round(avg(r.latency_ms)),
           (select coalesce(jsonb_object_agg(p.provider, jsonb_build_object('suggestions', p.n, 'used', p.used, 'decided', p.decided)), '{}'::jsonb)
              from (select coalesce(x.provider, 'unknown') as provider, count(*) as n,
                           count(*) filter (where x.status in ('accepted', 'edited')) as used,
                           count(*) filter (where x.status in ('accepted', 'edited', 'rejected')) as decided
                      from r x where x.feature = r.feature group by 1) p)
      from r
     group by r.feature;
end;
$$;

-- Typed shopping lists: the AI service runs the fixed-rule matcher first.
grant execute on function public.match_shopping_list(uuid, text) to ai_service;

-- ---------------------------------------------------------------------------------------------
-- What is kept from AI readings: text not accepted is deleted after 30 days
-- ---------------------------------------------------------------------------------------------
create or replace function public.ai_purge_readings()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.ai_recommendations
     set output = null,
         input_summary = case when input_summary is null then null
                              else (select coalesce(jsonb_object_agg(k, input_summary->k), '{}'::jsonb)
                                      from jsonb_object_keys(input_summary) k where k in ('photo', 'photo_bytes', 'characters', 'lines', 'messages', 'po_number', 'ticket_number')) end,
         text_deleted_at = now()
   where status in ('pending', 'rejected', 'failed') and text_deleted_at is null and created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.ai_purge_readings() from public, anon, authenticated;

alter function public.purge_housekeeping() rename to purge_housekeeping_base;
create function public.purge_housekeeping()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.purge_housekeeping_base();
  perform public.ai_purge_readings();
end;
$$;
revoke execute on function public.purge_housekeeping_base() from public, anon, authenticated;
revoke execute on function public.purge_housekeeping() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Supplier bill photos
-- ---------------------------------------------------------------------------------------------
create table public.purchase_bill_photos (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  receipt_id uuid references public.purchase_receipts (id) on delete set null,   -- the goods-received entry it came with
  path text not null check (path ~ '^po/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  uploaded_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index purchase_bill_photos_po_idx on public.purchase_bill_photos (purchase_order_id, created_at);
alter table public.purchase_bill_photos enable row level security;
create policy "purchase_bill_photos admin read" on public.purchase_bill_photos for select using (public.is_admin());

create or replace function public.admin_add_bill_photo(p_po_id uuid, p_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.purchase_orders where id = p_po_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_path is null or p_path not like 'po/' || p_po_id || '/%' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.purchase_bill_photos (purchase_order_id, path, uploaded_by) values (p_po_id, p_path, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.admin_add_bill_photo(uuid, text) to authenticated;

-- Photos taken while receiving belong to the goods-received entry that follows.
create or replace function public.purchase_receipts_link_photos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.purchase_bill_photos set receipt_id = new.id where purchase_order_id = new.purchase_order_id and receipt_id is null;
  return null;
end;
$$;
create trigger purchase_receipts_link_photos after insert on public.purchase_receipts
  for each row execute function public.purchase_receipts_link_photos();

do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; supplier-bills bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('supplier-bills', 'supplier-bills', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf'])
  on conflict (id) do update set public = false;
  execute $p$create policy "supplier bills admin read" on storage.objects for select to authenticated using (bucket_id = 'supplier-bills' and public.is_admin())$p$;
  execute $p$create policy "supplier bills admin upload" on storage.objects for insert to authenticated with check (bucket_id = 'supplier-bills' and public.is_admin())$p$;
end $$;
