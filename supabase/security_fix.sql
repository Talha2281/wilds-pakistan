-- Wild Pakistan - security hardening. Run ONCE in Supabase -> SQL Editor (after schema.sql).
-- Safe to re-run.

-- 1. Player emails must never be publicly readable --------------------------
drop policy if exists "Anyone can read ranger profiles" on public.player_profiles;
drop policy if exists "Players can insert own profile" on public.player_profiles;
drop policy if exists "Players can update profile" on public.player_profiles;
-- (no policies left = the public key cannot read or change profiles directly;
--  the signup/login/xp functions below run as the owner and still work)

drop policy if exists "Anyone can read feedback summaries" on public.player_feedback;
-- feedback holds user_email, so it is now write-only for players; read it in the dashboard.

-- 2. Leaderboard: sane limits so fake scores and junk are rejected ------------
drop policy if exists "Anyone can submit leaderboard score" on public.leaderboard_entries;
create policy "Anyone can submit leaderboard score"
  on public.leaderboard_entries
  for insert
  with check (
    score between 0 and 250000
    and char_length(player_name) between 1 and 32
    and char_length(summary) <= 400
    and elapsed_sec between 0 and 7200
    and mode in ('survive', 'ranger', 'jungle_expedition', 'photo_safari', 'wild_life', 'ranger_patrol')
  );

-- 3. XP sync: a player can only raise XP by a bounded amount per call ---------
create or replace function public.sync_player_xp(
  p_id text,
  p_email text,
  p_xp integer,
  p_skins jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  update public.player_accounts
  set
    xp = greatest(xp, least(greatest(0, coalesce(p_xp, 0)), xp + 3000)),
    equipped_skins = coalesce(p_skins, equipped_skins),
    updated_at = now()
  where id = p_id and email = v_email;

  update public.player_profiles
  set
    xp = greatest(xp, least(greatest(0, coalesce(p_xp, 0)), xp + 3000)),
    equipped_skins = coalesce(p_skins, equipped_skins),
    updated_at = now()
  where id = p_id and email = v_email;
end;
$$;

grant execute on function public.sync_player_xp(text, text, integer, jsonb) to anon, authenticated;
