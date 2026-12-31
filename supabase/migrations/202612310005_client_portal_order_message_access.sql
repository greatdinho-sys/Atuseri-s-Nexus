-- Restore authenticated client access to only their own orders, payment records and conversations.
begin;

alter table public.client_orders enable row level security;
alter table public.client_order_items enable row level security;
alter table public.order_payments enable row level security;
alter table public.client_enquiries enable row level security;
alter table public.client_enquiry_messages enable row level security;

drop policy if exists "Clients read own orders" on public.client_orders;
create policy "Clients read own orders" on public.client_orders
for select to authenticated
using (exists (select 1 from public.client_profiles cp where cp.id=client_orders.client_profile_id and cp.user_id=auth.uid()));

drop policy if exists "Clients read own order items" on public.client_order_items;
create policy "Clients read own order items" on public.client_order_items
for select to authenticated
using (exists (select 1 from public.client_orders o join public.client_profiles cp on cp.id=o.client_profile_id where o.id=client_order_items.order_id and cp.user_id=auth.uid()));

drop policy if exists "Clients read own payment records" on public.order_payments;
create policy "Clients read own payment records" on public.order_payments
for select to authenticated
using (exists (select 1 from public.client_orders o join public.client_profiles cp on cp.id=o.client_profile_id where o.id=order_payments.order_id and cp.user_id=auth.uid()));

drop policy if exists "Clients read own enquiries" on public.client_enquiries;
create policy "Clients read own enquiries" on public.client_enquiries
for select to authenticated
using (lower(email)=lower(coalesce(auth.jwt()->>'email','')));

drop policy if exists "Clients read messages on own enquiries" on public.client_enquiry_messages;
create policy "Clients read messages on own enquiries" on public.client_enquiry_messages
for select to authenticated
using (exists (select 1 from public.client_enquiries e where e.id=client_enquiry_messages.enquiry_id and lower(e.email)=lower(coalesce(auth.jwt()->>'email',''))));

drop policy if exists "Clients send messages on own enquiries" on public.client_enquiry_messages;
create policy "Clients send messages on own enquiries" on public.client_enquiry_messages
for insert to authenticated
with check (sender_role='client' and sender_id=auth.uid() and exists (select 1 from public.client_enquiries e where e.id=client_enquiry_messages.enquiry_id and lower(e.email)=lower(coalesce(auth.jwt()->>'email',''))));

commit;
