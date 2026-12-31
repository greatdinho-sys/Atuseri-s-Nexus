-- Permanent administrator-only enquiry deletion, including dependent order records.
begin;

create or replace function public.admin_delete_client_enquiry(p_enquiry_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_order_id uuid;
begin
  if auth.uid() is distinct from '989014d1-a958-4915-8652-d1637626e50a'::uuid then
    raise exception 'Not authorised to delete enquiries' using errcode = '42501';
  end if;
  if not exists (select 1 from public.client_enquiries where id = p_enquiry_id) then
    raise exception 'Enquiry not found' using errcode = 'P0002';
  end if;
  -- Remove internal tasks linked to this enquiry, if the task table exists.
  if to_regclass('public.client_tasks') is not null then
    execute 'delete from public.client_tasks where client_enquiry_id = $1' using p_enquiry_id;
  end if;
  for v_order_id in select id from public.client_orders where client_enquiry_id = p_enquiry_id loop
    delete from public.order_payments where order_id = v_order_id;
    delete from public.order_approvals where order_id = v_order_id;
    delete from public.client_order_items where order_id = v_order_id;
    -- Scholarship requests cascade with the order; training enrolments use ON DELETE SET NULL.
    delete from public.client_orders where id = v_order_id;
  end loop;
  delete from public.client_enquiries where id = p_enquiry_id;
end;
$$;

create or replace function public.admin_delete_all_client_enquiries()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_count integer := 0;
begin
  if auth.uid() is distinct from '989014d1-a958-4915-8652-d1637626e50a'::uuid then
    raise exception 'Not authorised to delete enquiries' using errcode = '42501';
  end if;
  for v_id in select id from public.client_enquiries loop
    perform public.admin_delete_client_enquiry(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.admin_delete_client_enquiry(uuid) from public, anon;
revoke all on function public.admin_delete_all_client_enquiries() from public, anon;
grant execute on function public.admin_delete_client_enquiry(uuid) to authenticated;
grant execute on function public.admin_delete_all_client_enquiries() to authenticated;
commit;
