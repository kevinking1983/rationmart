-- The AI features' settings follow the current AI plan (25 Nov 2026), not the first defaults (Nov):
--   * local model only (point 59, decided 15 Nov 2026): every feature's route is RATION's computer;
--     a paid Gemini or Claude key is an optional backup for later, added to a card by hand;
--   * the text features use qwen3.5:4b, the model the fine-tuning trains (TODO A14; its tuned
--     version, ration-assistant, replaces it on the cards when it is ready, point 98);
--   * the photo features keep gemma3:4b, which can read pictures, for the day photo reading on the
--     local model is switched on (OLLAMA_IMAGES; off for now, decided 25 Nov 2026);
--   * every mode stays as it is (all start Off): a person switches each feature on in the Business
--     Console > AI features (CLAUDE.md: AI never decides).
-- Only settings still at the first defaults change, so a card someone already set by hand keeps it.

alter table public.ai_features alter column route set default '{local}';
alter table public.ai_features alter column local_model set default 'qwen3.5:4b';

-- Text features: local only, qwen3.5:4b.
update public.ai_features
   set route = '{local}'
 where key in ('admin_assistant', 'admin_pricing', 'admin_reorder', 'ask_data', 'list_to_cart', 'packer_assistant',
               'rider_assistant', 'smart_search', 'support_reply_draft', 'support_summary', 'support_translate',
               'support_triage', 'voice_order')
   and route in ('{local,gemini}', '{gemini,local}', '{gemini}');

update public.ai_features
   set local_model = 'qwen3.5:4b'
 where key in ('admin_assistant', 'admin_pricing', 'admin_reorder', 'ask_data', 'list_to_cart', 'packer_assistant',
               'rider_assistant', 'smart_search', 'support_reply_draft', 'support_summary', 'support_translate',
               'support_triage', 'voice_order', 'photo_reading')
   and local_model in ('gemma3:4b', 'qwen3:4b');  -- Ask your data started on qwen3:4b, which the PC does not have

-- Photo features: local only too (they read photos only once OLLAMA_IMAGES is on); gemma3:4b stays.
update public.ai_features
   set route = '{local}'
 where key in ('admin_documents', 'bill_reader', 'photo_search')
   and route = '{gemini}';
