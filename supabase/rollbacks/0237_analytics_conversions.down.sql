-- Undo 0237: the Overview's conversions go back to dividing the KPI figures (src/components/admin/analytics/sections/Overview.tsx before 2026-12-05).
drop function if exists public.analytics_conversions(timestamptz, timestamptz);
notify pgrst, 'reload schema';
