-- 0056: redaction keeps RATION's own document numbers (the database's copy of util.ts redact).
--
-- public.ai_redact removes phone numbers, e-mail addresses and PIN codes from what an AI feature
-- sends (support ticket messages, ticket snippets and rating notes for themes). Its phone rule (any
-- run of ten or more digits, spaces and hyphens) also cut up RATION's own numbers: a customer's
-- "my order RT26-0100045" reached the model as "my order RT[number]". Now order numbers (RT26-0100045,
-- and RT100231 from before 0012), ticket, invoice and credit note numbers (RTT26-0000012,
-- RTI26-..., RTC26-...), purchase order numbers (PO2611-00012) and Influx IDs (IN-RC01-2611-0001)
-- are set aside first, written as RATION writes them (any case, spaces or hyphens between the parts:
-- "rt 26 0100045" is RT26-0100045), and put back after the personal-data rules ran. The personal-data
-- rules themselves are unchanged.
--
-- The patterns and their order are those of DOCUMENT_NUMBERS in
-- supabase/functions/ai-assist/util.ts; supabase/tests/redact.sql checks the same cases as its tests.
-- Each number found is replaced by one private-use character (U+E000 onwards) until the end, so the
-- phone rule cannot reach it; such characters in the text itself are removed first.

create or replace function public.ai_redact(p_text text)
returns text language plpgsql immutable set search_path = public as $$
declare
  c_sep constant text := '[ -]';
  c_not_after constant text := '(?<![A-Za-z0-9])';
  v_patterns text[] := array[
    -- 1-2 Influx IDs; 3 tickets, invoices, credit notes; 4-5 orders per financial year; 6 orders before 0012; 7 purchase orders.
    c_not_after || 'IN-([A-Za-z0-9]{2,10})-([0-9]{4})-([0-9]{4,7})(?![0-9])',
    c_not_after || 'IN' || c_sep || '+([A-Za-z]{1,8})' || c_sep || '?([0-9]{1,3})' || c_sep || '+([0-9]{2}(?:0[1-9]|1[0-2]))' || c_sep || '+([0-9]{1,6})(?![0-9])',
    c_not_after || 'RT([TIC])' || c_sep || '*([0-9]{2})' || c_sep || '*([0-9]{1,7})(?![0-9])',
    c_not_after || 'RT' || c_sep || '*([0-9]{2})' || c_sep || '+([0-9]{6,7})(?![0-9])',
    c_not_after || 'RT' || c_sep || '*([0-9]{2})([0-9]{7})(?![0-9])',
    c_not_after || 'RT' || c_sep || '*([0-9]{6,7})(?![0-9])',
    c_not_after || 'PO' || c_sep || '*([0-9]{2}(?:0[1-9]|1[0-2]))' || c_sep || '*([0-9]{1,5})(?![0-9])'
  ];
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
        when 1 then 'IN-' || upper(m[1]) || '-' || m[2] || '-' || m[3]
        when 2 then 'IN-' || upper(m[1]) || m[2] || '-' || m[3] || '-' || case when length(m[4]) < 4 then lpad(m[4], 4, '0') else m[4] end
        when 3 then 'RT' || upper(m[1]) || m[2] || '-' || lpad(m[3], 7, '0')
        when 4 then 'RT' || m[1] || '-' || lpad(m[2], 7, '0')
        when 5 then 'RT' || m[1] || '-' || m[2]
        when 6 then 'RT' || m[1]
        else 'PO' || m[1] || '-' || lpad(m[2], 5, '0')
      end;
      -- The first match only: the same one regexp_match found.
      v := regexp_replace(v, v_patterns[i], chr(57343 + cardinality(v_kept)), 'i');
    end loop;
  end loop;
  v := regexp_replace(regexp_replace(v, '\+?\d[\d\s-]{8,}\d', '[number]', 'g'), '\m\d{6}\M', '[pin]', 'g');
  for i in 1 .. coalesce(cardinality(v_kept), 0) loop
    v := replace(v, chr(57343 + i), v_kept[i]);
  end loop;
  return v;
end;
$$;
