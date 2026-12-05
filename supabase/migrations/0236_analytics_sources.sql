-- 0236 — where the visitors come from, counted by the site (owner's plan, 2026-12-05).
--
-- The console's « Sources » read Google's report only, which waits for the
-- visitor's yes and showed « direct » for nearly everyone. Since this change
-- the first page of a visit carries where it came from (site_events page_view,
-- params: land, src, paid, ref, utm_source, utm_medium, utm_campaign —
-- src/lib/analytics/source.ts), and this function groups the period's
-- visitors by it:
--
--   channels       each visitor once, by the channel of their first landing in
--                  the period, with how many of them opened an annonce and how
--                  many asked for a number or wrote (phone_reveal, contact_*)
--   campaigns      the utm_* words, for links the owner tagged
--   referrers      the sites (hosts) that sent visitors
--   landing_pages  the pages visits started on
--   daily          visitors per day and channel (each visitor once a day)
--   visitors       every visitor of the period, with_source those with a landing
--                  — the rest came before the sources were counted
--
-- Aggregates only; service role only, like the other analytics_* functions.
-- Rollback: supabase/rollbacks/0236_analytics_sources.down.sql. Idempotent.

create or replace function public.analytics_sources(p_from timestamptz, p_to timestamptz, p_limit int default 10)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with pv as (
    select visitor_key, params, path, created_at
      from public.site_events
     where name = 'page_view' and created_at >= p_from and created_at < p_to and visitor_key is not null
  ),
  landed as (
    select visitor_key, params, path, created_at from pv where params ? 'src'
  ),
  first_touch as (
    select distinct on (visitor_key) visitor_key, params->>'src' as src, params ? 'paid' as paid, params, path
      from landed
     order by visitor_key, created_at
  ),
  acted as (
    select visitor_key,
           bool_or(name = 'listing_view') as viewed,
           bool_or(name in ('phone_reveal', 'contact_call', 'contact_whatsapp', 'contact_email', 'visit_request', 'offer_send', 'price_question')) as contacted
      from public.site_events
     where created_at >= p_from and created_at < p_to and visitor_key is not null
       and name in ('listing_view', 'phone_reveal', 'contact_call', 'contact_whatsapp', 'contact_email', 'visit_request', 'offer_send', 'price_question')
     group by visitor_key
  ),
  per_day as (
    select distinct on (visitor_key, public._tn_day(created_at)) public._tn_day(created_at) as day, params->>'src' as src
      from landed
     order by visitor_key, public._tn_day(created_at), created_at
  ),
  lim as (select greatest(1, least(coalesce(p_limit, 10), 100)) as n)
  select jsonb_build_object(
    'visitors',    (select count(distinct visitor_key) from pv),
    'with_source', (select count(*) from first_touch),
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object('src', src, 'visitors', n, 'paid', paid, 'viewed', viewed, 'contacted', contacted) order by n desc, src)
        from (select f.src, count(*)::int as n, count(*) filter (where f.paid)::int as paid,
                     count(*) filter (where a.viewed)::int as viewed, count(*) filter (where a.contacted)::int as contacted
                from first_touch f left join acted a using (visitor_key)
               group by f.src) c), '[]'::jsonb),
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'medium', medium, 'campaign', campaign, 'visitors', n, 'contacted', contacted) order by n desc)
        from (select f.params->>'utm_source' as source, f.params->>'utm_medium' as medium, f.params->>'utm_campaign' as campaign,
                     count(*)::int as n, count(*) filter (where a.contacted)::int as contacted
                from first_touch f left join acted a using (visitor_key)
               where f.params ? 'utm_source' or f.params ? 'utm_medium' or f.params ? 'utm_campaign'
               group by 1, 2, 3
               order by 4 desc
               limit (select n from lim)) x), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(jsonb_build_object('host', host, 'src', src, 'visitors', n) order by n desc)
        from (select f.params->>'ref' as host, f.src, count(*)::int as n
                from first_touch f
               where f.params ? 'ref'
               group by 1, 2
               order by 3 desc
               limit (select n from lim)) x), '[]'::jsonb),
    'landing_pages', coalesce((
      select jsonb_agg(jsonb_build_object('path', path, 'visitors', n) order by n desc)
        from (select f.path, count(*)::int as n
                from first_touch f
               where f.path is not null
               group by 1
               order by 2 desc
               limit (select n from lim)) x), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'src', src, 'visitors', n) order by day, src)
        from (select day, src, count(*)::int as n from per_day group by 1, 2) d), '[]'::jsonb)
  );
$$;

revoke execute on function public.analytics_sources(timestamptz, timestamptz, int) from public, anon, authenticated;
grant execute on function public.analytics_sources(timestamptz, timestamptz, int) to service_role;

-- The page views that opened a visit, found without reading every page view.
create index if not exists site_events_landing_idx on public.site_events (created_at) where name = 'page_view' and params ? 'src';

notify pgrst, 'reload schema';
