-- Runs after the migrations (0097). Every AI feature nobody has changed by hand (updated_by empty; the
-- earlier tests change some through the Console's own function) follows the current AI plan: local only,
-- qwen3.5:4b for text, gemma3:4b for photos, and nothing switched on by a migration.
\set ON_ERROR_STOP on
do $$
declare
  v text;
begin
  select string_agg(key, ', ' order by key) into v from public.ai_features where updated_by is null and route <> '{local}';
  if v is not null then raise exception 'not local only: %', v; end if;
  select string_agg(key, ', ' order by key) into v from public.ai_features
   where key in ('admin_assistant', 'admin_pricing', 'admin_reorder', 'ask_data', 'list_to_cart', 'packer_assistant',
                 'rider_assistant', 'smart_search', 'support_reply_draft', 'support_summary', 'support_translate',
                 'support_triage', 'voice_order', 'photo_reading')
     and updated_by is null and local_model <> 'qwen3.5:4b';
  if v is not null then raise exception 'text features not on qwen3.5:4b: %', v; end if;
  select string_agg(key, ', ' order by key) into v from public.ai_features
   where key in ('admin_documents', 'bill_reader', 'photo_search') and updated_by is null and local_model <> 'gemma3:4b';
  if v is not null then raise exception 'photo features not on gemma3:4b: %', v; end if;
  select string_agg(key, ', ' order by key) into v from public.ai_features where updated_by is null and mode <> 'off';
  if v is not null then raise exception 'a migration switched a feature on: %', v; end if;
  if (select count(*) from public.ai_features where updated_by is null) < 10 then raise exception 'too few untouched features to check'; end if;
end;
$$;
\echo ok ai-plan
