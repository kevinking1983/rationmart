-- Runs after fix-console.sql (fixer "rvconsole", 0169: the review of the console build's 0165, 5 Dec
-- 2026). Each block names its review finding. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (phone) select x from unnest(array['919999916901', '919999916902']) x
 where not exists (select 1 from auth.users u where u.phone = x);
-- A delivery partner with nothing open (finding 1).
update public.profiles set role = 'rider', full_name = 'Review Rider' where phone = '919999916901';

-- ============================================================ 1: a deletion an admin filed for a delivery partner can be finished
-- Riders have no grace days (erase_after is null) and the hourly job erases only customers, so
-- SECOND_ADMIN (0165) left an only admin's request for a rider waiting for ever.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_rider uuid := (select id from public.profiles where phone = '919999916901');
  v_cust uuid := (select id from public.profiles where phone = '919999916902');
  v_id uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_id := public.admin_request_account_deletion('919999916901', 'Left the job; asked on the phone');
  if (select (kind, erase_after) is distinct from ('rider'::text, null::timestamptz) from public.account_deletions where id = v_id) then
    raise exception 'finding 1: the rider''s request is not as expected';
  end if;
  perform public.admin_erase_account_now(v_id);
  if (select (status, done_by) is distinct from ('done'::text, v_admin) from public.account_deletions where id = v_id) then
    raise exception 'finding 1: the admin who filed it could not finish the rider''s deletion';
  end if;
  -- A customer's request filed by the same admin still needs another admin (or the grace days).
  v_id := public.admin_request_account_deletion('919999916902', 'Called support');
  begin
    perform public.admin_erase_account_now(v_id);
    raise exception 'finding 1: the admin who filed a customer''s request erased it at once';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'SECOND_ADMIN' then raise; end if;
  end;
  if (select erase_after from public.account_deletions where id = v_id) is null then
    raise exception 'finding 1: the customer''s request has no grace days';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ 2: redaction keeps product text, takes out addresses and names
-- The same cases as supabase/functions/ai-assist/util_test.ts ("redact: the review's cases").
do $$
declare
  c record;
begin
  for c in select * from (values
    -- Product and brand names and ordinary text stay as they are.
    ('The product name is Fortune Rice Bran Oil', 'The product name is Fortune Rice Bran Oil'),
    ('Brand name: Tata Salt', 'Brand name: Tata Salt'),
    ('Mr Muscle', 'Mr Muscle'),
    ('Mr Muscle Kitchen Cleaner and Mrs Bector''s cookies', 'Mr Muscle Kitchen Cleaner and Mrs Bector''s cookies'),
    ('flat 50 off', 'flat 50 off'),
    ('Tomatoes 1-2/kg', 'Tomatoes 1-2/kg'),
    ('Item #3/4', 'Item #3/4'),
    ('cross 5 kg', 'cross 5 kg'),
    ('flat 10 rs off, street 5 km', 'flat 10 rs off, street 5 km'),
    -- People's names and addresses still go.
    ('Please Tell Sharma ji', 'Please Tell [name]'),
    ('Flat-302', '[address]'),
    ('#302, Sai Residency', '[address]'),
    ('Deliver to Flat 302, Sai Krupa Apartments; Mr Sharma will pay', 'Deliver to [address]; [name] will pay'),
    ('#4-5/A near Road 12', '[address] near [address]'),
    ('Lane 4 near #7-1-23/B', '[address] near [address]'),
    (E'mera naam ravi hai\nName: Sita Devi', E'mera naam [name] hai\nName: [name]'),
    ('Name: Sita Devi', 'Name: [name]'),
    -- 0165's cases still hold.
    ('My name is Ravi Kumar, H.No 8-2-293/82/A, Road No. 12, Banjara Hills 500034, call 9848022338', 'My name is [name], [address], [address], Banjara Hills [pin], call [number]'),
    ('Flat No. 302 and flat 405, plot 45, flat 20% off, Block C-12, room 4', '[address] and [address], [address], flat 20% off, [address], [address]'),
    ('Mr. Suresh Reddy and my brother Arjun will collect; Lakshmi garu, Sharma ji', '[name] and my brother [name] will collect; [name], [name]'),
    ('Amul Butter 500 g, This is Amul Butter, Dr Oetker, #12-3-45 and item #2', 'Amul Butter 500 g, This is Amul Butter, Dr Oetker, [address] and item #2'),
    ('order RT26482910365571, 3rd cross, door no 4-5, D.No 7/12, house 12', 'order RT26482910365571, 3rd cross, [address], [address], [address]')
  ) as x(said, sent) loop
    if public.ai_redact(c.said) is distinct from c.sent then
      raise exception 'finding 2: % gave %', c.said, public.ai_redact(c.said);
    end if;
  end loop;
end $$;

-- ============================================================ 4: emptying the Anthropic model box empties the model
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_ai_feature('support_reply_draft', '{"model": "review-test-model"}'::jsonb);
  -- A save without the key keeps it.
  perform public.admin_update_ai_feature('support_reply_draft', '{"notes": "kept"}'::jsonb);
  if (select model from public.ai_features where key = 'support_reply_draft') is distinct from 'review-test-model' then
    raise exception 'finding 4: a save without the model changed it';
  end if;
  -- The page sends null for an empty box; an empty text does the same.
  perform public.admin_update_ai_feature('support_reply_draft', '{"model": null}'::jsonb);
  if (select model from public.ai_features where key = 'support_reply_draft') is not null then
    raise exception 'finding 4: model null kept the old model';
  end if;
  perform public.admin_update_ai_feature('support_reply_draft', '{"model": "review-test-model"}'::jsonb);
  perform public.admin_update_ai_feature('support_reply_draft', '{"model": "  "}'::jsonb);
  if (select model from public.ai_features where key = 'support_reply_draft') is not null then
    raise exception 'finding 4: an empty model kept the old model';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ 5: a model an admin typed comes back after 0165's clearing
-- 0165 cleared every ai_features.model with the settings log off, admin-typed ones too. 0169 puts back
-- the model each feature's latest logged change set (core.ai_restore_typed_models), and logs it.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_n integer;
  v_log bigint := (select coalesce(max(id), 0) from public.admin_settings_log);
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- An admin typed a model for one feature, and typed one and then emptied it for another.
  perform public.admin_update_ai_feature('admin_assistant', '{"model": "review-typed-model"}'::jsonb);
  perform public.admin_update_ai_feature('support_triage', '{"model": "review-typed-model"}'::jsonb);
  perform public.admin_update_ai_feature('support_triage', '{"model": null}'::jsonb);
  perform set_config('request.jwt.claim.sub', '', true);
  -- What 0165 did.
  alter table public.ai_features disable trigger log_setting_change;
  update public.ai_features set model = null where model is not null;
  alter table public.ai_features enable trigger log_setting_change;
  v_n := core.ai_restore_typed_models();
  if v_n <> 1 or (select model from public.ai_features where key = 'admin_assistant') is distinct from 'review-typed-model' then
    raise exception 'finding 5: the admin''s model did not come back (% restored)', v_n;
  end if;
  if exists (select 1 from public.ai_features where model is not null and key <> 'admin_assistant') then
    raise exception 'finding 5: a model nobody typed (or one emptied since) came back';
  end if;
  if not exists (select 1 from public.admin_settings_log where id > v_log and setting = 'ai_features' and admin_id is null
                    and after->>'key' = 'admin_assistant' and after->>'model' = 'review-typed-model') then
    raise exception 'finding 5: the restore is not in the settings log';
  end if;
  -- Run again, nothing changes.
  if core.ai_restore_typed_models() <> 0 then raise exception 'finding 5: a second run restored again'; end if;
end $$;

rollback;
