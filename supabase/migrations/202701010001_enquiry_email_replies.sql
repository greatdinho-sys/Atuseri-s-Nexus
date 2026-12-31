-- Sent email history for administrator replies to public/client enquiries.
create table if not exists public.client_enquiry_email_replies (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references public.client_enquiries(id) on delete cascade,
  recipient text not null,
  subject text not null default 'Enquiry',
  message text not null,
  send_status text not null check (send_status in ('sent','failed')),
  provider_message_id text,
  provider_error text,
  sent_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists client_enquiry_email_replies_enquiry_created_idx
  on public.client_enquiry_email_replies (enquiry_id, created_at desc);
alter table public.client_enquiry_email_replies enable row level security;
drop policy if exists "Primary admin can read enquiry email replies" on public.client_enquiry_email_replies;
create policy "Primary admin can read enquiry email replies"
  on public.client_enquiry_email_replies for select to authenticated
  using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
revoke all on public.client_enquiry_email_replies from anon, authenticated;
grant select on public.client_enquiry_email_replies to authenticated;
grant all on public.client_enquiry_email_replies to service_role;
