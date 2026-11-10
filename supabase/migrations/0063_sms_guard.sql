-- Login codes cost money (every SMS is paid), so the Send SMS hook (send-sms) asks this before each
-- one: at most 3 codes to one number in 10 minutes, 10 in a day, and SMS_PER_HOUR (300 unless the
-- system's settings say otherwise) to everyone together in an hour. The numbers are kept only as a
-- hash and their last 4 digits, and only for 2 days. Only the service key (the hook) may call it.

create table public.sms_sends (
  id bigint generated always as identity primary key,
  phone_hash text not null,
  phone_tail text not null,
  sent_at timestamptz not null default now()
);
create index sms_sends_phone on public.sms_sends (phone_hash, sent_at);
create index sms_sends_time on public.sms_sends (sent_at);
alter table public.sms_sends enable row level security;
revoke all on public.sms_sends from public, anon, authenticated;

-- 'ok' (and the send is counted), or why not: 'NUMBER_10MIN', 'NUMBER_DAY', 'ALL_HOUR'.
create or replace function public.sms_send_check(p_phone_hash text, p_phone_tail text, p_per_10min integer default 3, p_per_day integer default 10, p_all_per_hour integer default 300)
returns text language plpgsql security definer set search_path = public as $$
begin
  if p_phone_hash is null or length(p_phone_hash) < 32 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- One check at a time, so two codes asked together cannot both slip under a limit.
  perform pg_advisory_xact_lock(hashtext('sms_send_check'));
  delete from public.sms_sends where sent_at < now() - interval '2 days';
  if (select count(*) from public.sms_sends where phone_hash = p_phone_hash and sent_at > now() - interval '10 minutes') >= p_per_10min then
    return 'NUMBER_10MIN';
  end if;
  if (select count(*) from public.sms_sends where phone_hash = p_phone_hash and sent_at > now() - interval '1 day') >= p_per_day then
    return 'NUMBER_DAY';
  end if;
  if (select count(*) from public.sms_sends where sent_at > now() - interval '1 hour') >= p_all_per_hour then
    return 'ALL_HOUR';
  end if;
  insert into public.sms_sends (phone_hash, phone_tail) values (p_phone_hash, right(coalesce(p_phone_tail, ''), 4));
  return 'ok';
end;
$$;
revoke execute on function public.sms_send_check(text, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.sms_send_check(text, text, integer, integer, integer) to service_role;
