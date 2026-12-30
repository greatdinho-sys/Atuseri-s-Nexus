-- Per-recipient read tracking for in-platform enquiry messages.
begin;

alter table public.client_enquiry_messages
  add column if not exists admin_read_at timestamptz,
  add column if not exists client_read_at timestamptz;

-- Existing conversation history is treated as already read so the new badges
-- only announce messages sent after this migration.
update public.client_enquiry_messages
set admin_read_at = coalesce(admin_read_at, created_at)
where sender_role = 'client' and admin_read_at is null;

update public.client_enquiry_messages
set client_read_at = coalesce(client_read_at, created_at)
where sender_role = 'admin' and client_read_at is null;

create index if not exists client_enquiry_messages_admin_unread_idx
  on public.client_enquiry_messages(created_at)
  where sender_role = 'client' and admin_read_at is null;

create index if not exists client_enquiry_messages_client_unread_idx
  on public.client_enquiry_messages(created_at)
  where sender_role = 'admin' and client_read_at is null;

create or replace function public.mark_enquiry_messages_read(p_enquiry_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt()->>'email',''));
  v_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if v_user_id = '989014d1-a958-4915-8652-d1637626e50a'::uuid then
    update public.client_enquiry_messages m
       set admin_read_at = now()
     where m.enquiry_id = any(coalesce(p_enquiry_ids, '{}'::uuid[]))
       and m.sender_role = 'client'
       and m.admin_read_at is null;
  else
    update public.client_enquiry_messages m
       set client_read_at = now()
     where m.enquiry_id = any(coalesce(p_enquiry_ids, '{}'::uuid[]))
       and m.sender_role = 'admin'
       and m.client_read_at is null
       and exists (
         select 1 from public.client_enquiries e
          where e.id = m.enquiry_id
            and lower(e.email) = v_email
       );
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mark_enquiry_messages_read(uuid[]) from public;
grant execute on function public.mark_enquiry_messages_read(uuid[]) to authenticated;

commit;
