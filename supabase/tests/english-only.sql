-- Runs after the migrations (0096). English only on screen until the language upgrade: the AI
-- features' descriptions in the Business Console promise no other language.
\set ON_ERROR_STOP on
do $$
declare
  v_left text;
begin
  select string_agg(key, ', ' order by key) into v_left
    from public.ai_features
   where (name || ' ' || purpose || ' ' || success_measure || ' ' || fallback || ' ' || coalesce(notes, ''))
         ~* '(telugu|hindi|tamil|kannada|hinglish|tenglish|indian languages|12 languages|apps'' languages|customer''s language)';
  if v_left is not null then
    raise exception 'AI features that still mention other languages: %', v_left;
  end if;
  if (select purpose from public.ai_features where key = 'list_to_cart') not like 'Reads a typed, pasted or photographed shopping list and suggests%' then
    raise exception 'list_to_cart purpose';
  end if;
  if (select count(*) from public.ai_features) < 20 then
    raise exception 'every feature is still there';
  end if;
end;
$$;
\echo ok english-only
