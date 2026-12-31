-- Client workspace: expose only the signed-in client's own operational data.
begin;

alter table public.client_profiles add column if not exists country text;

create or replace function public.update_my_client_profile(
  p_full_name text,
  p_business_name text default null,
  p_phone text default null,
  p_country text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare v_profile public.client_profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if nullif(trim(coalesce(p_full_name,'')), '') is null then raise exception 'Full name is required.'; end if;
  update public.client_profiles
     set full_name=trim(p_full_name),
         business_name=nullif(trim(coalesce(p_business_name,'')),''),
         phone=nullif(trim(coalesce(p_phone,'')),''),
         country=nullif(trim(coalesce(p_country,'')),'' )
   where user_id=auth.uid()
   returning * into v_profile;
  if not found then raise exception 'Your client profile could not be found.'; end if;
  return jsonb_build_object('success',true,'full_name',v_profile.full_name,'business_name',v_profile.business_name,'phone',v_profile.phone,'country',v_profile.country);
end;
$$;
revoke all on function public.update_my_client_profile(text,text,text,text) from public, anon;
grant execute on function public.update_my_client_profile(text,text,text,text) to authenticated;

create or replace function public.get_my_client_tasks()
returns table(id uuid,title text,description text,due_date date,status text,priority text,client_enquiry_id uuid)
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select t.id,t.title,t.description,t.due_date,t.status,t.priority,t.client_enquiry_id
  from public.client_tasks t
  join public.client_enquiries e on e.id=t.client_enquiry_id
  where auth.uid() is not null
    and lower(e.email)=lower(coalesce(auth.jwt()->>'email',''))
  order by t.due_date asc nulls last, t.created_at desc;
$$;
revoke all on function public.get_my_client_tasks() from public, anon;
grant execute on function public.get_my_client_tasks() to authenticated;

create or replace function public.get_my_client_payments()
returns table(order_id uuid,order_number text,amount numeric,currency text,status text,payment_reference text,authorization_url text,created_at timestamptz,verified_at timestamptz)
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select o.id,o.order_number,p.amount,p.currency,p.status,p.payment_reference,p.authorization_url,p.created_at,p.verified_at
  from public.client_orders o
  join public.client_profiles cp on cp.id=o.client_profile_id
  join public.order_payments p on p.order_id=o.id
  where auth.uid() is not null and cp.user_id=auth.uid()
  order by p.created_at desc;
$$;
revoke all on function public.get_my_client_payments() from public, anon;
grant execute on function public.get_my_client_payments() to authenticated;

create or replace function public.get_my_client_services()
returns table(order_id uuid,order_number text,item_name text,service_status text,created_at timestamptz)
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select o.id,o.order_number,i.item_name,o.status,o.created_at
  from public.client_orders o
  join public.client_profiles cp on cp.id=o.client_profile_id
  join public.client_order_items i on i.order_id=o.id
  where auth.uid() is not null and cp.user_id=auth.uid()
    and lower(coalesce(i.category,'')) not like '%training%'
    and lower(coalesce(i.catalogue_key,'')) not like 'training-%'
    and o.status in ('Paid','Complimentary','Active','Completed','Onboarding','Awaiting Onboarding')
  order by o.created_at desc;
$$;
revoke all on function public.get_my_client_services() from public, anon;
grant execute on function public.get_my_client_services() to authenticated;

commit;
