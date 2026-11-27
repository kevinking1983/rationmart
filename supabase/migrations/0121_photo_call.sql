-- 0121 (photocall build, 28 Nov 2026): handwritten list orders. The store always calls before the
-- bill; the AI's read is the executive's helper, decided line by line; the customer can fix the list
-- themselves instead of sending it.
--
-- Decided 28 Nov 2026 (docs/TODO.md, "always call", "Fix with AI chat"):
-- * Always call. A list sent to the store is called about before it is billed: Call now (logged before
--   it dials, like the rider's calls, 0073), Send a message (the customer's app notification, and a
--   reply the customer sends back), and how the call went: confirmed; no answer, try again in 10
--   minutes (Settings > Handwritten lists, a fixed rule the team controls); asked to call later (a
--   time); confirmed by message. What was agreed is noted. bill_photo_request refuses
--   (CALL_NOT_CONFIRMED) until the list is confirmed. The customer still accepts the bill in the app.
-- * The suggested cart. The AI's read (photo_reading, 0076: a suggestion in ai_recommendations) fills
--   the executive's table; every line is the executive's, saved under their name with the AI's
--   suggestion kept beside it (photo_request_lines: accepted, edited, rejected, or added by hand).
--   The suggestion is taken from the recommendation itself, never from the screen. Sending the bill
--   records the decision on the reading as a whole (accepted, edited or rejected), under the executive.
--   AI never decides: nothing reaches the bill unless the executive puts it there.
-- * The customer's side. A photo can be uploaded as a draft (create_photo_request_draft): the store
--   does not see it yet; the app shows the AI's soft guesses (my_photo_request, the customer's own
--   reading), then "Send to my store" (send_photo_request), or the customer fixes the list and adds it
--   to the cart as an ordinary order (close_photo_request_fixed: "fixed by the customer", no call).
--   The customer sees each step: sent, the store is reading it, the call, the bill.
-- * The AI role may check that a request belongs to the person asking (ai_photo_request_scope, read
--   only), so a reading or a fix is recorded against a request only by its customer or its store.
--
-- New: photo_requests columns call_status, call_attempts, next_call_at, agreed_note, called_by,
-- called_at, sent_at; statuses 'draft' and 'fixed'; tables photo_order_settings, photo_request_events,
-- photo_request_lines; functions core.photo_line_suggestion, core.photo_request_work,
-- admin_photo_order_settings, admin_set_photo_order_settings, photo_request_detail, log_photo_call,
-- record_photo_call, send_photo_request_message, save_photo_request_lines, create_photo_request_draft,
-- send_photo_request, close_photo_request_fixed, my_photo_request, reply_photo_request,
-- ai_photo_request_scope.
-- Replaced (from their latest definitions): bill_photo_request (0015), cancel_photo_request (0015),
-- expire_proposals (0015). Altered: table photo_requests (status check, new columns).

-- ---------------------------------------------------------------------------------------------
-- 1. Photo requests: two new statuses and the call
-- ---------------------------------------------------------------------------------------------
alter table public.photo_requests drop constraint photo_requests_status_check;
alter table public.photo_requests add constraint photo_requests_status_check
  check (status in ('draft', 'pending', 'billed', 'accepted', 'declined', 'cancelled', 'expired', 'fixed'));
alter table public.photo_requests
  add column call_status text not null default 'to_call'
    check (call_status in ('to_call', 'no_answer', 'call_later', 'confirmed', 'confirmed_by_message')),
  add column call_attempts integer not null default 0 check (call_attempts >= 0),
  add column next_call_at timestamptz,
  add column agreed_note text check (char_length(agreed_note) <= 1000),
  add column called_by uuid references public.profiles (id) on delete set null,
  add column called_at timestamptz,
  -- When it reached the store (a draft: when the customer sent it).
  add column sent_at timestamptz default now();
comment on column public.photo_requests.call_status is 'The store''s confirmation call (0121): to_call, no_answer (try again at next_call_at), call_later (at next_call_at), confirmed, confirmed_by_message. Billing needs confirmed.';

-- ---------------------------------------------------------------------------------------------
-- 2. The setting the team controls: when to try again after no answer
-- ---------------------------------------------------------------------------------------------
create table public.photo_order_settings (
  id boolean primary key default true check (id),
  retry_minutes integer not null default 10 check (retry_minutes between 1 and 240),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.photo_order_settings (id) values (true) on conflict do nothing;
alter table public.photo_order_settings enable row level security;  -- read through the functions below
revoke all on table public.photo_order_settings from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.photo_order_settings
  for each row execute function core.log_setting_change('photo_orders');

create or replace function public.admin_photo_order_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' from public.photo_order_settings s where s.id);
end;
$$;

create or replace function public.admin_set_photo_order_settings(p_retry_minutes integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_retry_minutes is null or p_retry_minutes not between 1 and 240 then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end if;
  update public.photo_order_settings set retry_minutes = p_retry_minutes, updated_at = now(), updated_by = auth.uid() where id;
  return public.admin_photo_order_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. What happened on a request: calls, messages both ways, call outcomes, sent, fixed
-- ---------------------------------------------------------------------------------------------
create table public.photo_request_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.photo_requests (id) on delete cascade,
  -- The request's customer: their account's erasure (0112) removes the messages with it.
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('call', 'message', 'reply', 'outcome', 'sent', 'fixed')),
  outcome text check (outcome in ('no_answer', 'call_later', 'confirmed', 'confirmed_by_message')),
  body text check (char_length(body) <= 1000),
  next_call_at timestamptz,
  by_user uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'outcome') = (outcome is not null))
);
create index photo_request_events_request on public.photo_request_events (request_id, created_at);
alter table public.photo_request_events enable row level security;  -- read through the functions below
revoke all on table public.photo_request_events from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. The executive's suggested cart, line by line, with the AI's suggestion kept beside each line
-- ---------------------------------------------------------------------------------------------
create table public.photo_request_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.photo_requests (id) on delete cascade,
  position integer not null,
  written text check (char_length(written) <= 200),
  -- From the AI's read (null for a line the executive added): the reading, its line number, and what it suggested.
  recommendation_id uuid references public.ai_recommendations (id) on delete set null,
  ai_n integer,
  ai_product_id uuid references public.products (id) on delete set null,
  ai_quantity integer,
  ai_sure text check (ai_sure in ('clear', 'check', 'unclear')),
  -- The executive's line (null product: still to ask; removed: taken out).
  product_id uuid references public.products (id) on delete set null,
  quantity integer check (quantity between 1 and 99),
  removed boolean not null default false,
  decision text not null check (decision in ('accepted', 'edited', 'rejected', 'added')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz not null default now(),
  unique (request_id, position)
);
create index photo_request_lines_recommendation on public.photo_request_lines (recommendation_id) where recommendation_id is not null;
alter table public.photo_request_lines enable row level security;  -- read through photo_request_detail
revoke all on table public.photo_request_lines from public, anon, authenticated, service_role;

-- What the AI suggested for one line of a reading (its output, 0076): the first available product
-- (else the first), how many (a count with no unit is packs; else the packs read), and how sure:
-- Clear (0.85 and up), Check (0.6 and up), Unclear: ask. As the Console reads it (photo-reading.tsx).
create or replace function core.photo_line_suggestion(p_line jsonb, out product_id uuid, out quantity integer, out sure text)
language plpgsql immutable set search_path = public as $$
declare
  v_cand jsonb;
  v_conf numeric := coalesce((p_line->>'confidence')::numeric, 0);
begin
  select c into v_cand from jsonb_array_elements(case when jsonb_typeof(p_line->'candidates') = 'array' then p_line->'candidates' else '[]'::jsonb end)
    with ordinality t(c, i) order by coalesce((c->>'available')::boolean, false) desc, i limit 1;
  if p_line->>'status' = 'matched' and v_cand is not null and (v_cand->>'product_id') ~ '^[0-9a-fA-F-]{36}$' then
    product_id := (v_cand->>'product_id')::uuid;
  end if;
  quantity := case when jsonb_typeof(p_line->'unit') is distinct from 'string' and jsonb_typeof(p_line->'quantity') = 'number'
                   then greatest(1, least(20, round((p_line->>'quantity')::numeric)))::integer
                   else greatest(1, least(20, coalesce((p_line->>'packs')::numeric, 1)))::integer end;
  sure := case when product_id is null then 'unclear' when v_conf >= 0.85 then 'clear' when v_conf >= 0.6 then 'check' else 'unclear' end;
end;
$$;

-- A request a store worker acts on: there, theirs to work on, and still waiting for its bill.
create or replace function core.photo_request_work(p_request_id uuid)
returns public.photo_requests language plpgsql security definer set search_path = public as $$
declare
  v public.photo_requests%rowtype;
begin
  select * into v from public.photo_requests where id = p_request_id for update;
  if not found or v.status = 'draft' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.can_work_store(v.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  return v;
end;
$$;
revoke execute on function core.photo_line_suggestion(jsonb), core.photo_request_work(uuid) from public, anon, authenticated, service_role;

-- The latest reading of each photo of a request (not the customer's fixes), newest first.
create or replace function core.photo_request_readings(p_request_id uuid, p_customer_only boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'photo_path', x.photo_path, 'output', x.output, 'status', x.status, 'created_at', x.created_at,
           'by_customer', x.requested_by = r.user_id) order by x.created_at desc), '[]'::jsonb)
    from public.photo_requests r
    cross join lateral (
      select distinct on (coalesce(a.input_summary->>'photo_path', r.image_paths[1])) a.id, a.output, a.status, a.created_at, a.requested_by,
             coalesce(a.input_summary->>'photo_path', r.image_paths[1]) as photo_path
        from public.ai_recommendations a
       where a.feature = 'photo_reading' and a.subject_type = 'photo_request' and a.subject_id = r.id::text
         and a.status <> 'failed' and a.output is not null and a.text_deleted_at is null
         and not coalesce((a.input_summary->>'fix')::boolean, false)
         and (not p_customer_only or a.requested_by = r.user_id)
       order by coalesce(a.input_summary->>'photo_path', r.image_paths[1]), a.created_at desc) x
   where r.id = p_request_id;
$$;
revoke execute on function core.photo_request_readings(uuid, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. The executive's screen (Console > Photo orders, the same in Console 2)
-- ---------------------------------------------------------------------------------------------
-- Everything about one request for its store: the request and its call, the customer's name and
-- street line (not the phone: that comes with Call now, logged), what happened, the saved lines and
-- the latest AI reading of each photo.
create or replace function public.photo_request_detail(p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype;
begin
  select * into r from public.photo_requests where id = p_request_id;
  if not found or r.status = 'draft' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.can_work_store(r.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'request', to_jsonb(r) || jsonb_build_object(
      'store_name', (select name from public.stores where id = r.store_id),
      'called_by_name', (select full_name from public.profiles where id = r.called_by)),
    'customer', (select jsonb_build_object(
                   'name', coalesce(nullif(trim(a.recipient_name), ''), nullif(trim(p.full_name), ''), 'Customer'),
                   'address', concat_ws(', ', nullif(trim(a.line1), ''), nullif(trim(a.line2), ''), nullif(trim(a.landmark), '')))
                   from public.profiles p left join public.addresses a on a.id = r.address_id where p.id = r.user_id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'outcome', e.outcome, 'body', e.body, 'next_call_at', e.next_call_at,
                                                            'at', e.created_at, 'by_name', case when e.by_user = r.user_id then 'Customer' else p.full_name end)
                                         order by e.created_at, e.id)
                          from public.photo_request_events e left join public.profiles p on p.id = e.by_user where e.request_id = r.id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) || jsonb_build_object('decided_by_name', p.full_name) order by l.position)
                         from public.photo_request_lines l left join public.profiles p on p.id = l.decided_by where l.request_id = r.id), '[]'::jsonb),
    'readings', core.photo_request_readings(r.id, false),
    'retry_minutes', (select retry_minutes from public.photo_order_settings where id));
end;
$$;

-- Call now: logged before the phone dials (as the rider's calls, 0073). Returns the number to call.
create or replace function public.log_photo_call(p_request_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype := core.photo_request_work(p_request_id);
  v_phone text;
begin
  select coalesce(nullif(regexp_replace(coalesce(a.recipient_phone, ''), '[^0-9]', '', 'g'), ''), p.phone) into v_phone
    from public.profiles p left join public.addresses a on a.id = r.address_id and a.user_id = r.user_id
   where p.id = r.user_id;
  if v_phone is null then
    raise exception 'NO_PHONE' using errcode = 'P0001';
  end if;
  insert into public.photo_request_events (request_id, user_id, kind, by_user) values (r.id, r.user_id, 'call', auth.uid());
  update public.photo_requests set call_attempts = call_attempts + 1, called_by = auth.uid(), called_at = now() where id = r.id;
  return v_phone;
end;
$$;

-- How the call went. no_answer: shown again after the team's retry time; call_later: at the time
-- the customer asked for (within a day); confirmed_by_message: the customer answered a message.
-- A call made from another phone (nothing logged since the last outcome) still counts as an attempt.
create or replace function public.record_photo_call(p_request_id uuid, p_outcome text, p_note text default null, p_next_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype := core.photo_request_work(p_request_id);
  v_next timestamptz;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_last_outcome timestamptz;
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
  elsif p_outcome = 'confirmed_by_message'
        and not exists (select 1 from public.photo_request_events where request_id = r.id and kind = 'message') then
    raise exception 'NO_MESSAGE_SENT' using errcode = 'P0001';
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

-- Send a message: it shows on the customer's request in the app, with a notification (notify-order).
create or replace function public.send_photo_request_message(p_request_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype := core.photo_request_work(p_request_id);
  v_body text := trim(coalesce(p_body, ''));
begin
  if char_length(v_body) not between 1 and 500 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.photo_request_events (request_id, user_id, kind, body, by_user) values (r.id, r.user_id, 'message', v_body, auth.uid());
  perform core.notify_post(jsonb_build_object('type', 'PHOTO_MESSAGE',
    'record', jsonb_build_object('id', r.id, 'user_id', r.user_id, 'body', left(v_body, 180))));
end;
$$;

-- The executive's lines, saved under their name. p_lines: [{reading_id, n, written, product_id,
-- quantity, removed}], in table order. A line from a reading (reading_id and n) carries the AI's
-- suggestion, read here from the reading itself; its decision is accepted (kept as suggested),
-- edited (another product or quantity) or rejected (removed). Lines without a reading are added by
-- hand. A line unchanged since the last save keeps who decided it and when.
create or replace function public.save_photo_request_lines(p_request_id uuid, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype := core.photo_request_work(p_request_id);
  v_old jsonb;
  v_line jsonb;
  v_pos integer := 0;
  v_rec public.ai_recommendations%rowtype;
  v_ai jsonb;
  v_n integer;
  v_sug_product uuid;
  v_sug_qty integer;
  v_sug_sure text;
  v_product uuid;
  v_qty integer;
  v_removed boolean;
  v_written text;
  v_decision text;
  v_prev jsonb;
  v_seen text[] := '{}';
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 100 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) into v_old from public.photo_request_lines l where l.request_id = r.id;
  delete from public.photo_request_lines where request_id = r.id;
  for v_line in select x from jsonb_array_elements(p_lines) x loop
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    v_removed := coalesce((v_line->>'removed')::boolean, false);
    v_product := nullif(v_line->>'product_id', '')::uuid;
    v_qty := nullif(v_line->>'quantity', '')::integer;
    v_written := left(nullif(trim(coalesce(v_line->>'written', '')), ''), 200);
    v_ai := null;
    v_n := null;
    v_rec := null;
    v_sug_product := null;
    v_sug_qty := null;
    v_sug_sure := null;
    if nullif(v_line->>'reading_id', '') is not null then
      v_n := (v_line->>'n')::integer;
      select * into v_rec from public.ai_recommendations a
       where a.id = (v_line->>'reading_id')::uuid and a.feature = 'photo_reading' and a.subject_type = 'photo_request'
         and a.subject_id = r.id::text and not coalesce((a.input_summary->>'fix')::boolean, false);
      if v_rec.id is null or v_n is null then
        raise exception 'READING_NOT_FOUND' using errcode = 'P0001';
      end if;
      if (v_rec.id::text || ':' || v_n) = any (v_seen) then
        raise exception 'BAD_REQUEST' using errcode = 'P0001';
      end if;
      v_seen := v_seen || (v_rec.id::text || ':' || v_n);
      select x into v_ai from jsonb_array_elements(coalesce(v_rec.output->'lines', '[]'::jsonb)) x where (x->>'n')::integer = v_n limit 1;
      if v_ai is null then
        raise exception 'READING_NOT_FOUND' using errcode = 'P0001';
      end if;
      select s.product_id, s.quantity, s.sure into v_sug_product, v_sug_qty, v_sug_sure from core.photo_line_suggestion(v_ai) s;
      v_written := left(coalesce(nullif(trim(v_ai->>'text'), ''), v_written), 200);
    elsif v_removed then
      continue;  -- a line added by hand and taken out again is nothing to keep
    end if;
    if v_removed then
      v_product := null;
      v_qty := null;
    elsif v_product is not null then
      if not exists (select 1 from public.products where id = v_product) then
        raise exception 'BAD_REQUEST' using errcode = 'P0001';
      end if;
      if v_qty is null or v_qty not between 1 and 99 then
        raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
      end if;
    else
      v_qty := null;
    end if;
    v_decision := case
      when v_ai is null then 'added'
      when v_removed then 'rejected'
      when v_product is not distinct from v_sug_product and v_qty is not distinct from v_sug_qty and v_product is not null then 'accepted'
      else 'edited' end;
    -- The same line as last time, unchanged: who decided it stays.
    select o into v_prev from jsonb_array_elements(v_old) o
     where case when v_ai is not null then (o->>'recommendation_id') = v_rec.id::text and (o->>'ai_n')::integer = v_n
                else o->>'ai_n' is null and (o->>'product_id') is not distinct from v_product::text and (o->>'written') is not distinct from v_written end
       and (o->>'product_id') is not distinct from v_product::text and (o->>'quantity')::integer is not distinct from v_qty
       and (o->>'removed')::boolean = v_removed
     limit 1;
    v_pos := v_pos + 1;
    insert into public.photo_request_lines (request_id, position, written, recommendation_id, ai_n, ai_product_id, ai_quantity, ai_sure,
                                            product_id, quantity, removed, decision, decided_by, decided_at)
    values (r.id, v_pos, v_written, v_rec.id, v_n,
            v_sug_product, v_sug_qty, v_sug_sure,
            v_product, v_qty, v_removed, v_decision,
            case when v_prev is not null then (v_prev->>'decided_by')::uuid else auth.uid() end,
            case when v_prev is not null then (v_prev->>'decided_at')::timestamptz else now() end);
  end loop;
  return (select jsonb_build_object('lines', count(*),
                                    'accepted', count(*) filter (where decision = 'accepted'), 'edited', count(*) filter (where decision = 'edited'),
                                    'rejected', count(*) filter (where decision = 'rejected'), 'added', count(*) filter (where decision = 'added'))
            from public.photo_request_lines where request_id = r.id);
end;
$$;

-- public.bill_photo_request: latest was 0015_b2b_photo_orders.sql. New: the list must be confirmed
-- with the customer first (CALL_NOT_CONFIRMED), and the AI readings of the request are decided
-- under the executive from the saved lines (all kept as read: accepted; all removed: rejected;
-- otherwise edited); a reading not used for the bill is rejected.
create or replace function public.bill_photo_request(p_request_id uuid, p_items jsonb default null, p_total bigint default null, p_bill_path text default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.photo_requests%rowtype;
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_slot_start timestamptz;
  v_slot_end timestamptz;
  v_order_id uuid;
  v_rd record;
begin
  select * into v_req from public.photo_requests where id = p_request_id for update;
  if not found or v_req.status = 'draft' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.can_work_store(v_req.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  -- Always call (decided 28 Nov 2026): the bill goes only after the customer confirmed the list.
  if v_req.call_status not in ('confirmed', 'confirmed_by_message') then
    raise exception 'CALL_NOT_CONFIRMED' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = v_req.store_id;
  select * into v_address from public.addresses where id = v_req.address_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_items is null and (p_total is null or p_total <= 0 or p_bill_path is null or v_req.channel <> 'b2b') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- 2-day: the slot asked for, or the next one with room if it has filled up meanwhile.
  if v_req.channel = 'two_day' then
    select a.slot_start, a.slot_end into v_slot_start, v_slot_end from public.available_slots(v_req.store_id) a
     where a.remaining > 0 order by (a.slot_start = v_req.slot_start) desc, a.slot_start limit 1;
    if v_slot_start is null then
      raise exception 'SLOT_FULL' using errcode = 'P0001';
    end if;
  end if;

  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, customer_note,
                             business_snapshot, respond_by, photo_request_id, bill_photo_path, slot_start, slot_end, promised_at)
  values (v_req.user_id, v_req.store_id, to_jsonb(v_address) - 'location', 'awaiting_customer', v_req.payment_method,
          coalesce(case when p_items is null then p_total end, 0), 0, v_req.note,
          (select jsonb_build_object('business_name', b.business_name, 'gstin', b.gstin) from public.business_profiles b where b.user_id = v_req.user_id and v_req.channel = 'b2b'),
          now() + interval '2 hours', v_req.id, case when p_items is null then p_bill_path end,
          v_slot_start, v_slot_end, v_slot_end)
  returning id into v_order_id;
  if p_items is not null then
    perform public.add_order_lines(v_order_id, p_items);
  end if;
  perform public.recompute_order_totals(v_order_id);
  perform public.open_payment(v_order_id, v_req.payment_method);
  update public.photo_requests set status = 'billed', order_id = v_order_id, handled_by = auth.uid(), next_call_at = null where id = p_request_id;
  perform public.append_order_event(v_order_id, 'awaiting_customer', coalesce(p_note, 'Bill ready from your photo'), auth.uid());

  -- The AI's readings, decided by the executive line by line (photo_request_lines).
  for v_rd in
    select l.recommendation_id as id, count(*) filter (where l.decision = 'accepted') as accepted,
           count(*) filter (where l.decision = 'edited') as edited, count(*) filter (where l.decision = 'rejected') as rejected
      from public.photo_request_lines l where l.request_id = v_req.id and l.recommendation_id is not null group by l.recommendation_id
  loop
    update public.ai_recommendations
       set status = case when v_rd.edited = 0 and v_rd.rejected = 0 then 'accepted' when v_rd.edited = 0 and v_rd.accepted = 0 then 'rejected' else 'edited' end,
           decided_by = auth.uid(), decided_at = now(), decision_note = 'Decided line by line on the photo order',
           applied = case when v_rd.accepted + v_rd.edited > 0 then jsonb_build_object('photo_request_id', v_req.id, 'order_id', v_order_id,
                            'accepted', v_rd.accepted, 'edited', v_rd.edited, 'rejected', v_rd.rejected) end,
           applied_at = case when v_rd.accepted + v_rd.edited > 0 then now() end
     where id = v_rd.id and status = 'pending';
  end loop;
  update public.ai_recommendations
     set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = 'Not used for the bill'
   where feature = 'photo_reading' and subject_type = 'photo_request' and subject_id = v_req.id::text and status = 'pending'
     and not coalesce((input_summary->>'fix')::boolean, false);
  return v_order_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The customer's side
-- ---------------------------------------------------------------------------------------------
-- The photo uploaded as a draft: the store does not see it until the customer sends it. The same
-- checks as create_photo_request (store open, serviceable, own photos, riders, ordering open).
create or replace function public.create_photo_request_draft(p_store_id uuid, p_address_id uuid, p_paths text[], p_note text default null,
                                                            p_payment_method public.payment_method default 'cod', p_slot_start timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := public.create_photo_request(p_store_id, p_address_id, p_paths, p_note, p_payment_method, p_slot_start);
begin
  update public.photo_requests set status = 'draft', sent_at = null where id = v_id;
  return v_id;
end;
$$;

-- "Send to my store": the store reads it and always calls before packing.
create or replace function public.send_photo_request(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype;
begin
  select * into r from public.photo_requests where id = p_request_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status <> 'draft' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform public.require_store_open(r.store_id);
  update public.photo_requests set status = 'pending', sent_at = now() where id = r.id;
  insert into public.photo_request_events (request_id, user_id, kind, by_user) values (r.id, r.user_id, 'sent', auth.uid());
end;
$$;

-- The customer fixed the list themselves and added it to the cart (an ordinary order, no call):
-- the request closes as "fixed by the customer". From a draft, or a sent list the store has not billed.
create or replace function public.close_photo_request_fixed(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype;
begin
  select * into r from public.photo_requests where id = p_request_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status not in ('draft', 'pending') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  update public.photo_requests set status = 'fixed', next_call_at = null where id = r.id;
  insert into public.photo_request_events (request_id, user_id, kind, by_user) values (r.id, r.user_id, 'fixed', auth.uid());
end;
$$;

-- public.cancel_photo_request: latest was 0015_b2b_photo_orders.sql. A draft can be withdrawn too.
create or replace function public.cancel_photo_request(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.photo_requests set status = 'cancelled', next_call_at = null
   where id = p_request_id and user_id = auth.uid() and status in ('draft', 'pending');
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
end;
$$;

-- The customer's own request: where it is (choose, sent, reading, call, bill, done, closed), the
-- call, the messages both ways, and the customer's own AI reading of each photo (soft guesses,
-- labelled AI in the app, never final).
create or replace function public.my_photo_request(p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype;
begin
  select * into r from public.photo_requests where id = p_request_id and user_id = auth.uid();
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'id', r.id, 'store_id', r.store_id, 'channel', r.channel, 'status', r.status, 'image_paths', to_jsonb(r.image_paths), 'note', r.note,
    'order_id', r.order_id, 'created_at', r.created_at, 'sent_at', r.sent_at,
    'step', case
      when r.status = 'draft' then 'choose'
      when r.status = 'billed' then 'bill'
      when r.status = 'accepted' then 'done'
      when r.status <> 'pending' then 'closed'
      when r.call_status <> 'to_call' or r.call_attempts > 0 then 'call'
      when exists (select 1 from public.photo_request_lines where request_id = r.id) then 'reading'
      else 'sent' end,
    'call_status', r.call_status, 'next_call_at', r.next_call_at,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('from', case when e.kind = 'reply' then 'you' else 'store' end, 'body', e.body, 'at', e.created_at)
                                           order by e.created_at, e.id)
                            from public.photo_request_events e where e.request_id = r.id and e.kind in ('message', 'reply')), '[]'::jsonb),
    'readings', core.photo_request_readings(r.id, true));
end;
$$;

-- The customer answers the store's message (the executive may then record "Confirmed by message").
create or replace function public.reply_photo_request(p_request_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype;
  v_body text := trim(coalesce(p_body, ''));
begin
  select * into r from public.photo_requests where id = p_request_id and user_id = auth.uid();
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if char_length(v_body) not between 1 and 500 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.photo_request_events (request_id, user_id, kind, body, by_user) values (r.id, r.user_id, 'reply', v_body, auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. The AI role: whose request it is (read only)
-- ---------------------------------------------------------------------------------------------
-- For photo_reading and its fix mode with a request: the request's store and photos, when the
-- person asking is its customer or works at its store and it is not finished. Nothing else.
create or replace function public.ai_photo_request_scope(p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.photo_requests%rowtype;
begin
  select * into r from public.photo_requests where id = p_request_id;
  if not found or not (r.user_id = auth.uid() or (r.status <> 'draft' and public.can_work_store(r.store_id))) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status not in ('draft', 'pending') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  return jsonb_build_object('store_id', r.store_id, 'image_paths', to_jsonb(r.image_paths));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Expiry: public.expire_proposals, latest was 0015_b2b_photo_orders.sql. A list nobody billed
--    expires 12 hours after it was sent, or 2 hours after a call-back time the customer asked for
--    when that is later; a draft the customer never sent expires 12 hours after it was made.
-- ---------------------------------------------------------------------------------------------
create or replace function public.expire_proposals()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_count integer := 0;
begin
  for v_order in
    select id, status from public.orders
     where status in ('awaiting_confirmation', 'awaiting_customer') and respond_by < now()
     order by respond_by limit 200
  loop
    perform public.cancel_order(v_order.id, null,
      case when v_order.status = 'awaiting_confirmation' then 'The retailer did not confirm in time' else 'The changes were not accepted in time' end, false);
    v_count := v_count + 1;
  end loop;
  update public.photo_requests set status = 'expired', next_call_at = null
   where (status = 'pending' and coalesce(sent_at, created_at) < now() - interval '12 hours'
          and (next_call_at is null or next_call_at < now() - interval '2 hours'))
      or (status = 'draft' and created_at < now() - interval '12 hours');
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Who may call what (as in 0062: nothing without a login; each function checks the caller itself)
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.admin_photo_order_settings(), public.admin_set_photo_order_settings(integer),
  public.photo_request_detail(uuid), public.log_photo_call(uuid), public.record_photo_call(uuid, text, text, timestamptz),
  public.send_photo_request_message(uuid, text), public.save_photo_request_lines(uuid, jsonb),
  public.create_photo_request_draft(uuid, uuid, text[], text, public.payment_method, timestamptz), public.send_photo_request(uuid),
  public.close_photo_request_fixed(uuid), public.my_photo_request(uuid), public.reply_photo_request(uuid, text)
  from public, anon, service_role;
grant execute on function public.admin_photo_order_settings(), public.admin_set_photo_order_settings(integer),
  public.photo_request_detail(uuid), public.log_photo_call(uuid), public.record_photo_call(uuid, text, text, timestamptz),
  public.send_photo_request_message(uuid, text), public.save_photo_request_lines(uuid, jsonb),
  public.create_photo_request_draft(uuid, uuid, text[], text, public.payment_method, timestamptz), public.send_photo_request(uuid),
  public.close_photo_request_fixed(uuid), public.my_photo_request(uuid), public.reply_photo_request(uuid, text)
  to authenticated;
-- The AI role only (it reads; people call the functions above).
revoke execute on function public.ai_photo_request_scope(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ai_photo_request_scope(uuid) to ai_service;
