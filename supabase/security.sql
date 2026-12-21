-- Solo las cuentas reales pueden leer o escribir sus filas.
-- Las sesiones anónimas quedan fuera, y el cliente nunca envía SQL.

alter table public.games
  drop constraint if exists games_id_format;
alter table public.games
  add constraint games_id_format check (id ~ '^[A-Za-z0-9_-]{1,80}$');

alter table public.games
  drop constraint if exists games_payload_size;
alter table public.games
  add constraint games_payload_size check (pg_column_size(payload) <= 200000);

alter table public.user_state
  drop constraint if exists user_state_settings_size;
alter table public.user_state
  add constraint user_state_settings_size check (pg_column_size(settings) <= 20000);

alter table public.user_state
  drop constraint if exists user_state_tutorial_len;
alter table public.user_state
  add constraint user_state_tutorial_len check (char_length(tutorial_seen) <= 40);

drop policy if exists games_real_accounts on public.games;
create policy games_real_accounts
  on public.games
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

drop policy if exists user_state_real_accounts on public.user_state;
create policy user_state_real_accounts
  on public.user_state
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
