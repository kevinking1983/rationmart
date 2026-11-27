-- Runs after smoke.sql (0113, brandlegal build). Rolled back.
-- A. The brand is RationMart on rationmart.in, with support@ and grievance@rationmart.in; its code
--    stays RATION (company_details('RATION'), the order prefix). Trademark applied for, FSSAI applied.
-- B. The Company page saves the trademark's state and "FSSAI applied for", logged; bad values refused;
--    the website's details follow (and the grievance officer shows with only the address set).
-- C. The privacy notice at first login: "I agree" saves the time once per version; each person reads
--    only their own; admins and support read a customer's; nothing without a login.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid;
  v_r jsonb;
  v_at timestamptz;
  v_err text;
  v_logs integer;
begin
  if v_owner is null or v_user is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;

  -- A. The brand ---------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  v_r := public.company_details('RATION');
  if v_r->>'brand' <> 'RationMart' or v_r->>'website' <> 'https://rationmart.in' or v_r->>'support_email' <> 'support@rationmart.in'
     or v_r->>'trademark' <> 'applied' or (v_r->>'fssai_applied')::boolean is not true then
    raise exception 'A: the brand should be RationMart on rationmart.in: %', v_r;
  end if;
  if v_r->'grievance_officer'->>'email' is distinct from 'grievance@rationmart.in' then
    raise exception 'A: the grievance address should be grievance@rationmart.in: %', v_r;
  end if;
  if public.company_details() <> v_r then raise exception 'A: the default brand is RATION''s code'; end if;
  if (select order_prefix from core.brands where code = 'RATION') <> 'RT' then raise exception 'A: the order prefix stays RT'; end if;
  if exists (select 1 from core.brands where support_email like '%zrainbowpride%' or website like '%zrainbowpride%') then
    raise exception 'A: the old addresses are still there';
  end if;
  raise notice 'A. brand OK';

  -- B. The Company page --------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_company_save('{"trademark": "registered"}'::jsonb);
    raise exception 'B: a customer changed the trademark';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_logs := (select count(*) from core.company_log);
  begin
    perform public.admin_company_save('{"trademark": "granted"}'::jsonb);
    raise exception 'B: an unknown trademark state was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_TRADEMARK' then raise; end if;
  end;
  begin
    perform public.admin_company_save('{"fssai_applied": "yes"}'::jsonb);
    raise exception 'B: fssai_applied must be true or false';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;
  v_r := public.admin_company_save('{"trademark": "registered", "fssai_applied": false, "grievance_officer_name": "Asha Rao"}'::jsonb);
  if v_r->'brand'->>'trademark' <> 'registered' or (v_r->'entity'->>'fssai_applied')::boolean is not false then
    raise exception 'B: not saved: %', v_r;
  end if;
  if (select count(*) from core.company_log) <> v_logs + 1
     or (select after->'brand'->>'trademark' from core.company_log order by id desc limit 1) <> 'registered'
     or (select before->'brand'->>'trademark' from core.company_log order by id desc limit 1) <> 'applied' then
    raise exception 'B: the change should be logged with before and after';
  end if;
  v_r := public.company_details();
  if v_r->>'trademark' <> 'registered' or (v_r->>'fssai_applied')::boolean or v_r->'grievance_officer'->>'name' <> 'Asha Rao'
     or v_r->'grievance_officer'->>'email' <> 'grievance@rationmart.in' then
    raise exception 'B: the website should follow the Company page: %', v_r;
  end if;
  -- Only the address set: the officer still shows (the name is the owner's to add).
  perform public.admin_company_save('{"grievance_officer_name": ""}'::jsonb);
  v_r := public.company_details();
  if v_r->'grievance_officer' is null or v_r->'grievance_officer'->>'name' is not null then
    raise exception 'B: the grievance address alone should show: %', v_r;
  end if;
  -- Other fields are untouched by a save that does not name them.
  if (select support_email from core.brands where code = 'RATION') <> 'support@rationmart.in' then raise exception 'B: support email lost'; end if;
  raise notice 'B. Company page OK';

  -- C. The privacy notice ------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.privacy_notice_agree('2026-11-27', 'app');
    raise exception 'C: agreed without a login';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.privacy_notice_agree(text, text)', 'execute')
     or has_function_privilege('anon', 'public.my_privacy_notice()', 'execute')
     or has_function_privilege('anon', 'public.admin_privacy_notice_acks(uuid)', 'execute') then
    raise exception 'C: the notice functions need a login';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_privacy_notice() is not null then raise exception 'C: nobody has agreed yet'; end if;
  foreach v_err in array array['', 'bad version!', null] loop
    begin
      perform public.privacy_notice_agree(v_err, 'app');
      raise exception 'C: a bad version was taken: %', v_err;
    exception when raise_exception then
      if sqlerrm <> 'BAD_REQUEST' then raise; end if;
    end;
  end loop;
  begin
    perform public.privacy_notice_agree('2026-11-27', 'fax');
    raise exception 'C: an unknown place was taken';
  exception when raise_exception then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_r := public.privacy_notice_agree('2026-11-27', 'app');
  v_at := (v_r->>'agreed_at')::timestamptz;
  if v_r->>'version' <> '2026-11-27' or v_r->>'via' <> 'app' or v_at is null then raise exception 'C: not saved: %', v_r; end if;
  -- Agreeing again (the website, later) keeps the first time.
  update public.privacy_notice_acks set agreed_at = agreed_at - interval '1 day' where user_id = v_user;
  v_r := public.privacy_notice_agree('2026-11-27', 'web');
  if (v_r->>'agreed_at')::timestamptz <> v_at - interval '1 day' or v_r->>'via' <> 'app' then raise exception 'C: the first agreement should be kept: %', v_r; end if;
  if (public.my_privacy_notice())->>'version' <> '2026-11-27' then raise exception 'C: my notice wrong'; end if;
  -- A new version is a new agreement; the latest is answered.
  perform public.privacy_notice_agree('2027-01-01', 'web');
  if (public.my_privacy_notice())->>'version' <> '2027-01-01' then raise exception 'C: the latest version should be answered'; end if;
  begin
    perform public.admin_privacy_notice_acks(v_user);
    raise exception 'C: a customer read the consent list';
  exception when raise_exception then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- Someone else sees only their own (nothing).
  insert into auth.users (phone) values ('919999900131');
  v_other := (select id from public.profiles where phone = '919999900131');
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  if public.my_privacy_notice() is not null then raise exception 'C: another person''s agreement leaked'; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_r := public.admin_privacy_notice_acks(v_user);
  if jsonb_array_length(v_r) <> 2 or v_r->0->>'version' <> '2027-01-01' then raise exception 'C: admin list wrong: %', v_r; end if;
  raise notice 'C. privacy notice OK';
end $$;
rollback;
