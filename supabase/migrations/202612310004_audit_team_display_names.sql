-- Human-readable names in the audit log and team directory.
begin;

alter table public.nexus_audit_log add column if not exists actor_name text;
alter table public.nexus_team_members add column if not exists display_name text;

-- Backfill historical audit actors from Supabase Auth metadata where possible.
update public.nexus_audit_log l
set actor_name = coalesce(
  nullif(u.raw_user_meta_data->>'full_name',''),
  nullif(u.raw_user_meta_data->>'name',''),
  nullif(u.raw_user_meta_data->>'display_name','')
)
from auth.users u
where l.actor_id = u.id and (l.actor_name is null or btrim(l.actor_name)='');

-- Keep the team directory's display name in sync when a team member updates their profile.
create or replace function public.nexus_sync_team_member_display_name()
returns trigger language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_name text;
begin
  v_name := coalesce(nullif(new.raw_user_meta_data->>'full_name',''), nullif(new.raw_user_meta_data->>'name',''), nullif(new.raw_user_meta_data->>'display_name',''));
  if v_name is not null then
    update public.nexus_team_members set display_name=v_name, user_id=new.id, updated_at=now()
    where lower(email)=lower(new.email);
  end if;
  return new;
end;
$$;
drop trigger if exists nexus_sync_team_member_display_name on auth.users;
create trigger nexus_sync_team_member_display_name
after insert or update of raw_user_meta_data on auth.users
for each row execute function public.nexus_sync_team_member_display_name();

-- Fill the actor's actual profile name on every subsequent audit event.
create or replace function public.nexus_set_audit_actor_name()
returns trigger language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_user auth.users%rowtype;
begin
  if new.actor_id is not null then
    select * into v_user from auth.users where id=new.actor_id;
    new.actor_name := coalesce(
      nullif(v_user.raw_user_meta_data->>'full_name',''),
      nullif(v_user.raw_user_meta_data->>'name',''),
      nullif(v_user.raw_user_meta_data->>'display_name',''),
      new.actor_name
    );
  end if;
  return new;
end;
$$;
drop trigger if exists nexus_set_audit_actor_name on public.nexus_audit_log;
create trigger nexus_set_audit_actor_name
before insert on public.nexus_audit_log
for each row execute function public.nexus_set_audit_actor_name();

commit;
