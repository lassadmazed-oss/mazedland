-- ============================================================================
-- 0233 · How many annonces each governorate has online, counted in SQL
--
-- The home page's map of Tunisia (HomeMap, src/lib/home/feed.ts) read one row
-- per annonce online and counted them in the code. PostgREST hands back 1 000
-- rows at most, whatever the query asks: with 2 515 annonces online
-- (2026-12-01) the map showed six governorates adding up to exactly 1 000 —
-- Ariana 592, Ben Arous 200, Bizerte 190, Gabès 14, Béja 3, Gafsa 1 — and
-- Tunis, Nabeul, Sfax, Sousse… were not on it. The owner: « put every
-- governorate on it, we have 3 000 ».
--
-- One row per governorate, whatever the size of the catalogue. Read by the
-- server only (service role), like the rest of the home feed.
-- ============================================================================

create or replace function public.published_counts_by_governorate()
returns table (governorate text, n bigint)
language sql
stable
set search_path = public
as $$
  select l.governorate, count(*)::bigint
  from public.listings l
  where l.status = 'published'
    and l.governorate is not null
  group by l.governorate
$$;

revoke all on function public.published_counts_by_governorate() from public, anon, authenticated;
grant execute on function public.published_counts_by_governorate() to service_role;

notify pgrst, 'reload schema';
