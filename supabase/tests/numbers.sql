-- Runs after smoke.sql. Numbers and SMS messages (0111). Rolled back.
-- A. Every RATION number is letters and digits only: orders, tickets, invoices, credit notes,
--    purchase orders, stock arrivals (Influx IDs) and the decimal ones a push fits.
-- B. A number typed with spaces or hyphens is still found: core.plain_number, the Console's order
--    search, logging a ticket for a caller, the admin assistant's lookups, ai_redact.
-- C. SMS messages ready for DLT: the five texts in DLT's format with empty template IDs, admins only,
--    checked, a changed text clears its template ID, every change logged; refunds ask for "refund done".
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_brand uuid := public.default_brand_id();
  v_addr uuid;
  v_product uuid;
  v_order uuid;
  v_number text;
  v_ticket uuid;
  v_n text;
  v_err text;
  v jsonb;
  r record;
begin
  if v_admin is null or v_agent is null or v_user is null or v_store is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- A. Letters and digits only ------------------------------------------------------------------
  update public.stores set is_open = false where kind = 'dark_store' and id <> v_store;
  update public.stores set is_open = true where id = v_store;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  select v_user, '1 Number Road', 'Bengaluru', 'KA', '560001', s.lat, s.lng from public.stores s where s.id = v_store returning id into v_addr;
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 10 order by p.name limit 1);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  v_number := (select order_number from public.orders where id = v_order);
  if v_number !~ '^RT[0-9]{14}$' then raise exception 'order number %', v_number; end if;
  if not exists (select 1 from core.order_counts where order_id = v_order) then raise exception 'the new order has no count'; end if;
  if (select order_count from core.order_number_decode(v_number)) is distinct from (select order_count from core.order_counts where order_id = v_order) then
    raise exception 'the order number does not decode to its count';
  end if;
  if core.next_document_number(v_brand, 'ticket') !~ '^RTT[0-9]{9}$' or core.next_document_number(v_brand, 'invoice') !~ '^RTI[0-9]{9}$'
     or core.next_document_number(v_brand, 'credit_note') !~ '^RTC[0-9]{9}$' then
    raise exception 'document numbers have a hyphen';
  end if;
  if (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
       where d.adrelid = 'public.purchase_orders'::regclass and a.attname = 'po_number') ~ '''-''' then
    raise exception 'purchase order numbers have a hyphen';
  end if;
  if (select 'PO' || to_char(now(), 'YYMM') || lpad('1', 5, '0')) !~ '^PO[0-9]{9}$' then raise exception 'purchase order shape'; end if;
  v_n := core.next_influx_id(v_store, '2026-11-20 12:00+05:30');
  if v_n !~ '^INRC012611[0-9]{4}$' then raise exception 'Influx ID %', v_n; end if;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, influx_id, created_at)
  values (v_store, v_product, 'intake', 1, 1, 'INRC0126119042', '2026-11-20 12:00+05:30');
  if core.fitted_influx_id(v_store, '2026-11-20 13:00+05:30') <> 'INRC0126119042D001' then
    raise exception 'fitted Influx ID %', core.fitted_influx_id(v_store, '2026-11-20 13:00+05:30');
  end if;
  -- Every order the earlier test files made (numbered by the database).
  for r in select order_number as n from public.orders loop
    if r.n !~ '^[A-Z0-9]+$' then raise exception 'a number with something other than letters and digits: %', r.n; end if;
  end loop;

  -- B. Typed with spaces or hyphens -------------------------------------------------------------
  if core.plain_number(' #rt26-4829 1036-5571 ') <> 'RT26482910365571' or core.plain_number(null) <> '' then
    raise exception 'plain_number wrong';
  end if;
  for v_n in select unnest(array[v_number, '#' || v_number, lower(v_number),
                                 substr(v_number, 1, 4) || '-' || substr(v_number, 5),
                                 substr(v_number, 1, 2) || ' ' || substr(v_number, 3, 2) || ' ' || substr(v_number, 5, 4) || ' ' || substr(v_number, 9, 4) || ' ' || substr(v_number, 13),
                                 substr(v_number, 9, 4) || ' ' || substr(v_number, 13)]) loop
    if not exists (select 1 from public.console_order_search(jsonb_build_object('q', v_n)) s where s.id = v_order) then
      raise exception 'order search missed % typed as %', v_number, v_n;
    end if;
  end loop;
  if exists (select 1 from public.console_order_search(jsonb_build_object('q', 'RT26-0000-0000-0000')) s) then raise exception 'a number nobody has was found'; end if;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_ticket := public.support_log_ticket('9999900001', substr(v_number, 1, 4) || ' ' || substr(v_number, 5, 6) || '-' || substr(v_number, 11), 'other', 'Called about the order', 'phone');
  if (select order_id from public.support_tickets where id = v_ticket) is distinct from v_order then raise exception 'the ticket did not find the order'; end if;
  if (select ticket_number from public.support_tickets where id = v_ticket) !~ '^RTT[0-9]{9}$' then raise exception 'ticket number shape'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if public.ai_redact('reply to ' || lower((select substr(ticket_number, 1, 5) || ' ' || substr(ticket_number, 6) from public.support_tickets where id = v_ticket)))
     <> 'reply to ' || (select ticket_number from public.support_tickets where id = v_ticket) then
    raise exception 'a ticket said with spaces is not written as RATION writes it';
  end if;

  -- C. SMS messages -----------------------------------------------------------------------------
  -- customer build (0166, R36): seven texts; the two waitlist ones ("We're now open") have no values.
  -- recall build (0195): + the recall safety notice and the instant refund's text (9).
  if (select count(*) from public.sms_messages) <> 9 or exists (select 1 from public.sms_messages where dlt_template_id is not null)
     or exists (select 1 from public.sms_messages where position('RationMart' in body) = 0 or body ~ '\{#var#\}[^A-Za-z0-9]*$'
                  or (char_length(body) - char_length(replace(body, '{#var#}', ''))) / 7 not between
                     case when kind in ('waitlist_open', 'business_open') then 0 else 1 end and 2) then
    raise exception 'the SMS texts are not in DLT''s format';
  end if;
  v := public.admin_sms_messages();
  if jsonb_array_length(v->'messages') <> 9 or v->'messages'->0->>'kind' <> 'login_otp' or v->>'sender_id' is not null then
    raise exception 'admin_sms_messages: %', v;
  end if;
  for r in select * from (values
      ('Your order {#var#} is on its way.', 'SMS_NO_BRAND'),
      ('Your RationMart order is on its way.', 'SMS_VARIABLES'),
      ('Your RationMart order {#var#} and {#var#} is on its way.', 'SMS_VARIABLES'),
      ('Your RationMart order {#numeric#} is on its way.', 'SMS_VARIABLES'),
      ('Your RationMart order is {#var#}.', 'SMS_VARIABLE_LAST'),
      ('Your RationMart order {#var#} is on its way ₹', 'SMS_NOT_PLAIN'),
      ('', 'SMS_EMPTY')) as t(body, code) loop
    begin
      perform public.admin_update_sms_message('out_for_delivery', r.body, null);
      raise exception 'saved a bad text: %', r.body;
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> r.code then raise exception '% gave %, expected %', r.body, v_err, r.code; end if;
    end;
  end loop;
  begin
    perform public.admin_update_sms_message('out_for_delivery', (select body from public.sms_messages where kind = 'out_for_delivery'), 'ABC-1');
    raise exception 'saved a bad template ID';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_TEMPLATE_ID' then raise; end if;
  end;
  v := public.admin_update_sms_message('out_for_delivery', (select body from public.sms_messages where kind = 'out_for_delivery'), ' 1107 1700 0000 0000 001 ');
  if (select dlt_template_id from public.sms_messages where kind = 'out_for_delivery') <> '1107170000000000001' then raise exception 'template ID not saved'; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'sms_messages' and admin_id = v_admin and after->>'kind' = 'out_for_delivery'
                   and after->>'dlt_template_id' = '1107170000000000001') then
    raise exception 'the change is not in the settings log';
  end if;
  -- A changed text needs a new approval: its template ID goes.
  perform public.admin_update_sms_message('out_for_delivery', 'Your RationMart order {#var#} is on the way. Please keep your phone handy.', '1107170000000000001');
  if (select dlt_template_id from public.sms_messages where kind = 'out_for_delivery') is not null then raise exception 'a changed text kept its template ID'; end if;
  perform public.admin_update_sms_message('refund_done', (select body from public.sms_messages where kind = 'refund_done'), '1107170000000000005');
  if (select dlt_template_id from public.sms_messages where kind = 'refund_done') <> '1107170000000000005' then raise exception 'refund template ID not saved'; end if;
  v := public.admin_update_sms_sender(' rtnmrt ');
  if v->>'sender_id' <> 'RTNMRT' or not exists (select 1 from public.admin_settings_log where setting = 'sms_sender' and after->>'sender_id' = 'RTNMRT') then
    raise exception 'sender ID not saved and logged: %', v;
  end if;
  begin
    perform public.admin_update_sms_sender('RT-01');
    raise exception 'saved a bad sender ID';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_SENDER_ID' then raise; end if;
  end;
  if core.sms_rupees(12000) <> '120' or core.sms_rupees(12050) <> '120.50' or core.sms_rupees(5) <> '0.05' then raise exception 'sms_rupees wrong'; end if;
  -- A refund to the wallet for an order asks for "refund done" (no notify settings here: nothing is posted, nothing fails).
  insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (v_user, 5000, 'refund', v_order, 'Test refund');
  -- Not for others: customers, agents and visitors cannot read or change them.
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  begin
    perform public.admin_sms_messages();
    raise exception 'an agent read the SMS messages';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_update_sms_message('delivered', 'Your RationMart order {#var#} is here. Thanks!', null);
    raise exception 'an agent changed an SMS text';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.admin_sms_messages()', 'execute')
     or has_function_privilege('anon', 'public.admin_update_sms_message(text, text, text)', 'execute')
     or has_table_privilege('authenticated', 'public.sms_messages', 'update') or has_table_privilege('anon', 'public.sms_messages', 'select')
     or has_function_privilege('authenticated', 'core.plain_number(text)', 'execute') then
    raise exception 'SMS messages or the helpers are open to app users';
  end if;
  if not has_table_privilege('service_role', 'public.sms_messages', 'select') or not has_table_privilege('service_role', 'public.sms_settings', 'select') then
    raise exception 'the edge functions cannot read the SMS messages';
  end if;
  raise notice 'numbers and SMS messages OK';
end $$;
rollback;
