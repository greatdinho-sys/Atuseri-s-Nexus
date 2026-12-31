-- ATUSERI'S NEXUS: closed enquiries become permanently read-only.
-- Apply this migration after the enquiry-conversations migration.
begin;

create or replace function public.prevent_messages_on_closed_enquiries()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status
  from public.client_enquiries
  where id = new.enquiry_id
  for update;

  if v_status is null then
    raise exception 'The enquiry for this message could not be found.';
  end if;

  if lower(v_status) = 'closed' then
    raise exception 'This enquiry is closed. No further messages can be sent.';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_messages_on_closed_enquiries
on public.client_enquiry_messages;

create trigger prevent_messages_on_closed_enquiries
before insert on public.client_enquiry_messages
for each row execute function public.prevent_messages_on_closed_enquiries();

create or replace function public.prevent_reopening_closed_enquiries()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if lower(coalesce(old.status, '')) = 'closed'
     and lower(coalesce(new.status, '')) <> 'closed' then
    raise exception 'A closed enquiry cannot be reopened.';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_reopening_closed_enquiries
on public.client_enquiries;

create trigger prevent_reopening_closed_enquiries
before update of status on public.client_enquiries
for each row execute function public.prevent_reopening_closed_enquiries();

commit;
