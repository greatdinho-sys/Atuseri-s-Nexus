-- ATUSERI'S NEXUS: scholarship revocation audit, Nigerian holiday calendar,
-- monthly training schedule support, and learner session access revocation.
begin;

alter table public.scholarship_requests drop constraint if exists scholarship_requests_status_check;
alter table public.scholarship_requests add constraint scholarship_requests_status_check
  check (status in ('Pending Review','Approved','Rejected','Revoked'));

create table if not exists public.scholarship_revocation_audit (
  id uuid primary key default gen_random_uuid(),
  scholarship_request_id uuid not null references public.scholarship_requests(id) on delete restrict,
  learner_email text not null,
  programme_key text not null,
  reason text not null,
  revoked_by uuid not null references auth.users(id),
  revoked_at timestamptz not null default now()
);
alter table public.scholarship_revocation_audit enable row level security;
drop policy if exists "Nexus admin reads scholarship revocation audit" on public.scholarship_revocation_audit;
create policy "Nexus admin reads scholarship revocation audit"
on public.scholarship_revocation_audit for select to authenticated
using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);

create or replace function public.admin_revoke_scholarship(p_request_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_request public.scholarship_requests%rowtype;
  v_admin uuid := auth.uid();
begin
  if v_admin is distinct from '989014d1-a958-4915-8652-d1637626e50a'::uuid then
    raise exception 'Not authorised to revoke scholarships.';
  end if;
  if nullif(trim(p_reason),'') is null then raise exception 'A revocation reason is required.'; end if;
  select * into v_request from public.scholarship_requests where id = p_request_id for update;
  if not found then raise exception 'Scholarship request not found.'; end if;
  if v_request.status <> 'Approved' then raise exception 'Only an approved scholarship can be revoked.'; end if;

  insert into public.scholarship_revocation_audit
    (scholarship_request_id, learner_email, programme_key, reason, revoked_by)
  values (v_request.id, v_request.learner_email, v_request.programme_key, trim(p_reason), v_admin);

  update public.scholarship_requests set status = 'Revoked',
    decision_notes = concat_ws(E'\n', nullif(decision_notes,''), 'Revoked: ' || trim(p_reason)),
    reviewed_by = v_admin, reviewed_at = now()
  where id = v_request.id;

  update public.scholarship_codes set is_active = false
  where id = v_request.code_id and is_active = true;

  update public.training_enrolments set status = 'Cancelled',
    updated_at = now()
  where lower(learner_email) = lower(v_request.learner_email)
    and programme_key = v_request.programme_key
    and order_id = v_request.order_id
    and status <> 'Cancelled';

  return jsonb_build_object('success', true, 'request_id', v_request.id);
end;
$$;
revoke all on function public.admin_revoke_scholarship(uuid,text) from public;
grant execute on function public.admin_revoke_scholarship(uuid,text) to authenticated;

create table if not exists public.nigerian_public_holidays (
  holiday_date date primary key,
  name text not null,
  source text,
  created_at timestamptz not null default now()
);
alter table public.nigerian_public_holidays enable row level security;
drop policy if exists "Nexus admin manages Nigerian public holidays" on public.nigerian_public_holidays;
create policy "Nexus admin manages Nigerian public holidays"
on public.nigerian_public_holidays for all to authenticated
using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid)
with check (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);
drop policy if exists "Authenticated users read Nigerian public holidays" on public.nigerian_public_holidays;
create policy "Authenticated users read Nigerian public holidays"
on public.nigerian_public_holidays for select to authenticated using (true);

-- Fixed-date national holidays for 2027. Add government-announced observed dates
-- and movable holidays (Eid, Easter, etc.) using the admin holiday controls.
insert into public.nigerian_public_holidays(holiday_date,name,source) values
 ('2027-01-01','New Year''s Day','Fixed-date national public holiday'),
 ('2027-05-01','Workers'' Day','Fixed-date national public holiday'),
 ('2027-06-12','Democracy Day','Fixed-date national public holiday'),
 ('2027-10-01','Independence Day','Fixed-date national public holiday'),
 ('2027-12-25','Christmas Day','Fixed-date national public holiday'),
 ('2027-12-26','Boxing Day','Fixed-date national public holiday')
on conflict (holiday_date) do nothing;

-- Ensure cancelled enrolments no longer expose sessions or lessons to learners.
drop policy if exists "Learners read own training sessions" on public.training_sessions;
create policy "Learners read own training sessions" on public.training_sessions
for select to authenticated using (
  exists(select 1 from public.training_enrolments e
    where (e.user_id = auth.uid() or lower(e.learner_email) = lower(coalesce(auth.jwt() ->> 'email','')))
      and e.programme_key = training_sessions.programme_key
      and e.status <> 'Cancelled'
      and (training_sessions.enrolment_id is null or training_sessions.enrolment_id = e.id)
      and (training_sessions.cohort_id is null or training_sessions.cohort_id = e.cohort_id))
);
drop policy if exists "Learners read published lessons" on public.training_lessons;
create policy "Learners read published lessons" on public.training_lessons
for select to authenticated using (
  is_published = true and exists(select 1 from public.training_enrolments e
    where (e.user_id = auth.uid() or lower(e.learner_email) = lower(coalesce(auth.jwt() ->> 'email','')))
      and e.programme_key = training_lessons.programme_key
      and e.status <> 'Cancelled')
);

commit;
