-- 0237 — the Overview's « Conversions », counted per visitor (2026-12-05).
--
-- The three tiles divided figures that came from different places, so they
-- read 1 169 % and 8 994 %:
--   « Taux de contact »          the contact_reveals table (every number shown)
--                                over listing_view events (then one visitor in six);
--   « Recherche → annonce »      every annonce opened, from anywhere, over the
--                                searches typed;
--   « Formulaire → publication » every annonce published (the team's imports
--                                and Prospection included) over the forms opened.
-- Since this function each one divides people by people from the same
-- site_events rows, so it reads « out of 100 who did A, how many did B »:
--
--   searchers / searchers_viewed      visitors who searched / of them, who
--                                     opened an annonce after their first search
--   viewers / viewers_contacted       visitors who opened an annonce / of them,
--                                     who asked for a number, wrote, asked for a
--                                     visit, made an offer or asked the price
--   form_started / form_sent /        people who opened the form for a new
--   form_published                    annonce / of them, who sent it / of them,
--                                     whose annonce went online (the
--                                     publish_listing event names the annonce)
--
-- Aggregates only; service role only, like the other analytics_* functions.
-- Rollback: supabase/rollbacks/0237_analytics_conversions.down.sql. Idempotent.

create or replace function public.analytics_conversions(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with per_visitor as (
    select visitor_key,
           min(created_at) filter (where name = 'search') as first_search,
           max(created_at) filter (where name = 'listing_view') as last_view,
           bool_or(name in ('phone_reveal', 'contact_call', 'contact_whatsapp', 'contact_email', 'visit_request', 'offer_send', 'price_question')) as contacted
      from public.site_events
     where created_at >= p_from and created_at < p_to and visitor_key is not null
       and name in ('search', 'listing_view', 'phone_reveal', 'contact_call', 'contact_whatsapp', 'contact_email', 'visit_request', 'offer_send', 'price_question')
     group by visitor_key
  ),
  form as (
    select coalesce(e.user_id::text, e.visitor_key) as who,
           bool_or(e.name = 'publish_start') as started,
           bool_or(e.name = 'publish_listing' and coalesce(e.params->>'mode', 'new') <> 'edit') as sent,
           bool_or(e.name = 'publish_listing' and coalesce(e.params->>'mode', 'new') <> 'edit' and l.published_at is not null) as published
      from public.site_events e
      left join public.listings l on l.id = e.listing_id and e.name = 'publish_listing'
     where e.created_at >= p_from and e.created_at < p_to
       and e.name in ('publish_start', 'publish_listing')
       and coalesce(e.user_id::text, e.visitor_key) is not null
     group by 1
  )
  select jsonb_build_object(
    'searchers',         (select count(*) from per_visitor where first_search is not null),
    'searchers_viewed',  (select count(*) from per_visitor where first_search is not null and last_view > first_search),
    'viewers',           (select count(*) from per_visitor where last_view is not null),
    'viewers_contacted', (select count(*) from per_visitor where last_view is not null and contacted),
    'form_started',      (select count(*) from form where started),
    'form_sent',         (select count(*) from form where started and sent),
    'form_published',    (select count(*) from form where started and published)
  );
$$;

revoke execute on function public.analytics_conversions(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.analytics_conversions(timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';
