-- 0169 (fixer "rvconsole", 5 Dec 2026): the review of the console build's 0165 (Console and AI).
--
-- 1. A deletion an admin filed for a delivery partner could never finish when that admin was the only
--    one: SECOND_ADMIN (0165) stopped the filer, riders get no grace days (erase_after is null) and the
--    hourly job erases only customers. The second-admin rule is now for customers only (whose request
--    still runs out after the grace days); a delivery partner's is finished by an admin, as before 0165.
-- 2. Redaction (ai_redact, the same rules as redact() in supabase/functions/ai-assist/util.ts) took out
--    product and brand names and ordinary text ("The product name is Fortune Rice Bran Oil", "Brand
--    name: Tata Salt", "Mr Muscle", "Please Tell Sharma ji"; "flat 50 off", "Tomatoes 1-2/kg", "Item
--    #3/4", "cross 5 kg") and let "Flat-302" and "#302, Sai Residency" through. Now: "name is" only as
--    "my name is", "Name:" only at the start of a line; Mr / Mrs / Ms with a following name that is not
--    a brand sold that way; ordinary capitalised words ("Please", "Tell") are not names; an amount or a
--    quantity after a number is not an address; door numbers the Hyderabad way need three parts (or #
--    and a slash); "Flat-302" and a flat or door number with its building are taken out.
-- 3. The AI features page could not empty a model: admin_update_ai_feature kept the old value for an
--    empty one (coalesce). A "model" key that is empty or null now empties it (the page sends null for
--    an empty Anthropic box); a save without the key keeps it.
-- 4. 0165 cleared every ai_features.model with the settings log off, models an admin had typed too.
--    0165 is already pushed and dropped the column's default, so the old default can no longer be read
--    from the catalogue to clear only it. Instead each feature gets back the model its latest logged
--    change set (the settings log has every admin change since 0101; no migration set a model), and
--    that is logged (as the system). A feature nobody chose a model for stays empty; no model is named
--    here.
--
-- Replaced (latest definition in brackets): public.admin_erase_account_now (0165), public.ai_redact
-- (0165), public.admin_update_ai_feature (0053).
-- New: core.ai_restore_typed_models() (no app role may run it).

-- ---------------------------------------------------------------------------------------------
-- 1. The second-admin rule for customers only
-- ---------------------------------------------------------------------------------------------
-- As 0165, with SECOND_ADMIN only for a customer's request (a delivery partner's has no grace days and
-- the hourly job never takes it, so only an admin's "Delete now" finishes it).
create or replace function public.admin_erase_account_now(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.account_deletions%rowtype;
  v_open text;
  v_summary jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into d from public.account_deletions where id = p_id;
  if not found or d.status <> 'waiting' then
    raise exception 'NOT_WAITING' using errcode = 'P0001';
  end if;
  if d.user_id = auth.uid() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- console build (0165, R23); rvconsole (0169): customers only.
  if d.kind = 'customer' and d.requested_by is distinct from d.user_id and d.requested_by = auth.uid() then
    raise exception 'SECOND_ADMIN' using errcode = 'P0001';
  end if;
  v_open := core.account_open_work(d.user_id);
  if v_open is not null then
    raise exception '%', case v_open when 'refunds' then 'OPEN_REFUNDS' when 'dues' then 'OPEN_DUES' else 'OPEN_ORDERS' end using errcode = 'P0001';
  end if;
  v_summary := core.account_deletion_run(p_id, auth.uid());
  if v_summary is null then
    raise exception 'OPEN_ORDERS' using errcode = 'P0001';
  end if;
  return v_summary;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Redaction: product text stays, addresses and names go
-- ---------------------------------------------------------------------------------------------
-- As 0165, with the address and name rules of redact() in supabase/functions/ai-assist/util.ts (the
-- same rules in the same order; \m and \M here are \b there).
create or replace function public.ai_redact(p_text text)
returns text language plpgsql immutable set search_path = public as $$
declare
  c_sep constant text := '[ -]';
  c_not_after constant text := '(?<![A-Za-z0-9])';
  v_patterns text[] := array[
    -- 1 Influx IDs: IN, the location code (letters, then up to 3 digits), YYMM, the number.
    c_not_after || 'IN' || c_sep || '*([A-Za-z]{1,8})' || c_sep || '?([0-9]{0,3})' || c_sep || '*([23][0-9](?:0[1-9]|1[0-2]))' || c_sep || '*([0-9]{1,7})(?![0-9])',
    -- 2-3 tickets, invoices, credit notes: all 9 digits grouped any way, or the year and a short number.
    c_not_after || 'RT([TIC])((?:' || c_sep || '*[0-9]){9})(?![0-9])',
    c_not_after || 'RT([TIC])' || c_sep || '*([0-9]{2})' || c_sep || '*([0-9]{1,7})(?![0-9])',
    -- 4 orders: the year and 12 digits, grouped any way.
    c_not_after || 'RT((?:' || c_sep || '*[0-9]){14})(?![0-9])',
    -- 5 purchase orders: YYMM and the number.
    c_not_after || 'PO' || c_sep || '*([0-9]{2})' || c_sep || '?(0[1-9]|1[0-2])' || c_sep || '*([0-9]{1,5})(?![0-9])'
  ];
  -- rvconsole (0169): ordinary capitalised words are not a name ("Please Tell Sharma ji").
  c_not_names constant text := 'Please|Pls|Plz|Kindly|Tell|Ask|Call|Give|Send|Bring|Deliver|Inform|Contact|Message|Hi|Hello|Hey|Dear|Thanks|Thank|Sir|Madam|Ok|Okay|The|This|That|And|Or|To|For|With|From|Is|Are|Was|Will|Can|Not|No|Yes|My|Our|Your|His|Her|Their';
  -- Brands sold as "Mr ..." or "Mrs ..." (the catalogue's Mr Muscle): not a person.
  c_title_brands constant text := 'Muscle|Clean|Bectors?';
  c_name_word constant text := '(?!(?:' || c_not_names || ')\M)[A-Z][a-z]+';
  c_name constant text := c_name_word || '(?:\s+' || c_name_word || '){0,2}';
  -- What follows a number that is an amount or a quantity, not a door or a road.
  c_not_a_door constant text := '(?![a-z0-9]|\s*%|\s*(?:off|rs|rupees|kg|kgs|g|gm|gms|grams?|l|ltrs?|litres?|liters?|ml|pcs?|pieces?|packs?|packets?|dozen|km)\M)';
  -- A building or colony after a flat or door number ("#302, Sai Residency").
  c_building constant text := 'residency|residence|apartments?|apts?|enclave|towers?|heights|homes|villas?|nagar|colony|complex|layout|society|gardens?|plaza|mansion|manor|court|estate|arcade';
  v text := regexp_replace(coalesce(p_text, ''), '[' || chr(57344) || '-' || chr(63743) || ']', '', 'g');
  v_kept text[] := '{}';
  m text[];
  i integer;
begin
  v := regexp_replace(v, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g');
  for i in 1 .. array_length(v_patterns, 1) loop
    loop
      exit when cardinality(v_kept) >= 200;
      m := regexp_match(v, v_patterns[i], 'i');
      exit when m is null;
      v_kept := v_kept || case i
        when 1 then 'IN' || upper(m[1]) || m[2] || m[3] || lpad(m[4], greatest(4, length(m[4])), '0')
        when 2 then 'RT' || upper(m[1]) || regexp_replace(m[2], '[^0-9]', '', 'g')
        when 3 then 'RT' || upper(m[1]) || m[2] || lpad(m[3], 7, '0')
        when 4 then 'RT' || regexp_replace(m[1], '[^0-9]', '', 'g')
        else 'PO' || m[1] || m[2] || lpad(m[3], 5, '0')
      end;
      -- The first match only: the same one regexp_match found.
      v := regexp_replace(v, v_patterns[i], chr(57343 + cardinality(v_kept)), 'i');
    end loop;
  end loop;
  v := regexp_replace(regexp_replace(v, '\+?\d[\d\s-]{8,}\d', '[number]', 'g'), '\m\d{6}\M', '[pin]', 'g');
  -- Street addresses. A house, flat, plot or door number with its word ("H.No 8-2-293/82", "Flat No.
  -- 302", "plot 45", "D.No 4-5").
  v := regexp_replace(v, '\m(?:h\.?\s?no|house\s?(?:no|number)|d\.?\s?no|door\s?(?:no|number)?|plot\s?(?:no|number)?|flat\s?(?:no|number|#))\.?\s*[:#-]?\s*[a-z]?-?\d[a-z0-9/-]*', '[address]', 'gi');
  -- A flat, block, room or house and its number ("flat 302", "Flat-302"; not "flat 20% off" or "flat 50 off").
  v := regexp_replace(v, '\m(?:flat|apartment|apt|block|room|house)(?:\s*-\s*|\s+)[a-z]?-?\d{1,4}[a-z]?' || c_not_a_door, '[address]', 'gi');
  -- A road, street, lane or cross number: "Road No. 12" (not "cross 5 kg").
  v := regexp_replace(v, '\m(?:road|street|lane|cross)\s*(?:no\.?|number)?\s*#?\d{1,3}[a-z]?' || c_not_a_door, '[address]', 'gi');
  -- Door numbers written the Hyderabad way, with # first ("#12-3-45", "#4-5/A"; not "#3/4"), then
  -- without: "8-2-293/82/A" (three parts and a slash: not "1-2/kg").
  v := regexp_replace(v, '#\s?\d{1,2}-\d{1,3}(?:-\d{1,4}(?:/[a-z0-9]+)*|(?:/[a-z0-9]+)+)', '[address]', 'gi');
  v := regexp_replace(v, '(?<![a-z0-9/-])\d{1,2}-\d{1,3}-\d{1,4}(?:/[a-z0-9]+)+', '[address]', 'gi');
  -- A flat or door number and its building: "#302, Sai Residency", "Flat 302, Sai Krupa Apartments".
  v := regexp_replace(v, '(?:#\s?\d{1,4}[a-z]?|\[address\])\s*,?\s*(?:[a-z]+\s+){0,2}(?:' || c_building || ')\M', '[address]', 'gi');
  -- People's names where the words say so (case matters: a name starts with a capital).
  v := regexp_replace(v, '\m(?:Mr|Mrs|Ms|Smt|MR|MRS|MS|SMT)\.?\s+(?!(?:' || c_title_brands || ')\M)' || c_name, '[name]', 'g');
  -- "my name is", "mera naam"; "Name:" only at the start of a line (not "Brand name: Tata Salt").
  v := regexp_replace(v, '\m([Mm]y name is|[Mm]era naam)\s+(?:' || c_name || '|[a-z]+)', '\1 [name]', 'g');
  v := regexp_replace(v, '(^|\n)([ \t]*[Nn]ame[ \t]*:)[ \t]*(?:' || c_name || '|[a-z]+)', '\1\2 [name]', 'g');
  v := regexp_replace(v, '\m([Mm]y|[Oo]ur)\s+(husband|wife|son|daughter|brother|sister|mother|father|mom|mum|dad|friend|neighbour|neighbor|maid|driver|uncle|aunt|cousin|colleague|tenant|landlord)\s+' || c_name,
                      '\1 \2 [name]', 'g');
  v := regexp_replace(v, '\m' || c_name || '\s+(?:garu|ji|Garu|Ji)\M', '[name]', 'g');
  for i in 1 .. coalesce(cardinality(v_kept), 0) loop
    v := replace(v, chr(57343 + i), v_kept[i]);
  end loop;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The AI features page can empty a model
-- ---------------------------------------------------------------------------------------------
-- As 0053, with "model" as owner and notes already were: when the key is there, empty or null empties it.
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
  if p_patch ? 'daily_allowance' and nullif(p_patch->>'daily_allowance', '') is not null
     and (p_patch->>'daily_allowance' !~ '^\d+$' or (p_patch->>'daily_allowance')::numeric not between 1 and 5000) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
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
    -- rvconsole (0169): empty (the page sends null) means no model: Anthropic is skipped.
    model = case when p_patch ? 'model' then nullif(trim(p_patch->>'model'), '') else model end,
    daily_allowance = case when p_patch ? 'daily_allowance' then nullif(p_patch->>'daily_allowance', '')::integer else daily_allowance end,
    updated_by = auth.uid()
   where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The models admins typed come back
-- ---------------------------------------------------------------------------------------------
-- Each empty feature gets the model its latest logged model change set (an admin's, from the
-- settings log). One emptied since stays empty; one never chosen stays empty. The update is logged
-- (the trigger is on). Returns how many came back; a second run finds nothing to do.
create or replace function core.ai_restore_typed_models()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  with last_set as (
    select distinct on (l.after->>'key') l.after->>'key' as key, nullif(trim(l.after->>'model'), '') as model
      from public.admin_settings_log l
     where l.setting = 'ai_features' and l.after ? 'model' and l.after ? 'key'
     order by l.after->>'key', l.id desc)
  update public.ai_features f set model = s.model
    from last_set s
   where s.key = f.key and f.model is null and s.model is not null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function core.ai_restore_typed_models() from public, anon, authenticated, service_role;

do $$ begin perform core.ai_restore_typed_models(); end $$;
