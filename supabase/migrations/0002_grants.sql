-- Newer Supabase projects no longer grant table access to the API roles
-- automatically. RLS still decides which rows each therapist can touch.
grant select, insert, update, delete on public.therapy_sessions to authenticated;
grant all on public.therapy_sessions, public.game_states to service_role;
