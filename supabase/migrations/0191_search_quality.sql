-- 0191: search measured, and AI words for searches that find nothing (next-level review point 148, owner 6 Dec 2026:
-- "yes, your suggestion"). Built on what exists, no second system:
--   * the apps' events (0035 analytics_events, written by log_events): every add to cart now carries where it came
--     from in its payload ({ "source": { "from": "search", "query", "position" } | "home" + place | "mira" | "dish" |
--     "list" }), sent by the app and the website (stores/cart.ts). log_events already keeps a small payload object as
--     it is, so it is not replaced; the report below reads only the known sources and counts anything else as other.
--   * no-result searches (event 'search' with results 0, as Reports > Unmet demand reads them);
--   * Customer words (search_words, 0041; Console > Admin > Words, plan and freshness).
--
-- 1. Reports > Search quality (admins; no AI): of the period's searches, the share that found nothing (and found
--    only out-of-stock items), the share typed again (the same visit searched other words within 2 minutes without
--    adding anything from the first), the share that led to an add from the results, the adds by where they came
--    from, the search adds by their position in the results, and the top no-result searches. public.admin_search_quality.
--    It counts searches and adds to cart, not orders or money, so Console 2's real-figures filter does not apply.
-- 2. Customer words get the person's own function, public.admin_save_word (the Words card now saves through it), and
--    every change to search_words is written to the settings log under the person (setting customer_words), so a
--    word an admin adds by hand or by accepting an AI suggestion is logged under that admin.
-- 3. AI words (ai_features 'search_words', Off like every AI feature). Once every N days (search_word_settings, a
--    Settings card; 7 to start), at night, the AI suggests a customer word for each of the top no-result searches:
--    method customer_word_v1, which runs in RATION's database (no outside provider, no cost): the closest customer
--    word already known ("kandi papu" is close to "kandi pappu", which means toor dal) or catalogue word ("tomoto" is
--    close to "tomato"), by letter-trigram likeness or sounding the same, kept only when that word finds items. Personal details are taken
--    out of the searches before the AI reads them (public.ai_redact, the AI features' rule: numbers, emails,
--    addresses, pin codes, names), and a search that is only personal details is dropped.
--    The AI part runs as the database role ai_service (0040): the job switches to it, and as ai_service it can only
--    read its inputs (ai_search_word_inputs) and work out its suggestions (ai_search_words_make), both read-only, as
--    the AI role's rule has it (supabase/tests/admin-assistant.sql: read-only functions only). The job then switches
--    back to its own login and writes them as recommendations (ai_search_word_record, which writes ai_recommendations
--    and nothing else, cleans each search again and skips one already waiting; the AI role cannot run it). Each suggestion is one recommendation (which service and version, why, the
--    search's counts), shown in Console > Words, plan and freshness marked AI with Accept / Edit / Reject. Accept and
--    Edit go through admin_save_word, the same function a person uses, as the admin (settings log), and then ai_decide
--    records the decision under the admin. Nothing is added by the AI itself.
--    The job: pg_cron 'ration-search-words' every night at 02:57 India time; it does nothing while the feature is Off
--    or before N days have passed since its last run (a fixed schedule: allowed automation).
--
-- New: tables search_word_settings, search_word_runs; functions admin_search_quality, admin_save_word,
-- admin_search_word_suggestions, admin_search_word_decide, admin_search_word_settings, admin_set_search_word_settings,
-- ai_search_word_inputs, ai_search_word_record, ai_search_words_make, run_search_words, schedule_search_words_job,
-- core.search_word_clean, core.search_word_skeleton, core.search_word_candidates. A row in ai_features. Triggers log_setting_change on
-- search_words and search_word_settings.
-- Replaced: core.setup_jobs (from 0178, with the new job added) and core.setup_switches (from 0178, with Customer words'
-- show_as_name marked not a feature). Nothing else existing is replaced or altered.
-- As in 0062, nothing here runs without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Reports > Search quality (no AI)
-- ---------------------------------------------------------------------------------------------
-- p_section: 'customer' (10-minute and 2-day; searches before the sections were recorded count here) or 'b2b'.
-- B2B is kept apart from the customer sections (owner, 6 Dec 2026).
create or replace function public.admin_search_quality(p_days integer default 7, p_store_id uuid default null, p_section text default 'customer')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90));
  v_b2b boolean := p_section = 'b2b';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(p_section, '') not in ('customer', 'b2b') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return (
    with ev as (
      select e.* from public.analytics_events e
       where e.event in ('search', 'add_to_cart') and e.created_at >= v_from
         and (p_store_id is null or e.store_id = p_store_id)
         and (case when v_b2b then e.section = 'b2b' else coalesce(e.section, 'ten_min') <> 'b2b' end)
    ),
    s as (
      select e.id, e.session_id, e.created_at, e.query, e.results, e.available,
             lead(e.query) over w as next_query, lead(e.created_at) over w as next_at
        from ev e where e.event = 'search' and e.query is not null
      window w as (partition by e.session_id order by e.created_at, e.id)
    ),
    a as (
      select e.session_id, e.created_at,
             case when e.payload->'source'->>'from' in ('search', 'home', 'mira', 'dish', 'list') then e.payload->'source'->>'from' else 'other' end as source,
             case when e.payload->'source'->>'from' = 'search' then lower(btrim(e.payload->'source'->>'query')) end as query,
             case when e.payload->'source'->>'position' ~ '^\d{1,4}$' then (e.payload->'source'->>'position')::int end as position,
             case when e.payload->'source'->>'from' = 'home' then left(e.payload->'source'->>'place', 40) end as place
        from ev e where e.event = 'add_to_cart'
    ),
    -- Typed again: the same visit's next search came within 2 minutes, with other words, and nothing was added
    -- from this one in between.
    again as (
      select s.* from s
       where s.next_query is not null and s.next_query <> s.query and s.next_at <= s.created_at + interval '2 minutes'
         and not exists (select 1 from a where a.session_id = s.session_id and a.created_at >= s.created_at and a.created_at <= s.next_at
                                              and a.source = 'search' and a.query = s.query)
    ),
    -- Led to an add: an add from these results (same words) in the same visit within 30 minutes.
    led as (
      select s.id from s
       where s.results > 0 and exists (select 1 from a where a.session_id = s.session_id and a.source = 'search' and a.query = s.query
                                                         and a.created_at >= s.created_at and a.created_at <= s.created_at + interval '30 minutes')
    ),
    totals as (
      select count(*) as searches, count(*) filter (where results = 0) as nothing,
             count(*) filter (where results > 0 and available = 0) as out_only, count(*) filter (where results > 0) as found
        from s
    )
    select jsonb_build_object(
      'days', least(greatest(coalesce(p_days, 7), 1), 90), 'section', p_section,
      'searches', t.searches,
      'nothing', t.nothing, 'nothing_pct', case when t.searches > 0 then round(100.0 * t.nothing / t.searches, 1) end,
      'out_only', t.out_only, 'out_only_pct', case when t.searches > 0 then round(100.0 * t.out_only / t.searches, 1) end,
      'typed_again', (select count(*) from again),
      'typed_again_pct', case when t.searches > 0 then round(100.0 * (select count(*) from again) / t.searches, 1) end,
      'led_to_add', (select count(*) from led),
      'led_to_add_pct', case when t.found > 0 then round(100.0 * (select count(*) from led) / t.found, 1) end,
      'adds', (select count(*) from a),
      'adds_by_source', (select jsonb_build_object(
                           'search', count(*) filter (where source = 'search'), 'home', count(*) filter (where source = 'home'),
                           'mira', count(*) filter (where source = 'mira'), 'dish', count(*) filter (where source = 'dish'),
                           'list', count(*) filter (where source = 'list'), 'other', count(*) filter (where source = 'other')) from a),
      'adds_by_position', (select coalesce(jsonb_agg(jsonb_build_object('position', x.label, 'adds', x.n) order by x.ord), '[]'::jsonb)
                             from (select b.ord, b.label, count(a.position) as n
                                     from (values (1, '1', 1, 1), (2, '2', 2, 2), (3, '3', 3, 3), (4, '4 to 5', 4, 5), (5, '6 to 10', 6, 10),
                                                  (6, '11 to 20', 11, 20), (7, '21 and after', 21, 100000)) b (ord, label, lo, hi)
                                     left join a on a.source = 'search' and a.position between b.lo and b.hi
                                    group by b.ord, b.label) x),
      'home_places', (select coalesce(jsonb_agg(jsonb_build_object('place', x.place, 'adds', x.n) order by x.n desc, x.place), '[]'::jsonb)
                        from (select coalesce(place, 'unnamed') as place, count(*) as n from a where source = 'home' group by 1 order by 2 desc, 1 limit 12) x),
      'top_nothing', (select coalesce(jsonb_agg(jsonb_build_object('query', x.query, 'times', x.n, 'visits', x.v) order by x.n desc, x.query), '[]'::jsonb)
                        from (select query, count(*) as n, count(distinct session_id) as v from s where results = 0 group by 1 order by 2 desc, 1 limit 15) x),
      'top_again', (select coalesce(jsonb_agg(jsonb_build_object('from', x.query, 'to', x.next_query, 'times', x.n) order by x.n desc, x.query, x.next_query), '[]'::jsonb)
                      from (select query, next_query, count(*) as n from again group by 1, 2 order by 3 desc, 1, 2 limit 15) x),
      'word_suggestions_waiting', (select count(*) from public.ai_recommendations r where r.feature = 'search_words' and r.status = 'pending'))
      from totals t
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Customer words: the person's own function, and every change in the settings log
-- ---------------------------------------------------------------------------------------------
-- Adds a customer word, or changes one (p_id). The Words card and Accept / Edit on an AI suggestion both use it,
-- so a word is always added the same way, by an admin, logged under that admin (the trigger below).
create or replace function public.admin_save_word(p_term text, p_lang text, p_means text, p_show_as_name boolean default false, p_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_term text := btrim(regexp_replace(coalesce(p_term, ''), '\s+', ' ', 'g'));
  v_means text := lower(btrim(regexp_replace(coalesce(p_means, ''), '\s+', ' ', 'g')));
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_term) not between 2 and 60 or length(v_means) not between 2 and 60 or coalesce(p_lang, '') not in ('te', 'hi', 'en') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.search_words w where lower(w.term) = lower(v_term) and w.lang = p_lang and (p_id is null or w.id <> p_id)) then
    raise exception 'WORD_EXISTS' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.search_words (term, lang, means, show_as_name) values (v_term, p_lang, v_means, coalesce(p_show_as_name, false))
    returning id into v_id;
  else
    update public.search_words set term = v_term, lang = p_lang, means = v_means, show_as_name = coalesce(p_show_as_name, false)
     where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return v_id;
end;
$$;

create trigger log_setting_change after insert or update or delete on public.search_words
  for each row execute function core.log_setting_change('customer_words', 'term');

-- ---------------------------------------------------------------------------------------------
-- 3. AI words for searches that find nothing
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, notes) values
  ('search_words', 'Words for searches that find nothing',
   'Once a week (adjustable in Settings), for each of the top searches that found nothing, suggests a customer word: the closest word customers already use, or the closest catalogue word, when it finds items. Personal details are taken out of the searches first. An admin accepts, edits or rejects each one in Words, plan and freshness; Accept adds the word through the same function a person uses, under that admin.',
   'Share of suggestions accepted or edited; fewer searches that find nothing (Reports > Search quality).',
   'Admins read the no-result searches on Reports > Search quality or Unmet demand and add words themselves.', 0, '{local}',
   'Runs in RATION''s database (method customer_word_v1): no outside provider, no cost. Made at night once every N days (Settings) while not Off, as the AI role, which can only read its inputs and work out its suggestions; the job records them for an admin to decide.')
on conflict (key) do nothing;

create table public.search_word_settings (
  id boolean primary key default true check (id),
  every_days integer not null default 7 check (every_days between 1 and 60),         -- how often the AI suggests words
  look_back_days integer not null default 28 check (look_back_days between 7 and 180), -- searches counted over
  top_searches integer not null default 20 check (top_searches between 1 and 100),   -- how many no-result searches
  min_searches integer not null default 3 check (min_searches between 1 and 1000),   -- a search counts from this many times
  min_closeness integer not null default 40 check (min_closeness between 10 and 95), -- % alike, below it no word is suggested
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.search_word_settings default values;
alter table public.search_word_settings enable row level security;
create policy "search_word_settings admin read" on public.search_word_settings for select using (public.is_admin());
create trigger log_setting_change after update on public.search_word_settings
  for each row execute function core.log_setting_change('search_word_ai');

-- When the job last made suggestions (its "once every N days").
create table public.search_word_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now()
);
alter table public.search_word_runs enable row level security;
create policy "search_word_runs admin read" on public.search_word_runs for select using (public.is_admin());

-- A search as the AI may read it: lower case, personal details taken out (ai_redact, the AI features' rule) and their
-- marks dropped, spaces tidied. Null when nothing of the shopping words is left.
create or replace function core.search_word_clean(p_query text)
returns text language sql immutable set search_path = public as $$
  select case when length(x) between 2 and 60 then x end
    from (select btrim(regexp_replace(regexp_replace(public.ai_redact(lower(coalesce(p_query, ''))), '\[(number|email|address|pin|name)\]', ' ', 'g'), '\s+', ' ', 'g')) as x) c;
$$;

-- A word's consonants as said (Indian words are spelt many ways in English letters): "h" after a consonant dropped
-- (th, bh, dh), vowels dropped, letters said twice once, spaces dropped. "panner" and "paneer" are both pnr,
-- "tomoto" and "tomato" both tmt, "kandi papu" and "kandi pappu" both kndp.
create or replace function core.search_word_skeleton(p_word text)
returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(p_word, '')), '([bcdfgjklmnpqrstvwxz])h', '\1', 'g'),
                                                      '[^a-z]', '', 'g'), '[aeiouy]', '', 'g'), '(.)\1+', '\1', 'g');
$$;

-- The closest words for a search: customer words already known (with what they mean) and catalogue words (the
-- words of active products' names, the categories and what customer words mean), by letter-trigram likeness
-- (pg_trgm; a longer word inside a search of several words counts too), or 70 to 95 % when they sound the same (the same
-- consonants, 3 or more), each kept only when what it means finds active items. Best first, one per meaning.
create or replace function core.search_word_candidates(p_query text, p_limit integer default 3)
returns jsonb language sql stable set search_path = public as $$
  with vocab as (
    select lower(w.term) as word, lower(w.means) as means, w.lang, 'customer_word' as via from public.search_words w
    union
    select x.word, x.word, null, 'catalogue'
      from (select regexp_split_to_table(lower(p.name), '[^a-z]+') as word from public.products p where p.is_active
            union select lower(c.name) from public.categories c
            union select lower(w.means) from public.search_words w) x
     where length(x.word) >= 3
  ),
  q as (select core.search_word_skeleton(p_query) as sk),
  scored as (
    select v.*, greatest(extensions.similarity(p_query, v.word),
                         case when length(v.word) >= 4 and p_query like '% %' then 0.9 * extensions.word_similarity(v.word, p_query) else 0 end,
                         -- Sounds the same (the same consonants): 70%, more the more letters they share, so "mccaen" is
                         -- "mccain" before "machine".
                         case when length(q.sk) >= 3 and core.search_word_skeleton(v.word) = q.sk
                              then 0.7 + 0.25 * extensions.similarity(p_query, v.word) else 0 end) as sim
      from vocab v cross join q
  ),
  best as (
    select distinct on (s.means) s.* from scored s
     where s.sim >= 0.15 and s.word <> p_query
     order by s.means, s.sim desc, (s.via = 'customer_word') desc
  ),
  found as (
    select b.*, (select count(*) from public.products p
                  where p.is_active and (p.name ilike '%' || b.means || '%' or p.search_text @@ plainto_tsquery('simple', b.means))) as finds
      from (select * from best order by sim desc, (via = 'customer_word') desc, means limit 12) b
  )
  select coalesce(jsonb_agg(jsonb_build_object('word', f.word, 'means', f.means, 'lang', f.lang, 'via', f.via,
                                               'closeness', round(100 * f.sim)::int, 'finds', f.finds)
                            order by f.sim desc, (f.via = 'customer_word') desc, f.finds desc, f.means), '[]'::jsonb)
    from (select * from found where finds > 0 order by sim desc, (via = 'customer_word') desc, finds desc, means limit greatest(1, least(coalesce(p_limit, 3), 10))) f;
$$;

-- The AI's inputs (read-only): the top no-result searches of the customer sections in the period, cleaned of
-- personal details, those already a customer word left out, each with its closest words. For the AI role only
-- (and the database's own job); a request through the API must carry the AI functions' key (0160).
create or replace function public.ai_search_word_inputs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.search_word_settings;
begin
  if not core.ai_recorder_ok() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not coalesce((select f.mode <> 'off' from public.ai_features f where f.key = 'search_words'), false) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  select * into s from public.search_word_settings;
  return jsonb_build_object(
    'days', s.look_back_days, 'min_closeness', s.min_closeness,
    'searches', coalesce((
      with raw as (
        select core.search_word_clean(e.query) as q, e.session_id
          from public.analytics_events e
         where e.event = 'search' and e.results = 0 and e.created_at > now() - make_interval(days => s.look_back_days)
           and coalesce(e.section, 'ten_min') <> 'b2b'
      ),
      top as (
        select r.q, count(*) as n, count(distinct r.session_id) as visits
          from raw r
         where r.q is not null and not exists (select 1 from public.search_words w where lower(w.term) = r.q)
           -- The catalogue has it by these very words (not stocked or not listed there): a buying matter, not a word.
           and not exists (select 1 from public.products p where p.is_active and p.name ilike '%' || r.q || '%')
         group by r.q having count(*) >= s.min_searches
         order by count(*) desc, r.q limit s.top_searches
      )
      select jsonb_agg(jsonb_build_object('query', t.q, 'searches', t.n, 'visits', t.visits, 'candidates', core.search_word_candidates(t.q, 3))
                       order by t.n desc, t.q)
        from top t), '[]'::jsonb));
end;
$$;

-- The AI records its suggestions, and nothing else: one recommendation per search (feature search_words, subject the
-- cleaned search), waiting for an admin. A search with a suggestion already waiting, one rejected in the last 90
-- days, or one that is a customer word by now is skipped. Returns how many were recorded.
create or replace function public.ai_search_word_record(p_items jsonb, p_service_version text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  x jsonb;
  v_q text;
  v_word jsonb;
  v_n integer := 0;
begin
  if not core.ai_recorder_ok() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not coalesce((select f.mode <> 'off' from public.ai_features f where f.key = 'search_words'), false) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for x in select value from jsonb_array_elements(p_items) limit 100 loop
    -- Cleaned again here: whatever the caller sends, no personal detail is stored.
    v_q := core.search_word_clean(x->>'query');
    continue when v_q is null;
    continue when exists (select 1 from public.search_words w where lower(w.term) = v_q);
    continue when exists (select 1 from public.ai_recommendations r where r.feature = 'search_words' and r.subject_id = v_q
                                                                    and (r.status = 'pending' or (r.status = 'rejected' and r.decided_at > now() - interval '90 days')));
    v_word := case when jsonb_typeof(x->'word') = 'object' and x->'word'->>'lang' in ('te', 'hi', 'en')
                         and length(btrim(coalesce(x->'word'->>'means', ''))) between 2 and 60
                    then jsonb_build_object('term', v_q, 'lang', x->'word'->>'lang', 'means', lower(btrim(x->'word'->>'means')), 'show_as_name', false) end;
    insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, provider, status)
    values ('search_words', 'search_word', v_q, null,
            jsonb_build_object('query', v_q,
                               'searches', case when x->>'searches' ~ '^\d{1,7}$' then (x->>'searches')::int end,
                               'visits', case when x->>'visits' ~ '^\d{1,7}$' then (x->>'visits')::int end,
                               'days', case when x->>'days' ~ '^\d{1,3}$' then (x->>'days')::int end),
            jsonb_build_object('word', v_word, 'why', left(coalesce(x->>'why', ''), 600),
                               'closeness', case when x->>'closeness' ~ '^\d{1,3}$' then (x->>'closeness')::int end,
                               'finds', case when x->>'finds' ~ '^\d{1,7}$' then (x->>'finds')::int end,
                               'via', case when x->>'via' in ('customer_word', 'catalogue') then x->>'via' end,
                               'like', case when x->'like' is not null then left(x->>'like', 60) end),
            null, left(coalesce(p_service_version, 'unknown'), 60), 'local', 'pending');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- The AI itself (method customer_word_v1). It runs as the caller: the job switches to the AI role first, so here
-- it can only read its inputs and record its suggestions.
create or replace function public.ai_search_words_make()
returns jsonb language plpgsql stable set search_path = public as $$
declare
  v jsonb := public.ai_search_word_inputs();
  x jsonb;
  c jsonb;
  v_items jsonb := '[]'::jsonb;
  v_lang text;
  v_head text;
  v_why text;
  v_min integer := (v->>'min_closeness')::int;
  c_lang constant jsonb := '{"te": "Telugu", "hi": "Hindi", "en": "English"}';
begin
  for x in select value from jsonb_array_elements(v->'searches') loop
    c := x->'candidates'->0;
    v_head := format('Searched %s times in %s visits in the last %s days, finding nothing.', x->>'searches', x->>'visits', v->>'days');
    if c is not null and (c->>'closeness')::int >= v_min then
      v_lang := coalesce(c->>'lang', case when x->>'query' ~ '[ఀ-౿]' then 'te' when x->>'query' ~ '[ऀ-ॿ]' then 'hi' else 'en' end);
      v_why := v_head || ' ' || case when c->>'via' = 'customer_word'
        then format('It is close to the customer word "%s" (%s), which means %s: %s%% alike. "%s" finds %s items.',
                    c->>'word', c_lang->>(c->>'lang'), c->>'means', c->>'closeness', c->>'means', c->>'finds')
        else format('It is close to "%s" in the catalogue: %s%% alike. "%s" finds %s items.', c->>'word', c->>'closeness', c->>'means', c->>'finds') end;
      v_items := v_items || jsonb_build_object('query', x->>'query', 'searches', x->'searches', 'visits', x->'visits', 'days', v->'days',
                                               'word', jsonb_build_object('lang', v_lang, 'means', c->>'means'),
                                               'why', v_why, 'closeness', c->'closeness', 'finds', c->'finds', 'via', c->>'via', 'like', c->>'word');
    else
      v_why := v_head || ' ' || case when c is null then 'No customer word or catalogue word is close to it.'
        else format('No word is close enough: the closest, "%s", is %s%% alike.', c->>'word', c->>'closeness') end
        || ' Use Edit to write the word it means, or Reject.';
      v_items := v_items || jsonb_build_object('query', x->>'query', 'searches', x->'searches', 'visits', x->'visits', 'days', v->'days',
                                               'word', null, 'why', v_why, 'closeness', c->'closeness', 'like', c->>'word');
    end if;
  end loop;
  return v_items;
end;
$$;

-- The nightly job (a fixed schedule: allowed automation). Off: nothing. Not yet N days since the last run: nothing
-- (an hour's slack, so a run every 7 nights never slips a night). Otherwise it notes the run, switches to the AI role
-- for the AI's part (reading its inputs, working out its suggestions), switches back and records them as
-- recommendations. The role is set for this function only (its "set role" clause: it starts as
-- the database login that runs it, and that comes back when it returns, so nothing after it runs as the AI).
-- Deliberately not security definer: a function that runs with its owner's rights cannot switch roles. Only the
-- database's own sessions may run it (the timetable and the tests); p_force runs it even when not due.
create or replace function public.run_search_words(p_force boolean default false)
returns jsonb language plpgsql set search_path = public set role = 'none' as $$
declare
  s public.search_word_settings;
  v_last timestamptz;
  v_items jsonb;
  v_n integer;
begin
  if not coalesce((select f.mode <> 'off' from public.ai_features f where f.key = 'search_words'), false) then
    return jsonb_build_object('off', true);
  end if;
  select * into s from public.search_word_settings;
  select max(ran_at) into v_last from public.search_word_runs;
  if not coalesce(p_force, false) and v_last is not null and v_last > now() - make_interval(days => s.every_days) + interval '1 hour' then
    return jsonb_build_object('due', false, 'last_run', v_last);
  end if;
  insert into public.search_word_runs default values;
  -- The AI part as the AI role: it reads its inputs and hands back its suggestions, nothing more.
  perform set_config('role', 'ai_service', true);
  v_items := public.ai_search_words_make();
  -- Back to the job's own login, which writes them as recommendations (the AI role cannot run the recorder).
  perform set_config('role', 'none', true);
  v_n := public.ai_search_word_record(v_items, 'customer_word_v1');
  return jsonb_build_object('due', true, 'made', v_n);
end;
$$;

-- The job switches to the AI role: the database's own login must be allowed to (it only ever narrows what it may do).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') and exists (select 1 from pg_roles where rolname = 'postgres')
     and not pg_has_role('postgres', 'ai_service', 'MEMBER') then
    begin
      execute 'grant ai_service to postgres';
    exception when others then
      raise notice 'search words: postgres could not be given the AI role (%); the job runs as the superuser that schedules it', sqlerrm;
    end;
  end if;
end $$;

create or replace function public.schedule_search_words_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-search-words', '27 21 * * *', 'select public.run_search_words()');  -- 02:57 India time
  return 'scheduled';
end;
$$;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-search-words', '27 21 * * *', 'select public.run_search_words()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Admins: the suggestions, the decision, the settings
-- ---------------------------------------------------------------------------------------------
-- The suggestions waiting, and the last 30 days' decisions, with the settings and the last run.
create or replace function public.admin_search_word_suggestions()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'mode', (select mode from public.ai_features where key = 'search_words'),
    'every_days', (select every_days from public.search_word_settings),
    'last_run', (select max(ran_at) from public.search_word_runs),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'created_at', r.created_at, 'query', r.input_summary->>'query',
                                                               'searches', r.input_summary->'searches', 'visits', r.input_summary->'visits',
                                                               'days', r.input_summary->'days', 'word', r.output->'word', 'why', r.output->>'why',
                                                               'service_version', r.service_version)
                                            order by (r.input_summary->>'searches')::int desc nulls last, r.created_at)
                           from public.ai_recommendations r where r.feature = 'search_words' and r.status = 'pending'), '[]'::jsonb),
    'decided', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'query', r.input_summary->>'query', 'status', r.status,
                                                               'word', coalesce(r.applied, r.output->'word'), 'decided_at', r.decided_at,
                                                               'decided_by', p.full_name, 'note', r.decision_note)
                                            order by r.decided_at desc)
                           from public.ai_recommendations r left join public.profiles p on p.id = r.decided_by
                          where r.feature = 'search_words' and r.status in ('accepted', 'edited', 'rejected') and r.decided_at > now() - interval '30 days'), '[]'::jsonb));
end;
$$;

-- An admin decides on one suggestion. accept: the AI's word as it is; edit: the admin's word (p_word: term, lang,
-- means, show_as_name); reject. Accept and Edit add the word through admin_save_word, as this admin, then record the
-- decision (ai_decide, under this admin) with the word added.
create or replace function public.admin_search_word_decide(p_id uuid, p_action text, p_word jsonb default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.ai_recommendations;
  w jsonb;
  v_word_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into r from public.ai_recommendations where id = p_id and feature = 'search_words' for update;
  if r.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_action = 'reject' then
    perform public.ai_decide(p_id, 'rejected', p_note);
    return jsonb_build_object('status', 'rejected');
  end if;
  if p_action = 'accept' then
    w := r.output->'word';
    if jsonb_typeof(w) is distinct from 'object' then
      raise exception 'NO_SUGGESTION' using errcode = 'P0001';  -- nothing to accept: Edit or Reject
    end if;
  elsif p_action = 'edit' and jsonb_typeof(p_word) = 'object' then
    w := jsonb_build_object('term', coalesce(nullif(btrim(p_word->>'term'), ''), r.input_summary->>'query'), 'lang', p_word->>'lang',
                            'means', p_word->>'means', 'show_as_name', coalesce((p_word->>'show_as_name')::boolean, false));
  else
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_word_id := public.admin_save_word(w->>'term', w->>'lang', w->>'means', coalesce((w->>'show_as_name')::boolean, false));
  w := (select jsonb_build_object('search_word_id', x.id, 'term', x.term, 'lang', x.lang, 'means', x.means, 'show_as_name', x.show_as_name)
          from public.search_words x where x.id = v_word_id);
  -- The AI's word as it was (an Edit that changed nothing is an Accept): accepted; any change: edited.
  perform public.ai_decide(p_id, case when lower(w->>'term') = lower(r.output->'word'->>'term') and w->>'lang' = r.output->'word'->>'lang'
                                           and w->>'means' = r.output->'word'->>'means' then 'accepted' else 'edited' end, p_note, w);
  return jsonb_build_object('status', (select status from public.ai_recommendations where id = p_id), 'word', w);
end;
$$;

create or replace function public.admin_search_word_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' || jsonb_build_object('mode', (select mode from public.ai_features where key = 'search_words'),
                                                           'last_run', (select max(ran_at) from public.search_word_runs))
            from public.search_word_settings s);
end;
$$;

create or replace function public.admin_set_search_word_settings(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object'
     or exists (select 1 from jsonb_each(p_patch) k
                 where k.key not in ('every_days', 'look_back_days', 'top_searches', 'min_searches', 'min_closeness') or k.value::text !~ '^\d{1,4}$') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    update public.search_word_settings set
      every_days = coalesce((p_patch->>'every_days')::int, every_days),
      look_back_days = coalesce((p_patch->>'look_back_days')::int, look_back_days),
      top_searches = coalesce((p_patch->>'top_searches')::int, top_searches),
      min_searches = coalesce((p_patch->>'min_searches')::int, min_searches),
      min_closeness = coalesce((p_patch->>'min_closeness')::int, min_closeness),
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end;
  return public.admin_search_word_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4b. "Built, waiting for you" (0178) checks every true/false column of a table that writes the settings log: Customer
-- words now do (show_as_name, one word's choice, not a feature). As 0178, with that row added.
-- ---------------------------------------------------------------------------------------------
create or replace function core.setup_switches()
returns table (key text, table_name text, column_name text, feature boolean, label text, does text, href text)
language sql immutable as $$
  select x.table_name || '.' || x.column_name, x.table_name, x.column_name, x.feature, x.label, x.does, x.href
    from (values
      -- Ready features: listed on the card while Off.
      ('b2b_auto_price_settings', 'enabled', true, 'Automatic B2B prices',
       'Sets the wholesale shops'' loose staples and vegetables from the government''s mandi and retail prices every hour; a move over 30 % waits for you.',
       '/settings#b2b-auto-prices'),
      ('busy_rules', 'is_on', true, 'When riders are busy',
       'Stretches the 10-minute promise, or pauses new 10-minute orders, when a store has too many open orders per rider online.',
       '/riders/rules'),
      -- sources build (0190, point 152): built and kept Off; turning it on is the owner's To-do (review, S).
      ('welcome_rules', 'per_home_on', true, 'One welcome offer per home',
       'Refuses the welcome coupon and the referral reward to a second account at the same home (the same map spot and flat), with a list of refusals an admin may allow.',
       '/settings#welcome-per-home'),
      ('notify_settings', 'is_on', true, 'Reminders to customers',
       'Sends each customer a reminder when an item they buy often is due again (the reminders'' sender).',
       '/notifications'),
      ('reviewer_login_settings', 'is_on', true, 'Reviewer logins and the demo store',
       'Lets the app stores'' reviewers log in with a fixed code and order from the demo store.',
       '/settings#reviewer-logins'),
      ('wallet_settings', 'is_on', true, 'Wallet',
       'Customers see and spend their RATION wallet; refunds can go to it.',
       '/settings#wallet'),
      ('app_download_settings', 'is_on', true, 'Get the app on the website',
       'Shows a "Get the app" button and a weekly popup on the website, with the link to the customer app.',
       '/settings#app-download'),
      ('ordering_settings', 'customer_ordering_open', true, 'Customers can order',
       'Opens ordering to customers in the app and on the website (the owner''s switch).',
       '/settings#owner'),
      ('payment_settings', 'online_on', true, 'Pay online',
       'Customers pay online (UPI, cards, net banking) at checkout.',
       '/settings#payment-options'),
      ('payment_settings', 'cod_on', true, 'Pay on delivery',
       'Customers pay the rider in cash or UPI at the door.',
       '/settings#payment-options'),
      ('standing_settings', 'is_on', true, 'Standing orders made ahead',
       'Makes businesses'' standing orders ahead of their day, so stock and riders are planned.',
       '/settings#standing-orders'),
      ('stock_level_settings', 'alerts_on', true, 'Low-stock alerts',
       'Alerts the store and admins when an item falls to its stock level.',
       '/settings#low-stock-levels'),
      ('delivery_rules', 'group_on', true, 'Grouping orders on one trip',
       'Lets a rider take nearby 10-minute orders together on one trip.',
       '/riders/rules'),
      -- Not features: choices within a feature, or a mode that is Off on purpose.
      ('ai_features', 'keep_for_training', false, 'Keep AI requests for training', 'A per-feature privacy choice of the owner (DPDP), not a feature.', null),
      ('combo_names', 'active', false, 'A combo''s name in use', 'One row''s choice on Home rows.', null),
      ('door_rules', 'code_b2b', false, 'Delivery code for B2B orders', 'A rule within At the door.', null),
      ('home_row_settings', 'because_on', false, 'Home row: because you bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'big_packs_on', false, 'Home row: big packs', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'brands_on', false, 'Home row: brands', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'combos_on', false, 'Home row: combos', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'deals_on', false, 'Home row: deals', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'different_on', false, 'Home row: something different', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'fresh_on', false, 'Home row: fresh', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'new_on', false, 'Home row: new', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'recent_on', false, 'Home row: recently bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'regional_on', false, 'Home row: regional', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'top_up_on', false, 'Home row: top up', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'trending_on', false, 'Home row: trending', 'A choice of what the home screen shows.', null),
      ('morning_settings', 'end_message_on', false, 'Morning deliveries: the end message', 'A choice within morning deliveries.', null),
      ('notify_settings', 'group_items', false, 'Reminders: group items', 'A rule within the reminders.', null),
      ('notify_settings', 'no_same_hook', false, 'Reminders: no same hook twice', 'A rule within the reminders.', null),
      ('notify_settings', 'pack_adjust', false, 'Reminders: adjust for pack size', 'A rule within the reminders.', null),
      ('notify_settings', 'skip_offers_off', false, 'Reminders: skip customers with offers off', 'A rule within the reminders.', null),
      ('notify_settings', 'store_hours_only', false, 'Reminders: store hours only', 'A rule within the reminders.', null),
      ('opening_soon_settings', 'is_on', false, 'Opening soon', 'The before-opening mode: Off once the first store opens, on purpose.', null),
      ('payment_settings', 'card_on', false, 'Pay online: cards', 'A method within Pay online.', null),
      ('payment_settings', 'netbanking_on', false, 'Pay online: net banking', 'A method within Pay online.', null),
      ('payment_settings', 'upi_on', false, 'Pay online: UPI', 'A method within Pay online.', null),
      ('pricing_settings', 'staples_never_surged', false, 'Staples never surged', 'A rule within the price guard.', null),
      ('server_settings', 'laptop_ai_rule', false, 'The laptop rule for AI buttons', 'A rule within the cloud server.', null),
      ('support_settings', 'approve_full_order', false, 'Approval for a whole order''s refund', 'A rule within support limits.', null),
      -- search build (0191): Customer words now write the settings log, so their one true/false column is listed here.
      ('search_words', 'show_as_name', false, 'A customer word shown as the name', 'One word''s choice in Customer words.', null)
    ) as x (table_name, column_name, feature, label, does, href);
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. "Built, waiting for you" (0178): the new timed job is in its list. As 0178, with ration-search-words added.
-- ---------------------------------------------------------------------------------------------
create or replace function core.setup_jobs()
returns table (jobname text, label text, does text)
language sql immutable as $$
  select * from (values
    ('ration-account-deletions', 'Account deletions', 'Deletes customers'' accounts after their grace days, every hour.'),
    ('ration-analytics-nightly', 'Nightly figures', 'Works out the nightly shopping figures and estimates.'),
    ('ration-b2b-jobs', 'Business orders', 'The evening message, the 9 pm standing orders and the delivery-day steps.'),
    ('ration-b2b-prices', 'Automatic B2B prices', 'Reads the government prices every hour (does nothing while the switch is Off).'),
    ('ration-cash-checks', 'Rider cash checks', 'Opens and closes the cash alerts every 10 minutes.'),
    ('ration-catalog-purge', 'Catalogue pages at Cloudflare', 'Tells Cloudflare to forget changed catalogue pages.'),
    -- closeday build (0187, point 146).
    ('ration-close-day', 'Close the day', 'Alerts the admins, quietly, about each store not closed for the day by the time in Settings, every 10 minutes.'),
    ('ration-cron-history', 'Timed jobs'' history', 'Keeps 14 days of the timed jobs'' history.'),
    ('ration-discover-nightly', 'Discover', 'The nightly discover rows.'),
    ('ration-expire-proposals', 'Unanswered B2B orders', 'Cancels B2B orders the shop did not confirm in time, and old photo lists.'),
    ('ration-expire-unpaid', 'Unpaid orders', 'Cancels orders not paid online in time.'),
    ('ration-home-packages', 'Home packages', 'Keeps the home screen''s packages fresh.'),
    ('ration-housekeeping', 'Housekeeping', 'Clears old records the rules say not to keep.'),
    ('ration-morning-jobs', 'Morning deliveries', 'The morning deliveries'' steps every 5 minutes.'),
    ('ration-notifier', 'Reminders', 'Sends the reminders due (while the sender is on).'),
    ('ration-order-wait', 'Orders nobody accepts', 'Alerts when an order waits too long.'),
    ('ration-payments-worker', 'Refunds', 'Pays the refunds queued, every 5 minutes.'),
    ('ration-rider-assign', 'Rider assignment', 'Gives orders to the nearest free rider (the fixed rule in Settings).'),
    ('ration-rider-offers', 'Rider offers', 'Offers waiting orders to riders.'),
    -- search build (0191).
    ('ration-search-words', 'Words for searches that find nothing', 'The AI''s customer-word suggestions, once every N days (does nothing while it is Off).'),
    ('ration-shelf-guide-weekly', 'Shelf guide', 'The weekly shelf guide.'),
    ('ration-speed-weekly', 'Speed', 'The weekly speed figures.'),
    ('ration-speed-signals', 'Speed signals', 'Checks the speed signals every night and opens an alert for each one crossed.'),
    ('ration-stock-levels', 'Low-stock levels', 'Works out each item''s stock level every night.'),
    ('ration-store-ops', 'Store checks', 'The cold-chain and store checks every minute.'),
    ('ration-two-day-plan', '2-day plan', 'Plans the 2-day deliveries every 10 minutes.'),
    ('ration-waitlist-sms', 'Waitlist texts', 'Sends "We''re now open" to the waitlist.')
  ) as x (jobname, label, does);
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Who may call what
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.search_word_clean(text), core.search_word_skeleton(text), core.search_word_candidates(text, integer) from public, anon, authenticated, service_role;
-- The job: the database's own sessions only (the timetable runs it as the database's login).
revoke execute on function public.run_search_words(boolean), public.schedule_search_words_job() from public, anon, authenticated, service_role;
-- Admins (each function checks).
revoke execute on function public.admin_search_quality(integer, uuid, text), public.admin_save_word(text, text, text, boolean, uuid),
  public.admin_search_word_suggestions(), public.admin_search_word_decide(uuid, text, jsonb, text), public.admin_search_word_settings(),
  public.admin_set_search_word_settings(jsonb)
  from public, anon;
grant execute on function public.admin_search_quality(integer, uuid, text), public.admin_save_word(text, text, text, boolean, uuid),
  public.admin_search_word_suggestions(), public.admin_search_word_decide(uuid, text, jsonb, text), public.admin_search_word_settings(),
  public.admin_set_search_word_settings(jsonb)
  to authenticated, service_role;
-- The AI role: its inputs and its maker, both read-only; nothing that writes (not even the recorder, which only the job's
-- own login runs), so no word, order, stock, price or person.
revoke execute on function public.ai_search_word_inputs(), public.ai_search_word_record(jsonb, text), public.ai_search_words_make()
  from public, anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'grant execute on function public.ai_search_word_inputs(), public.ai_search_words_make() to ai_service';
    execute 'revoke execute on function public.admin_save_word(text, text, text, boolean, uuid), public.admin_search_word_decide(uuid, text, jsonb, text),
             public.admin_set_search_word_settings(jsonb), public.run_search_words(boolean), public.ai_search_word_record(jsonb, text) from ai_service';
  end if;
end $$;
