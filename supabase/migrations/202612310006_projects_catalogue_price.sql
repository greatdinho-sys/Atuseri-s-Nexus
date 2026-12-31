-- ATUSERI'S NEXUS: authoritative catalogue price update for Projects
-- Run this migration in the Supabase SQL Editor before deploying submit-order.

create or replace function public.submit_public_client_order(
  p_full_name text,
  p_business_name text,
  p_email text,
  p_phone text,
  p_client_notes text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
  v_enquiry_id uuid;
  v_order_number text;
  v_original_total numeric := 0;
  v_item jsonb;
  v_key text;
  v_qty integer;
  v_name text;
  v_category text;
  v_period text;
  v_price numeric;
  v_details text := '';
begin
  if nullif(trim(p_full_name), '') is null then
    raise exception 'Full name is required';
  end if;
  if nullif(trim(p_email), '') is null or position('@' in p_email) < 2 then
    raise exception 'A valid email address is required';
  end if;
  if nullif(trim(p_phone), '') is null then
    raise exception 'Phone number is required';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 12 then
    raise exception 'Please select between 1 and 12 catalogue items';
  end if;

  -- Validate the complete basket against server-controlled catalogue prices.
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_key := v_item ->> 'catalogue_key';
    v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
    if v_qty < 1 or v_qty > 10 then
      raise exception 'Invalid item quantity';
    end if;

    select x.item_name, x.category, x.period, x.unit_price
      into v_name, v_category, v_period, v_price
    from (values
      ('cx','Customer Experience Management','Professional Service','Monthly',200000::numeric),
      ('email','Email Management & Marketing','Professional Service','Monthly',200000::numeric),
      ('calendar','Calendar & Appointment Management','Professional Service','Monthly',150000::numeric),
      ('admin','Virtual Administrative Support','Professional Service','Monthly',200000::numeric),
      ('operations','Business Data & Operations','Professional Service','Monthly',250000::numeric),
      ('project','One-off & Project-Based Support','Professional Service','Per project',125000::numeric),
      ('academic-projects','Projects','Professional Service','Per project',150000::numeric),
      ('training-cx','Training: Customer Experience Management','Professional Training','Per programme',150000::numeric),
      ('training-email','Training: Email Management & Marketing','Professional Training','Per programme',150000::numeric),
      ('training-calendar','Training: Calendar & Appointment Management','Professional Training','Per programme',150000::numeric),
      ('training-admin','Training: Virtual Administrative Support','Professional Training','Per programme',150000::numeric),
      ('training-operations','Training: Business Data & Operations','Professional Training','Per programme',150000::numeric),
      ('training-professional','Training: Professional Administrative Skills','Professional Training','Per programme',150000::numeric)
    ) as x(catalogue_key,item_name,category,period,unit_price)
    where x.catalogue_key = v_key;

    if not found then
      raise exception 'One or more selected catalogue items are no longer available';
    end if;
    v_original_total := v_original_total + (v_price * v_qty);
    v_details := v_details || format(E'\n- %s (%s) x %s: NGN %s', v_name, v_period, v_qty, to_char(v_price * v_qty, 'FM999,999,999,990'));
  end loop;

  insert into public.client_enquiries
    (full_name, business_name, email, phone, service_required, message)
  values
    (trim(p_full_name), coalesce(nullif(trim(p_business_name), ''), 'Not provided'), lower(trim(p_email)), trim(p_phone),
     'Website order request',
     'ORDER ITEMS:' || v_details || E'\n\nCLIENT COMMENTS:\n' || coalesce(trim(p_client_notes), ''))
  returning id into v_enquiry_id;

  v_order_number := 'ANX-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.client_orders
    (client_enquiry_id, order_number, status, original_total, client_notes)
  values
    (v_enquiry_id, v_order_number, 'Pending Approval', v_original_total, nullif(trim(p_client_notes), ''))
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_key := v_item ->> 'catalogue_key';
    v_qty := (v_item ->> 'quantity')::integer;

    select x.item_name, x.category, x.period, x.unit_price
      into v_name, v_category, v_period, v_price
    from (values
      ('cx','Customer Experience Management','Professional Service','Monthly',200000::numeric),
      ('email','Email Management & Marketing','Professional Service','Monthly',200000::numeric),
      ('calendar','Calendar & Appointment Management','Professional Service','Monthly',150000::numeric),
      ('admin','Virtual Administrative Support','Professional Service','Monthly',200000::numeric),
      ('operations','Business Data & Operations','Professional Service','Monthly',250000::numeric),
      ('project','One-off & Project-Based Support','Professional Service','Per project',125000::numeric),
      ('academic-projects','Projects','Professional Service','Per project',150000::numeric),
      ('training-cx','Training: Customer Experience Management','Professional Training','Per programme',150000::numeric),
      ('training-email','Training: Email Management & Marketing','Professional Training','Per programme',150000::numeric),
      ('training-calendar','Training: Calendar & Appointment Management','Professional Training','Per programme',150000::numeric),
      ('training-admin','Training: Virtual Administrative Support','Professional Training','Per programme',150000::numeric),
      ('training-operations','Training: Business Data & Operations','Professional Training','Per programme',150000::numeric),
      ('training-professional','Training: Professional Administrative Skills','Professional Training','Per programme',150000::numeric)
    ) as x(catalogue_key,item_name,category,period,unit_price)
    where x.catalogue_key = v_key;

    insert into public.client_order_items
      (order_id, catalogue_key, item_name, category, quantity, unit_price, line_total)
    values
      (v_order_id, v_key, v_name || ' (' || v_period || ')', v_category, v_qty, v_price, v_price * v_qty);
  end loop;

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'status', 'Pending Approval', 'original_total', v_original_total);
end;
$$;

revoke all on function public.submit_public_client_order(text,text,text,text,text,jsonb) from public;
revoke all on function public.submit_public_client_order(text,text,text,text,text,jsonb) from anon, authenticated;
grant execute on function public.submit_public_client_order(text,text,text,text,text,jsonb) to service_role;
