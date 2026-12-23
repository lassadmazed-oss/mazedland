-- Undo 0238: back to the 0222 analytics_marketplace (same JSON, slower), and drop its two indexes.
-- Run statement by statement, outside a transaction (DROP INDEX CONCURRENTLY).
-- The function itself: re-run the « 4. analytics_marketplace » block of
-- supabase/migrations/0222_price_on_request.sql.
drop index concurrently if exists public.site_events_listing_view_idx;
drop index concurrently if exists public.activity_log_moderation_idx;
notify pgrst, 'reload schema';
