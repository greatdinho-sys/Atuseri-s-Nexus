-- ATUSERI'S NEXUS: audit history and controlled team access.
begin;

create table if not exists public.nexus_team_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,
  email text not null unique,
  role text not null default 'restricted' check (role in ('administrator','restricted')),
  permissions jsonb not null default '{"enquiries":true}'::jsonb,
  is_active boolean not null default true,
  invited_by uuid not null,
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.nexus_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_email text,
  action text not null,
  entity_table text not null,
  record_id text,
  record_label text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists nexus_audit_log_created_idx on public.nexus_audit_log(created_at desc);
create index if not exists nexus_audit_log_entity_idx on public.nexus_audit_log(entity_table, created_at desc);

alter table public.nexus_team_members enable row level security;
alter table public.nexus_audit_log enable row level security;
revoke all on public.nexus_team_members, public.nexus_audit_log from anon, authenticated;
grant select, update on public.nexus_team_members to authenticated;
grant select on public.nexus_audit_log to authenticated;

drop policy if exists "Primary admin manages team members" on public.nexus_team_members;
create policy "Primary admin manages team members" on public.nexus_team_members
  for all to authenticated
  using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid)
  with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Team members read own access" on public.nexus_team_members;
create policy "Team members read own access" on public.nexus_team_members
  for select to authenticated using (user_id = auth.uid() and is_active);
drop policy if exists "Primary admin reads audit log" on public.nexus_audit_log;
create policy "Primary admin reads audit log" on public.nexus_audit_log
  for select to authenticated using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);

create or replace function public.nexus_is_team_member()
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid
    or exists(select 1 from public.nexus_team_members t where t.user_id=auth.uid() and t.is_active);
$$;
create or replace function public.nexus_has_permission(p_permission text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid
    or exists(select 1 from public.nexus_team_members t where t.user_id=auth.uid() and t.is_active
      and (t.role='administrator' or coalesce((t.permissions->>p_permission)::boolean,false)));
$$;
revoke all on function public.nexus_is_team_member() from public, anon;
revoke all on function public.nexus_has_permission(text) from public, anon;
grant execute on function public.nexus_is_team_member() to authenticated;
grant execute on function public.nexus_has_permission(text) to authenticated;

drop policy if exists "Primary admin reads audit log" on public.nexus_audit_log;
create policy "Authorised administrators read audit log" on public.nexus_audit_log
  for select to authenticated using (public.nexus_has_permission('audit'));

-- Team access policies are additive to the existing owner/client policies.
do $$ begin
  if to_regclass('public.client_enquiries') is not null then
    execute 'drop policy if exists "Nexus team reads enquiries" on public.client_enquiries';
    execute 'create policy "Nexus team reads enquiries" on public.client_enquiries for select to authenticated using (public.nexus_has_permission(''enquiries''))';
    execute 'drop policy if exists "Nexus team updates enquiries" on public.client_enquiries';
    execute 'create policy "Nexus team updates enquiries" on public.client_enquiries for update to authenticated using (public.nexus_has_permission(''enquiries'')) with check (public.nexus_has_permission(''enquiries''))';
  end if;
  if to_regclass('public.client_enquiry_messages') is not null then
    execute 'drop policy if exists "Nexus team reads enquiry messages" on public.client_enquiry_messages';
    execute 'create policy "Nexus team reads enquiry messages" on public.client_enquiry_messages for select to authenticated using (public.nexus_has_permission(''enquiries''))';
    execute 'drop policy if exists "Nexus team sends enquiry messages" on public.client_enquiry_messages';
    execute 'create policy "Nexus team sends enquiry messages" on public.client_enquiry_messages for insert to authenticated with check (public.nexus_has_permission(''enquiries'') and sender_role=''admin'' and sender_id=auth.uid())';
  end if;
  if to_regclass('public.client_profiles') is not null then
    execute 'drop policy if exists "Nexus team reads clients" on public.client_profiles';
    execute 'create policy "Nexus team reads clients" on public.client_profiles for select to authenticated using (public.nexus_has_permission(''clients''))';
  end if;
  if to_regclass('public.client_orders') is not null then
    execute 'drop policy if exists "Nexus team reads orders" on public.client_orders';
    execute 'create policy "Nexus team reads orders" on public.client_orders for select to authenticated using (public.nexus_has_permission(''orders''))';
  end if;
  if to_regclass('public.client_order_items') is not null then
    execute 'drop policy if exists "Nexus team reads order items" on public.client_order_items';
    execute 'create policy "Nexus team reads order items" on public.client_order_items for select to authenticated using (public.nexus_has_permission(''orders''))';
  end if;
  if to_regclass('public.order_payments') is not null then
    execute 'drop policy if exists "Nexus team reads order payments" on public.order_payments';
    execute 'create policy "Nexus team reads order payments" on public.order_payments for select to authenticated using (public.nexus_has_permission(''orders''))';
  end if;
  if to_regclass('public.client_tasks') is not null then
    execute 'drop policy if exists "Nexus team reads tasks" on public.client_tasks';
    execute 'create policy "Nexus team reads tasks" on public.client_tasks for select to authenticated using (public.nexus_has_permission(''tasks''))';
    execute 'drop policy if exists "Nexus team manages tasks" on public.client_tasks';
    execute 'create policy "Nexus team manages tasks" on public.client_tasks for all to authenticated using (public.nexus_has_permission(''tasks'')) with check (public.nexus_has_permission(''tasks''))';
  end if;
end $$;

-- Permit authorised enquiry team members to mark client messages as read.
create or replace function public.mark_enquiry_messages_read(p_enquiry_ids uuid[])
returns integer language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_user_id uuid := auth.uid(); v_email text := lower(coalesce(auth.jwt()->>'email','')); v_count integer := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if public.nexus_has_permission('enquiries') then
    update public.client_enquiry_messages m set admin_read_at=now()
    where m.enquiry_id=any(coalesce(p_enquiry_ids,'{}'::uuid[])) and m.sender_role='client' and m.admin_read_at is null;
  else
    update public.client_enquiry_messages m set client_read_at=now()
    where m.enquiry_id=any(coalesce(p_enquiry_ids,'{}'::uuid[])) and m.sender_role='admin' and m.client_read_at is null
      and exists(select 1 from public.client_enquiries e where e.id=m.enquiry_id and lower(e.email)=v_email);
  end if;
  get diagnostics v_count=row_count; return v_count;
end; $$;
revoke all on function public.mark_enquiry_messages_read(uuid[]) from public,anon;
grant execute on function public.mark_enquiry_messages_read(uuid[]) to authenticated;

create or replace function public.nexus_write_audit_log()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_old jsonb; v_new jsonb; v_row jsonb; v_id text; v_label text;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old) - 'email' - 'phone' - 'message' - 'client_notes' - 'access_token' - 'refresh_token'; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new) - 'email' - 'phone' - 'message' - 'client_notes' - 'access_token' - 'refresh_token'; end if;
  v_row := coalesce(v_new,v_old);
  v_id := coalesce(v_row->>'id',v_row->>'order_id',v_row->>'user_id');
  v_label := coalesce(v_row->>'order_number',v_row->>'full_name',v_row->>'business_name',v_row->>'title',v_row->>'service_name',v_id);
  insert into public.nexus_audit_log(actor_id,actor_email,action,entity_table,record_id,record_label,old_data,new_data)
  values (coalesce(auth.uid(), nullif(v_row->>'invited_by','')::uuid, nullif(v_row->>'user_id','')::uuid),coalesce(auth.jwt()->>'email',v_row->>'email'),tg_op,tg_table_name,v_id,v_label,
    case when v_old is null then null else v_old - 'password' - 'access_token' - 'refresh_token' end,
    case when v_new is null then null else v_new - 'password' - 'access_token' - 'refresh_token' end);
  if tg_op = 'DELETE' then return old; else return new; end if;
end; $$;

-- Capture operational changes. Audit log is append-only for authenticated users.
do $$ declare t text; begin
  foreach t in array array['client_enquiries','client_orders','client_tasks','client_enquiry_messages','client_profiles','order_payments','nexus_team_members'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop trigger if exists nexus_audit_%I on public.%I',t,t);
      execute format('create trigger nexus_audit_%I after insert or update or delete on public.%I for each row execute function public.nexus_write_audit_log()',t,t);
    end if;
  end loop;
end $$;

revoke all on function public.nexus_write_audit_log() from public, anon, authenticated;
commit;
