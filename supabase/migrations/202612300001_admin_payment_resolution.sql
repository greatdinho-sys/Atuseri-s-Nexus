-- ATUSERI'S NEXUS: administrator-controlled manual payment and complimentary access
-- Run once in Supabase SQL Editor. This keeps actual payments separate from fee waivers.
begin;

alter table public.client_orders
  add column if not exists payment_resolution text,
  add column if not exists payment_resolution_reason text,
  add column if not exists payment_resolved_by uuid,
  add column if not exists payment_resolved_at timestamptz;

create table if not exists public.order_payment_admin_actions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.client_orders(id) on delete cascade,
  resolution text not null check (resolution in ('manual_payment','complimentary')),
  amount numeric(12,2) not null default 0,
  payment_method text,
  payment_reference text,
  reason text not null,
  admin_id uuid not null,
  created_at timestamptz not null default now()
);

alter table public.order_payment_admin_actions drop constraint if exists order_payment_admin_actions_resolution_check;
alter table public.order_payment_admin_actions add constraint order_payment_admin_actions_resolution_check check (resolution in ('manual_payment','complimentary','late_paystack_payment'));

alter table public.order_payment_admin_actions enable row level security;
revoke all on public.order_payment_admin_actions from anon, authenticated;
grant select on public.order_payment_admin_actions to authenticated;
drop policy if exists "Administrators can view payment action history" on public.order_payment_admin_actions;
create policy "Administrators can view payment action history"
  on public.order_payment_admin_actions for select to authenticated
  using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);

create or replace function public.admin_resolve_order_payment(
  p_order_id uuid,
  p_resolution text,
  p_reason text,
  p_payment_method text default null,
  p_payment_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin_id uuid := auth.uid();
  v_order public.client_orders%rowtype;
  v_amount numeric(12,2);
  v_reference text;
  v_status text;
begin
  if v_admin_id is distinct from '989014d1-a958-4915-8652-d1637626e50a'::uuid then
    raise exception 'Unauthorised: administrator access required';
  end if;
  if p_order_id is null then raise exception 'Order ID is required'; end if;
  if p_resolution not in ('manual_payment','complimentary') then
    raise exception 'Choose manual payment confirmation or complimentary access';
  end if;
  if nullif(trim(coalesce(p_reason,'')), '') is null then
    raise exception 'A reason is required for the payment decision';
  end if;
  if p_resolution = 'manual_payment' and nullif(trim(coalesce(p_payment_method,'')), '') is null then
    raise exception 'Select how the client paid';
  end if;

  select * into v_order from public.client_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status in ('Paid','Complimentary','Rejected','Cancelled') then
    raise exception 'This order has already been resolved or cannot be changed';
  end if;
  if v_order.status not in ('Payment Pending','Awaiting Payment','Pending Approval','Under Review','Changes Requested') then
    raise exception 'This order is not awaiting a payment decision';
  end if;

  v_amount := coalesce(v_order.approved_total, v_order.original_total, 0);
  if p_resolution = 'manual_payment' then
    if v_amount <= 0 then raise exception 'Order amount must be greater than zero'; end if;
    v_reference := coalesce(nullif(trim(p_payment_reference), ''), 'ANX-MANUAL-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)));
    insert into public.order_payments(order_id,payment_provider,payment_reference,amount,currency,status,verified_at)
    values (p_order_id, 'Manual - ' || trim(p_payment_method), v_reference, v_amount, 'NGN', 'Success', now());
    v_status := 'Paid';
  else
    v_amount := 0;
    v_reference := null;
    v_status := 'Complimentary';
  end if;

  update public.client_orders
  set status = v_status,
      approved_total = case when p_resolution = 'complimentary' then 0 else coalesce(approved_total, original_total) end,
      payment_resolution = p_resolution,
      payment_resolution_reason = trim(p_reason),
      payment_resolved_by = v_admin_id,
      payment_resolved_at = now(),
      updated_at = now()
  where id = p_order_id;

  insert into public.order_payment_admin_actions(order_id,resolution,amount,payment_method,payment_reference,reason,admin_id)
  values (p_order_id,p_resolution,v_amount,nullif(trim(p_payment_method),''),v_reference,trim(p_reason),v_admin_id);

  return jsonb_build_object('success',true,'order_id',p_order_id,'order_number',v_order.order_number,'status',v_status,'resolution',p_resolution,'amount',v_amount,'payment_reference',v_reference);
end;
$$;

revoke all on function public.admin_resolve_order_payment(uuid,text,text,text,text) from public, anon;
grant execute on function public.admin_resolve_order_payment(uuid,text,text,text,text) to authenticated;

commit;
