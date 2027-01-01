-- ATUSERI'S NEXUS: unredeemed scholarship codes expire after five days by default.
-- Existing codes retain their current expiry; new inserts receive a five-day window.
begin;
alter table public.scholarship_codes
  alter column expires_at set default (now() + interval '5 days');
commit;
