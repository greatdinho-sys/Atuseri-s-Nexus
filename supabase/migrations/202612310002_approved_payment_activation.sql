-- Paystack links are generated only after administrator approval.
begin;
alter table public.order_payments add column if not exists authorization_url text;
alter table public.order_payments add column if not exists link_created_at timestamptz;
create index if not exists order_payments_order_status_idx on public.order_payments(order_id,status,created_at desc);

-- New self-registered identities do not receive portal access until an order
-- is approved and paid, or a scholarship request is approved.
create or replace function public.ensure_client_profile()
returns uuid language plpgsql security definer set search_path=public,auth as $$
declare v_user_id uuid := auth.uid(); v_profile_id uuid; v_email text; v_meta jsonb;
begin
 if v_user_id is null then raise exception 'Authentication is required.'; end if;
 select id into v_profile_id from public.client_profiles where user_id=v_user_id order by created_at asc limit 1;
 if v_profile_id is not null then return v_profile_id; end if;
 select email,raw_user_meta_data into v_email,v_meta from auth.users where id=v_user_id;
 insert into public.client_profiles(user_id,full_name,business_name,email,phone,status)
 values(v_user_id,coalesce(nullif(trim(v_meta->>'full_name'),''),v_email,'Client'),nullif(trim(v_meta->>'business_name'),''),v_email,nullif(trim(v_meta->>'phone'),''),'Pending Approval') returning id into v_profile_id;
 return v_profile_id;
end;
$$;
revoke all on function public.ensure_client_profile() from public,anon;
grant execute on function public.ensure_client_profile() to authenticated;

create or replace function public.handle_new_client_user()
returns trigger language plpgsql security definer set search_path=public,auth as $$
begin
 if not exists(select 1 from public.client_profiles where user_id=new.id) then
  insert into public.client_profiles(user_id,full_name,business_name,email,phone,status)
  values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),nullif(new.email,''),'Client'),nullif(trim(new.raw_user_meta_data->>'business_name'),''),new.email,nullif(trim(new.raw_user_meta_data->>'phone'),''),'Pending Approval');
 end if;
 return new;
end;
$$;
commit;
