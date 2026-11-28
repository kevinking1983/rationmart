-- The customer bug hunt (0133). Run after the migrations (CI: the last step of the database job).

-- 1. The business section is called "Business" (the seeded "B2B" renamed).
do $$
begin
  if (select name from public.sections where channel = 'b2b') is distinct from 'Business' then
    raise exception 'b2b section should be named Business, is %', (select name from public.sections where channel = 'b2b');
  end if;
end $$;

-- 2. Offers are off until the customer says yes; turning order updates off never turns offers on.
do $$
declare
  v_user uuid;
  v_r jsonb;
begin
  insert into auth.users (phone) values ('919999913301') returning id into v_user;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  set local role authenticated;
  v_r := public.notification_prefs_get();
  if v_r->>'offers' <> 'off' or not (v_r->>'order_updates')::boolean then raise exception 'new customer defaults: %', v_r; end if;
  v_r := public.notification_prefs_set(false, null);
  if v_r->>'offers' <> 'off' then raise exception 'order updates off saved offers as %', v_r->>'offers'; end if;
  reset role;
  if core.offers_due(v_user, null) then raise exception 'offers due without a yes'; end if;
  insert into auth.users (phone) values ('919999913302') returning id into v_user;
  if core.offers_due(v_user, null) then raise exception 'offers due for a customer with no choice saved'; end if;
  if (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'notification_prefs' and column_name = 'offers') <> '''off''::text' then
    raise exception 'offers column default should be off';
  end if;
end $$;
