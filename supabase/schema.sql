-- Partidas, preferencias y ajustes de cada cuenta.
-- El invitado no usa sesión anónima: sin cuenta, las partidas se guardan en el navegador.
-- Deja desactivado Authentication > Providers > Anonymous sign-ins.
-- Aplica también supabase/security.sql. Solo una cuenta real puede leer o escribir sus filas.

create table if not exists public.games (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  payload jsonb not null,
  saved_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.user_state (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  max_games integer not null default 10 check (max_games in (10, 20, 50)),
  settings jsonb not null default '{}'::jsonb,
  tutorial_seen text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists games_user_saved_at_idx
  on public.games (user_id, saved_at desc);

alter table public.games enable row level security;
alter table public.user_state enable row level security;

revoke all on public.games from anon, authenticated;
revoke all on public.user_state from anon, authenticated;
grant select, insert, update, delete on public.games to authenticated;
grant select, insert, update, delete on public.user_state to authenticated;

drop policy if exists games_own_rows on public.games;
create policy games_own_rows
  on public.games
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists user_state_own_rows on public.user_state;
create policy user_state_own_rows
  on public.user_state
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
