-- Campus Hunt initial schema (Issue #8)
-- Privacy invariant (R-P2): never store raw GPS tracks; only match summaries and high-level events.

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) between 1 and 24),
  created_at timestamptz not null default now()
);

create table if not exists public.maps (
  id text primary key,
  name text not null,
  version text not null,
  geojson jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  code text not null check (char_length(code) = 6),
  mode text not null check (mode in ('hide_seek', 'team_battle', 'solo')),
  scope text not null,
  map_id text not null references public.maps(id),
  config jsonb not null,
  started_at timestamptz not null,
  ended_at timestamptz not null default now(),
  winner text not null
);

create index if not exists idx_matches_ended_at on public.matches (ended_at);

create table if not exists public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null,
  display_name text not null check (char_length(display_name) between 1 and 24),
  role text not null,
  team text not null,
  kills int not null default 0 check (kills >= 0),
  deaths int not null default 0 check (deaths >= 0),
  shots int not null default 0 check (shots >= 0),
  hits int not null default 0 check (hits >= 0),
  damage int not null default 0 check (damage >= 0),
  survived_seconds int not null default 0 check (survived_seconds >= 0),
  primary key (match_id, player_id)
);

create index if not exists idx_match_players_player_id on public.match_players (player_id);

create table if not exists public.match_events (
  id bigserial primary key,
  match_id uuid not null references public.matches(id) on delete cascade,
  t_ms int not null check (t_ms >= 0),
  type text not null check (type in ('kill', 'pickup', 'pass', 'reveal', 'phase')),
  payload jsonb not null default '{}'::jsonb
);

create index if not exists idx_match_events_match_id on public.match_events (match_id);

-- Row-Level Security on all tables (writes strictly via Worker service_role secret)
alter table public.profiles enable row level security;
alter table public.maps enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_events enable row level security;

revoke all on public.profiles, public.matches, public.match_players, public.match_events from anon, authenticated;

create policy "maps_public_read"
  on public.maps
  for select
  to anon, authenticated
  using (true);

-- Public aggregated leaderboard view (no PII, no raw match_events)
create or replace view public.leaderboard as
select
  mp.player_id,
  max(mp.display_name) as display_name,
  count(*)::int as matches_played,
  sum(mp.kills)::int as total_kills,
  sum(mp.deaths)::int as total_deaths,
  sum(mp.shots)::int as total_shots,
  sum(mp.hits)::int as total_hits,
  case
    when sum(mp.shots) > 0
      then round((sum(mp.hits)::numeric / sum(mp.shots)::numeric) * 100, 1)
    else 0.0
  end as accuracy_pct,
  sum(mp.damage)::int as total_damage,
  sum(mp.survived_seconds)::int as total_survived_seconds
from public.match_players mp
group by mp.player_id
order by total_kills desc, accuracy_pct desc, total_survived_seconds desc;

grant select on public.leaderboard to anon, authenticated;
