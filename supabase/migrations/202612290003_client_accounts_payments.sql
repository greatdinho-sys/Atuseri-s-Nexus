-- Client-owned profile creation and payment reference integrity.
begin;

alter table public.client_profiles enable row level security;
drop policy if exists "Clients can create their own profile" on public.client_profiles;
create policy "Clients can create their own profile"
  on public.client_profiles for insert to authenticated
  with check (user_id = auth.uid());

create unique index if not exists order_payments_payment_reference_unique
  on public.order_payments(payment_reference)
  where payment_reference is not null;

create index if not exists client_orders_profile_created_idx
  on public.client_orders(client_profile_id, created_at desc);

commit;
