-- Allow the configured administrator to permanently delete tasks, including completed tasks.
begin;

alter table public.client_tasks enable row level security;

drop policy if exists "Administrator can delete client tasks" on public.client_tasks;
create policy "Administrator can delete client tasks"
  on public.client_tasks
  for delete
  to authenticated
  using (auth.uid() = '989014d1-a958-4915-8652-d1637626e50a'::uuid);

commit;
