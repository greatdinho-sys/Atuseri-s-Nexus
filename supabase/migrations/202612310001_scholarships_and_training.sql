-- ATUSERI'S NEXUS: scholarship review and training workspace foundation.
-- Apply after the existing 20261229/20261230 migrations.
begin;

create table if not exists public.scholarship_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  learner_email text not null,
  programme_key text not null,
  expires_at timestamptz,
  is_active boolean not null default true,
  used_at timestamptz,
  used_by uuid references auth.users(id) on delete set null,
  redeemed_email text,
  issued_by uuid not null,
  created_at timestamptz not null default now(),
  constraint scholarship_codes_programme_key_check check (programme_key like 'training-%')
);
create index if not exists scholarship_codes_email_programme_idx on public.scholarship_codes(lower(learner_email), programme_key);

create table if not exists public.scholarship_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.client_orders(id) on delete cascade,
  code_id uuid not null references public.scholarship_codes(id),
  learner_user_id uuid references auth.users(id) on delete set null,
  learner_email text not null,
  learner_name text not null,
  learner_phone text not null,
  learner_business_name text,
  programme_key text not null,
  status text not null default 'Pending Review' check (status in ('Pending Review','Approved','Rejected')),
  decision_notes text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists scholarship_requests_status_created_idx on public.scholarship_requests(status, created_at desc);

create table if not exists public.training_programmes (
  id uuid primary key default gen_random_uuid(),
  programme_key text not null unique,
  title text not null,
  description text,
  duration text,
  price numeric(12,2) not null default 150000,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.training_programmes(programme_key,title,description,duration,price) values
 ('training-cx','Customer Experience Management','Practical customer experience, service quality and customer retention.','To be confirmed',150000),
 ('training-email','Email Management & Marketing','Professional inbox management, correspondence and email workflows.','To be confirmed',150000),
 ('training-calendar','Calendar & Appointment Management','Scheduling, appointment coordination and meeting administration.','To be confirmed',150000),
 ('training-admin','Virtual Administrative Support','Practical administrative support, documentation and office workflows.','To be confirmed',150000),
 ('training-operations','Business Data & Operations','Business records, data organisation and operational coordination.','To be confirmed',150000),
 ('training-professional','Professional Administrative Skills','Core professional administrative and workplace skills.','To be confirmed',150000)
on conflict(programme_key) do nothing;

create table if not exists public.training_enrolments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  learner_email text not null,
  client_profile_id uuid references public.client_profiles(id) on delete set null,
  order_id uuid references public.client_orders(id) on delete set null,
  programme_key text not null references public.training_programmes(programme_key),
  enrolment_type text not null default 'individual' check (enrolment_type in ('individual','group')),
  delivery_modes text[] not null default array['live_zoom','recorded'],
  cohort_name text,
  status text not null default 'Awaiting Onboarding' check (status in ('Awaiting Onboarding','Scheduled','Active','On Hold','Completed','Cancelled')),
  starts_at timestamptz,
  completed_at timestamptz,
  progress_percent integer not null default 0 check (progress_percent between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(learner_email, order_id, programme_key)
);
create index if not exists training_enrolments_user_idx on public.training_enrolments(user_id, created_at desc);
create index if not exists training_enrolments_email_idx on public.training_enrolments(lower(learner_email), created_at desc);

create table if not exists public.training_cohorts (
  id uuid primary key default gen_random_uuid(),
  programme_key text not null references public.training_programmes(programme_key) on delete cascade,
  cohort_name text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  capacity integer check (capacity is null or capacity > 0),
  status text not null default 'Planned' check (status in ('Planned','Open','In Progress','Completed','Cancelled')),
  created_at timestamptz not null default now()
);

alter table public.training_enrolments add column if not exists cohort_id uuid references public.training_cohorts(id) on delete set null;

create table if not exists public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  programme_key text not null references public.training_programmes(programme_key) on delete cascade,
  cohort_id uuid references public.training_cohorts(id) on delete cascade,
  enrolment_id uuid references public.training_enrolments(id) on delete cascade,
  session_title text not null,
  delivery_mode text not null check (delivery_mode in ('live_zoom','recorded')),
  zoom_url text,
  recording_url text,
  starts_at timestamptz,
  duration_minutes integer,
  created_at timestamptz not null default now()
);

create table if not exists public.training_lessons (
  id uuid primary key default gen_random_uuid(),
  programme_key text not null references public.training_programmes(programme_key) on delete cascade,
  title text not null,
  description text,
  content_url text,
  sort_order integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.scholarship_codes enable row level security;
alter table public.scholarship_requests enable row level security;
alter table public.training_programmes enable row level security;
alter table public.training_enrolments enable row level security;
alter table public.training_cohorts enable row level security;
alter table public.training_sessions enable row level security;
alter table public.training_lessons enable row level security;

drop policy if exists "Nexus admin manages scholarship codes" on public.scholarship_codes;
create policy "Nexus admin manages scholarship codes" on public.scholarship_codes for all to authenticated
using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid)
with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid and issued_by = auth.uid());
drop policy if exists "Nexus admin reads scholarship requests" on public.scholarship_requests;
create policy "Nexus admin reads scholarship requests" on public.scholarship_requests for select to authenticated
using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Learners read own scholarship requests" on public.scholarship_requests;
create policy "Learners read own scholarship requests" on public.scholarship_requests for select to authenticated
using (learner_user_id = auth.uid() or lower(learner_email) = lower(coalesce(auth.jwt() ->> 'email','')));
drop policy if exists "Public reads active training programmes" on public.training_programmes;
create policy "Public reads active training programmes" on public.training_programmes for select to anon, authenticated using (is_active = true or auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Nexus admin manages training programmes" on public.training_programmes;
create policy "Nexus admin manages training programmes" on public.training_programmes for all to authenticated
using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid)
with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Learners read own training enrolments" on public.training_enrolments;
create policy "Learners read own training enrolments" on public.training_enrolments for select to authenticated using (user_id = auth.uid() or lower(learner_email) = lower(coalesce(auth.jwt() ->> 'email','')));
drop policy if exists "Nexus admin manages training enrolments" on public.training_enrolments;
create policy "Nexus admin manages training enrolments" on public.training_enrolments for all to authenticated
using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid)
with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Learners read published lessons" on public.training_lessons;
create policy "Learners read published lessons" on public.training_lessons for select to authenticated using (is_published = true and exists(select 1 from public.training_enrolments e where (e.user_id = auth.uid() or lower(e.learner_email) = lower(coalesce(auth.jwt() ->> 'email',''))) and e.programme_key = training_lessons.programme_key));
drop policy if exists "Nexus admin manages training lessons" on public.training_lessons;
create policy "Nexus admin manages training lessons" on public.training_lessons for all to authenticated using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid) with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Learners read own training cohorts" on public.training_cohorts;
create policy "Learners read own training cohorts" on public.training_cohorts for select to authenticated using (exists(select 1 from public.training_enrolments e where (e.user_id = auth.uid() or lower(e.learner_email) = lower(coalesce(auth.jwt() ->> 'email',''))) and e.cohort_id = training_cohorts.id));
drop policy if exists "Nexus admin manages training cohorts" on public.training_cohorts;
create policy "Nexus admin manages training cohorts" on public.training_cohorts for all to authenticated using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid) with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Learners read own training sessions" on public.training_sessions;
create policy "Learners read own training sessions" on public.training_sessions for select to authenticated using (exists(select 1 from public.training_enrolments e where (e.user_id = auth.uid() or lower(e.learner_email) = lower(coalesce(auth.jwt() ->> 'email',''))) and e.programme_key = training_sessions.programme_key and (training_sessions.enrolment_id is null or training_sessions.enrolment_id = e.id) and (training_sessions.cohort_id is null or training_sessions.cohort_id = e.cohort_id)));
drop policy if exists "Nexus admin manages training sessions" on public.training_sessions;
create policy "Nexus admin manages training sessions" on public.training_sessions for all to authenticated using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid) with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);

create or replace function public.submit_scholarship_request(
  p_code text,
  p_programme_key text,
  p_full_name text,
  p_email text,
  p_phone text,
  p_business_name text default null,
  p_client_notes text default null
) returns jsonb
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare
  v_email text := lower(trim(p_email));
  v_code public.scholarship_codes%rowtype;
  v_programme public.training_programmes%rowtype;
  v_order_id uuid;
  v_enquiry_id uuid;
  v_order_number text;
  v_request_id uuid;
begin
  if nullif(trim(p_full_name),'') is null then raise exception 'Enter the learner full name.'; end if;
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid learner email address.'; end if;
  if nullif(trim(p_phone),'') is null then raise exception 'A phone number is required.'; end if;
  if p_programme_key not like 'training-%' then raise exception 'Scholarship codes apply to professional training only.'; end if;
  select * into v_programme from public.training_programmes where programme_key = p_programme_key and is_active = true;
  if not found then raise exception 'This training programme is not available.'; end if;
  select * into v_code from public.scholarship_codes where upper(code) = upper(trim(p_code)) and is_active = true and issued_by = '989014d1-a958-4915-8652-d1637626e50a'::uuid for update;
  if not found then raise exception 'This scholarship code is not valid.'; end if;
  if v_code.used_at is not null then raise exception 'This scholarship code has already been used.'; end if;
  if v_code.expires_at is not null and v_code.expires_at < now() then raise exception 'This scholarship code has expired.'; end if;
  if lower(v_code.learner_email) <> v_email then raise exception 'This scholarship code was issued to a different email address.'; end if;
  if v_code.programme_key <> p_programme_key then raise exception 'This scholarship code is not assigned to the selected programme.'; end if;

  insert into public.client_enquiries(full_name,business_name,email,phone,service_required,message)
  values(trim(p_full_name),coalesce(nullif(trim(p_business_name),''),'Not provided'),v_email,trim(p_phone),v_programme.title,
    'SCHOLARSHIP REQUEST' || E'\nProgramme: ' || v_programme.title || E'\nCode: ' || upper(trim(p_code)) || E'\n' || coalesce(trim(p_client_notes),''))
  returning id into v_enquiry_id;
  v_order_number := 'ANX-SCH-' || to_char(now() at time zone 'UTC','YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.client_orders(client_enquiry_id,order_number,status,original_total,client_notes)
  values(v_enquiry_id,v_order_number,'Pending Scholarship Review',v_programme.price,nullif(trim(p_client_notes),'')) returning id into v_order_id;
  insert into public.client_order_items(order_id,catalogue_key,item_name,category,quantity,unit_price,line_total)
  values(v_order_id,p_programme_key,v_programme.title,'Professional Training',1,v_programme.price,v_programme.price);
  insert into public.scholarship_requests(order_id,code_id,learner_email,learner_name,learner_phone,learner_business_name,programme_key)
  values(v_order_id,v_code.id,v_email,trim(p_full_name),trim(p_phone),nullif(trim(p_business_name),''),p_programme_key) returning id into v_request_id;
  update public.scholarship_codes set used_at=now(),redeemed_email=v_email where id=v_code.id;
  return jsonb_build_object('success',true,'request_id',v_request_id,'order_id',v_order_id,'order_number',v_order_number,'status','Pending Scholarship Review');
end;
$$;
revoke all on function public.submit_scholarship_request(text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_scholarship_request(text,text,text,text,text,text,text) to service_role;

create or replace function public.admin_review_scholarship_request(p_request_id uuid,p_decision text,p_notes text,p_admin_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_req public.scholarship_requests%rowtype;
begin
 if p_admin_id is distinct from '989014d1-a958-4915-8652-d1637626e50a'::uuid then raise exception 'Administrator access required.'; end if;
 if p_decision not in ('Approved','Rejected') then raise exception 'Choose Approved or Rejected.'; end if;
 select * into v_req from public.scholarship_requests where id=p_request_id for update;
 if not found then raise exception 'Scholarship request not found.'; end if;
 if v_req.status <> 'Pending Review' then raise exception 'This scholarship request has already been reviewed.'; end if;
 if p_decision='Rejected' and nullif(trim(coalesce(p_notes,'')),'') is null then raise exception 'Enter a reason for rejecting this request.'; end if;
 update public.scholarship_requests set status=p_decision,decision_notes=nullif(trim(p_notes),''),reviewed_by=p_admin_id,reviewed_at=now() where id=p_request_id;
 if p_decision='Approved' then
   update public.client_orders set status='Complimentary',approved_total=0,approved_at=now(),admin_notes=coalesce(nullif(trim(p_notes),''),admin_notes),updated_at=now() where id=v_req.order_id;
   insert into public.training_enrolments(user_id,learner_email,client_profile_id,order_id,programme_key,enrolment_type,delivery_modes,status)
   values(v_req.learner_user_id,v_req.learner_email,null,v_req.order_id,v_req.programme_key,'individual',array['live_zoom','recorded'],'Awaiting Onboarding')
   on conflict(learner_email,order_id,programme_key) do nothing;
 else
   update public.client_orders set status='Scholarship Rejected',admin_notes=coalesce(nullif(trim(p_notes),''),admin_notes),updated_at=now() where id=v_req.order_id;
 end if;
 insert into public.nexus_audit_log(actor_id,actor_email,action,entity_table,record_id,record_label,new_data)
 select p_admin_id,u.email,'Scholarship request ' || lower(p_decision),'scholarship_requests',v_req.id::text,v_req.learner_email,jsonb_build_object('decision',p_decision,'programme_key',v_req.programme_key,'notes',p_notes)
 from auth.users u where u.id=p_admin_id;
 return jsonb_build_object('success',true,'request_id',p_request_id,'decision',p_decision,'order_id',v_req.order_id);
end;
$$;
revoke all on function public.admin_review_scholarship_request(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.admin_review_scholarship_request(uuid,text,text,uuid) to service_role;

commit;

-- Keep scholarship review decisions in the existing protected audit history.
begin;
create or replace function public.audit_scholarship_code_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_actor_email text; v_action text;
begin
  select email into v_actor_email from auth.users where id=auth.uid();
  if tg_op='INSERT' then
    v_action := 'Scholarship code issued';
    insert into public.nexus_audit_log(actor_id,actor_email,action,entity_table,record_id,record_label,new_data)
    values(auth.uid(),v_actor_email,v_action,'scholarship_codes',new.id::text,new.code,jsonb_build_object('learner_email',new.learner_email,'programme_key',new.programme_key,'expires_at',new.expires_at));
    return new;
  elsif tg_op='UPDATE' and old.used_at is null and new.used_at is not null then
    insert into public.nexus_audit_log(actor_id,actor_email,action,entity_table,record_id,record_label,old_data,new_data)
    values(new.used_by,(select email from auth.users where id=new.used_by),'Scholarship code redeemed','scholarship_codes',new.id::text,new.code,jsonb_build_object('used_at',old.used_at),jsonb_build_object('used_at',new.used_at,'used_by',new.used_by,'redeemed_email',new.redeemed_email));
    return new;
  end if;
  return new;
end;
$$;
drop trigger if exists scholarship_code_audit_trigger on public.scholarship_codes;
create trigger scholarship_code_audit_trigger after insert or update on public.scholarship_codes
for each row execute function public.audit_scholarship_code_change();
commit;
