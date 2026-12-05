-- Rollback of 0236 · the « Sources » function and its index go; the page views keep their landing fields (harmless).
drop function if exists public.analytics_sources(timestamptz, timestamptz, int);
drop index if exists public.site_events_landing_idx;

notify pgrst, 'reload schema';
