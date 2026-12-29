-- Permanently delete an order and its dependent records from the admin workspace.
-- Only the configured administrator may execute this function.
begin;

create or replace function public.admin_delete_client_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is distinct from '989014d1-a958-4915-8652-d1637626e50a'::uuid then
    raise exception 'Not authorised to delete orders' using errcode = '42501';
  end if;

  if not exists (select 1 from public.client_orders where id = p_order_id) then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  delete from public.order_payments where order_id = p_order_id;
  delete from public.order_approvals where order_id = p_order_id;
  delete from public.client_order_items where order_id = p_order_id;
  delete from public.client_orders where id = p_order_id;
end;
$$;

revoke all on function public.admin_delete_client_order(uuid) from public;
grant execute on function public.admin_delete_client_order(uuid) to authenticated;

commit;
