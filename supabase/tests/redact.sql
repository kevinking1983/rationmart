-- public.ai_redact (migration 0056): personal data removed, RATION's own numbers kept and written as
-- RATION writes them. The same cases as supabase/functions/ai-assist/util_test.ts (util.ts redact
-- without location codes), so the two copies stay alike.
do $$
declare
  r record;
  v_got text;
  v_bad text := '';
begin
  for r in select * from (values
    -- Personal data.
    ('Call +91 98480 22338 or a.b@example.com, pin 500081', 'Call [number] or [email], pin [pin]'),
    ('call me on 9848022338', 'call me on [number]'),
    ('call me on 98480 22338', 'call me on [number]'),
    ('call me on 98480-22338', 'call me on [number]'),
    ('call me on +919848022338', 'call me on [number]'),
    ('call me on +91 98480 22338', 'call me on [number]'),
    ('call me on +91-98480-22338', 'call me on [number]'),
    ('call me on 09848022338', 'call me on [number]'),
    ('call me on 0 98480 22338', 'call me on [number]'),
    ('landline 040 2345 6789', 'landline [number]'),
    ('mail ravi.k+orders@example.co.in now', 'mail [email] now'),
    ('deliver to 500081', 'deliver to [pin]'),
    ('order 100231', 'order [pin]'),
    ('RTT2600000123', 'RTT[number]'),
    ('PO2613-00012', 'PO[number]'),
    ('art 26 0100001', 'art [number]'),
    -- RATION's numbers.
    ('draft a reply for RTT26-0000012', 'draft a reply for RTT26-0000012'),
    ('ticket rtt26-0000012', 'ticket RTT26-0000012'),
    ('ticket rtt 26 0000012', 'ticket RTT26-0000012'),
    ('ticket RTT 26 12 ka reply', 'ticket RTT26-0000012 ka reply'),
    ('RTT260000012 ki reply', 'RTT26-0000012 ki reply'),
    ('invoice RTI26-0000004 and credit note rtc 26 9', 'invoice RTI26-0000004 and credit note RTC26-0000009'),
    ('where is RT26-0100001', 'where is RT26-0100001'),
    ('where is rt26-0100001', 'where is RT26-0100001'),
    ('where is rt 26 0100001', 'where is RT26-0100001'),
    ('where is RT-26-0100001', 'where is RT26-0100001'),
    ('where is RT260100001', 'where is RT26-0100001'),
    ('where is RT26 100001', 'where is RT26-0100001'),
    ('where is RT100231', 'where is RT100231'),
    ('where is RT 100231', 'where is RT100231'),
    ('where is rt100231?', 'where is RT100231?'),
    ('#RT26-0100001 · late', '#RT26-0100001 · late'),
    ('slip for PO2611-00012', 'slip for PO2611-00012'),
    ('slip for po2611-00012', 'slip for PO2611-00012'),
    ('slip for PO 2611 00012', 'slip for PO2611-00012'),
    ('slip for po 2611 12', 'slip for PO2611-00012'),
    ('slip for PO261100012', 'slip for PO2611-00012'),
    ('batch IN-RC01-2611-0001 lost', 'batch IN-RC01-2611-0001 lost'),
    ('batch in-rc01-2611-0001', 'batch IN-RC01-2611-0001'),
    ('batch in rc 01 2611 12', 'batch IN-RC01-2611-0012'),
    ('batch IN-TESTGD01-2611-12345', 'batch IN-TESTGD01-2611-12345'),
    ('sales at RC01 and RT01 today', 'sales at RC01 and RT01 today'),
    -- Both together.
    ('RT26-0100001 call 9848022338', 'RT26-0100001 call [number]'),
    ('rt 26 0100001, 98480 22338, a@b.in, 500081', 'RT26-0100001, [number], [email], [pin]'),
    ('RTT26-0000012 9848022338 PO2611-00012', 'RTT26-0000012 [number] PO2611-00012'),
    ('my number is 98480 22338 and order RT 100231', 'my number is [number] and order RT100231'),
    ('RT 9848022338', 'RT [number]'),
    ('RT100231RT100232', 'RT100231RT100232'),
    ('a' || chr(57344) || 'b RT100231', 'ab RT100231'),
    -- Telugu or Hindi around a number.
    ('ఆర్డర్ RT26-0100045 రాలేదు, ఫోన్ 9848022338', 'ఆర్డర్ RT26-0100045 రాలేదు, ఫోన్ [number]'),
    ('', ''),
    (null, '')
  ) as t(said, sent) loop
    v_got := public.ai_redact(r.said);
    if v_got is distinct from r.sent then
      v_bad := v_bad || format(E'\n  %L gave %L, expected %L', r.said, v_got, r.sent);
    end if;
  end loop;
  if v_bad <> '' then raise exception 'ai_redact:%', v_bad; end if;

  -- The ticket context a reply draft sees keeps the order number a customer wrote, not their phone.
  if public.ai_redact('my order rt 26 0100045 had no milk, call 98480 22338') <> 'my order RT26-0100045 had no milk, call [number]' then
    raise exception 'ticket message redaction wrong: %', public.ai_redact('my order rt 26 0100045 had no milk, call 98480 22338');
  end if;
  -- Still immutable, still not callable by app users (the AI role and the definer functions use it).
  if (select provolatile from pg_proc where oid = 'public.ai_redact(text)'::regprocedure) <> 'i' then raise exception 'ai_redact is not immutable'; end if;
  if has_function_privilege('authenticated', 'public.ai_redact(text)', 'execute') or has_function_privilege('anon', 'public.ai_redact(text)', 'execute') then
    raise exception 'app users may call ai_redact';
  end if;
  raise notice 'redaction OK';
end $$;
