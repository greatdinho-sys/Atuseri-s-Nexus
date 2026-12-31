-- Internal follow-up tasks are for administrators and assigned team members only.
-- The client portal no longer displays Tasks & Progress, so clients must not be
-- able to call the former client-facing task RPC directly.
revoke all on function public.get_my_client_tasks() from public, anon, authenticated;
