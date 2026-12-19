-- R-95: label test matches and exclude them from the public leaderboard view.
alter table public.matches
  add column if not exists is_test boolean not null default false;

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
join public.matches m on m.id = mp.match_id
where not m.is_test
group by mp.player_id
order by total_kills desc, accuracy_pct desc, total_survived_seconds desc;

grant select on public.leaderboard to anon, authenticated;
