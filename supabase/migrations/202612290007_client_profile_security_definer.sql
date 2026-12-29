-- Ensure every authenticated client can obtain their own profile without a
-- direct browser INSERT. The SECURITY DEFINER function performs the insert
-- server-side while deriving the identity exclusively from auth.uid().
begin;

create or replace function public.ensure_client_profile()
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile_id uuid;
  v_user_email text;
  v_metadata jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to create a client profile.';
  end if;

  select id into v_profile_id
  from public.client_profiles
  where user_id = v_user_id
  order by created_at asc
  limit 1;

  if v_profile_id is not null then
    return v_profile_id;
  end if;

  select email, raw_user_meta_data
    into v_user_email, v_metadata
  from auth.users
  where id = v_user_id;

  insert into public.client_profiles
    (user_id, full_name, business_name, email, phone, status)
  values
    (v_user_id,
     coalesce(nullif(trim(v_metadata->>'full_name'), ''), nullif(v_user_email, ''), 'Client'),
     nullif(trim(v_metadata->>'business_name'), ''),
     v_user_email,
     nullif(trim(v_metadata->>'phone'), ''),
     'Active')
  returning id into v_profile_id;

  return v_profile_id;
end;
$$;

revoke all on function public.ensure_client_profile() from public, anon;
grant execute on function public.ensure_client_profile() to authenticated;

-- Create profiles automatically at sign-up, including accounts that require
-- email confirmation before the first sign-in.
create or replace function public.handle_new_client_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not exists (select 1 from public.client_profiles where user_id = new.id) then
    insert into public.client_profiles
      (user_id, full_name, business_name, email, phone, status)
    values
      (new.id,
       coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), nullif(new.email, ''), 'Client'),
       nullif(trim(new.raw_user_meta_data->>'business_name'), ''),
       new.email,
       nullif(trim(new.raw_user_meta_data->>'phone'), ''),
       'Active');
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_client_profile on auth.users;
create trigger on_auth_user_created_client_profile
after insert on auth.users
for each row execute function public.handle_new_client_user();

commit;
