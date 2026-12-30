-- ATUSERI'S NEXUS: safely mark the signed-in invitee's own team invitation as accepted.
create or replace function public.nexus_accept_team_invitation()
returns boolean
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt()->>'email', ''));
  v_updated integer := 0;
begin
  if v_user_id is null or v_email = '' then
    raise exception 'Authentication required.';
  end if;

  update public.nexus_team_members
  set accepted_at = coalesce(accepted_at, now()), updated_at = now()
  where user_id = v_user_id
    and lower(email) = v_email
    and is_active = true;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'No active team invitation was found for this account.';
  end if;
  return true;
end;
$$;

revoke all on function public.nexus_accept_team_invitation() from public, anon;
grant execute on function public.nexus_accept_team_invitation() to authenticated;
