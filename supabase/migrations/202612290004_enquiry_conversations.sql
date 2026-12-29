-- Secure in-platform enquiry conversations for administrators and clients.
begin;

create table if not exists public.client_enquiry_messages (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references public.client_enquiries(id) on delete cascade,
  sender_role text not null check (sender_role in ('admin','client')),
  sender_id uuid not null,
  message text not null check (char_length(trim(message)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists client_enquiry_messages_thread_idx
  on public.client_enquiry_messages(enquiry_id, created_at);

alter table public.client_enquiry_messages enable row level security;

-- Admin can read and write all enquiry conversations.
drop policy if exists "Admin manages enquiry messages" on public.client_enquiry_messages;
create policy "Admin manages enquiry messages"
  on public.client_enquiry_messages for all to authenticated
  using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid)
  with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid and sender_role = 'admin' and sender_id = auth.uid());

-- Clients can read their own enquiries and the messages in those threads.
drop policy if exists "Clients read own enquiries" on public.client_enquiries;
create policy "Clients read own enquiries"
  on public.client_enquiries for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt()->>'email','')));

drop policy if exists "Clients read own enquiry messages" on public.client_enquiry_messages;
create policy "Clients read own enquiry messages"
  on public.client_enquiry_messages for select to authenticated
  using (exists (
    select 1 from public.client_enquiries e
    where e.id = enquiry_id
      and lower(e.email) = lower(coalesce(auth.jwt()->>'email',''))
  ));

drop policy if exists "Clients reply to own enquiries" on public.client_enquiry_messages;
create policy "Clients reply to own enquiries"
  on public.client_enquiry_messages for insert to authenticated
  with check (
    sender_role = 'client' and sender_id = auth.uid() and exists (
      select 1 from public.client_enquiries e
      where e.id = enquiry_id
        and lower(e.email) = lower(coalesce(auth.jwt()->>'email',''))
    )
  );

commit;
