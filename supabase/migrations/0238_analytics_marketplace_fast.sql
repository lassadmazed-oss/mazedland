-- 0238 — « Statistiques » no longer times out on analytics_marketplace (2026-12-23).
--
-- The owner opened the console's Statistiques on 30 days and read « Les
-- chiffres n'ont pas pu être lus : analytics_marketplace: canceling statement
-- due to statement timeout ». The Overview asks ten figures at once, and the
-- API cuts every statement at 8 s. This one was the slowest (3.5 s on 30 days,
-- 5.9 s on 90 days on a cold cache, alone), for three reasons:
--
--   1. every category and every governorate counted its views, searches and
--      number reveals by scanning the period's whole list again (24 000
--      listing_view rows × 33 categories and governorates), and counted its
--      annonces with a scan of the listings table each;
--   2. the period's listing_view rows lie among 290 000 site_events: each one
--      read a page of its own from disk;
--   3. the moderation figures read 70 000 activity_log rows of 30 days to keep
--      17 000, among 800 000 page-view rows of the same days.
--
-- Now each source is read once and grouped (category × governorate), and two
-- small partial indexes hold what the function reads, so it no longer
-- visits the big tables' pages. Same JSON as before, key for key.
--
-- The indexes are built CONCURRENTLY (no write lock on two tables written on
-- every visit): run this file statement by statement, outside a transaction.
-- Rollback: supabase/rollbacks/0238_analytics_marketplace_fast.down.sql.
-- Idempotent.

-- The period's annonce views: date + annonce, nothing else to read.
create index concurrently if not exists site_events_listing_view_idx
  on public.site_events (created_at) include (listing_id)
  where name = 'listing_view';

-- The moderation actions only (about 600 a day among 27 000 log rows).
create index concurrently if not exists activity_log_moderation_idx
  on public.activity_log (created_at) include (action)
  where type = 'action' and (action like 'listing.submit.%' or action like 'admin.listing.%');

create or replace function public.analytics_marketplace(p_from timestamptz, p_to timestamptz, p_expiring_days integer default 7)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with ev as (
    -- Annonce pages opened in the period, per category and governorate.
    select l.category_id, l.governorate, count(*) as n
      from public.site_events e
      join public.listings l on l.id = e.listing_id
     where e.name = 'listing_view' and e.created_at >= p_from and e.created_at < p_to
     group by 1, 2
  ),
  srch as (
    select params->>'gov' as gov, count(*) as n
      from public.site_events
     where name in ('search', 'catalogue_view') and created_at >= p_from and created_at < p_to
       and coalesce(params->>'gov', '') <> ''
     group by 1
  ),
  rv as (
    select l.category_id, l.governorate, count(*) as n
      from public.contact_reveals r
      join public.listings l on l.id = r.listing_id
     where r.created_at >= p_from and r.created_at < p_to
     group by 1, 2
  ),
  lst as (
    -- Every annonce once: online now, published and created in the period.
    select category_id, governorate,
           count(*) filter (where status = 'published') as online,
           count(*) filter (where published_at >= p_from and published_at < p_to) as pub_n,
           count(*) filter (where created_at >= p_from and created_at < p_to) as new_n
      from public.listings
     group by 1, 2
  ),
  dem as (
    -- A demande counts once per governorate it names.
    select g.gov, count(distinct pr.id) as n
      from public.property_requests pr
      cross join lateral unnest(pr.governorates) as g(gov)
     where pr.created_at >= p_from and pr.created_at < p_to
     group by 1
  ),
  govs as (
    select governorate as gov from lst
    union
    select gov from srch
  )
  select jsonb_build_object(
    'by_status', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
        from (select status::text as status, count(*) as n from public.listings group by 1) s
    ),
    'by_deal', (
      select coalesce(jsonb_agg(jsonb_build_object('deal', deal_type, 'online', online, 'new', new_n, 'published', pub_n) order by deal_type), '[]'::jsonb)
        from (
          select deal_type,
                 count(*) filter (where status = 'published') as online,
                 count(*) filter (where created_at >= p_from and created_at < p_to) as new_n,
                 count(*) filter (where published_at >= p_from and published_at < p_to) as pub_n
            from public.listings
           group by 1
        ) x
    ),
    'by_category', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'slug', c.slug, 'label_fr', c.label_fr, 'label_ar', c.label_ar, 'kind', c.kind,
               'online', x.online, 'published', x.pub_n, 'new', x.new_n, 'views', x.views, 'reveals', x.reveals,
               'median_sale', x.med_sale, 'median_rent', x.med_rent
             ) order by x.online desc, x.pub_n desc, c.sort_order), '[]'::jsonb)
        from public.categories c
        join lateral (
          select coalesce((select sum(online) from lst where lst.category_id = c.id), 0)::bigint as online,
                 coalesce((select sum(pub_n) from lst where lst.category_id = c.id), 0)::bigint as pub_n,
                 coalesce((select sum(new_n) from lst where lst.category_id = c.id), 0)::bigint as new_n,
                 coalesce((select sum(n) from ev where ev.category_id = c.id), 0)::bigint as views,
                 coalesce((select sum(n) from rv where rv.category_id = c.id), 0)::bigint as reveals,
                 (select percentile_cont(0.5) within group (order by l.price) from public.listings l
                   where l.category_id = c.id and l.status = 'published' and l.deal_type = 'sale' and l.price > 0) as med_sale,
                 (select percentile_cont(0.5) within group (order by l.price) from public.listings l
                   where l.category_id = c.id and l.status = 'published' and l.deal_type = 'rent' and l.price > 0) as med_rent
        ) x on true
       -- The leaves only: a parent (« Résidentiel ») holds no annonce of its own.
       where c.is_active and not exists (select 1 from public.categories k where k.parent_id = c.id)
    ),
    'by_governorate', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'gov', g.gov, 'online', g.online, 'published', g.published, 'views', g.views,
               'searches', g.searches, 'reveals', g.reveals, 'demandes', g.demandes
             ) order by g.online desc, g.searches desc, g.gov), '[]'::jsonb)
        from (
          select govs.gov,
                 coalesce((select sum(online) from lst where lst.governorate = govs.gov), 0)::bigint as online,
                 coalesce((select sum(pub_n) from lst where lst.governorate = govs.gov), 0)::bigint as published,
                 coalesce((select sum(n) from ev where ev.governorate = govs.gov), 0)::bigint as views,
                 coalesce((select n from srch where srch.gov = govs.gov), 0)::bigint as searches,
                 coalesce((select sum(n) from rv where rv.governorate = govs.gov), 0)::bigint as reveals,
                 coalesce((select n from dem where dem.gov = govs.gov), 0)::bigint as demandes
            from govs
           where govs.gov is not null
        ) g
    ),
    'price_bands', (
      select coalesce(jsonb_agg(jsonb_build_object('category', slug, 'deal', deal_type, 'band', band, 'n', n) order by slug, deal_type, band), '[]'::jsonb)
        from (
          select c.slug, l.deal_type,
                 case when l.deal_type = 'rent' then
                   case when l.price < 300 then 1 when l.price < 600 then 2 when l.price < 1000 then 3 when l.price < 2000 then 4 else 5 end
                 else
                   case when l.price < 50000 then 1 when l.price < 100000 then 2 when l.price < 200000 then 3
                        when l.price < 400000 then 4 when l.price < 800000 then 5 else 6 end
                 end as band,
                 count(*) as n
            from public.listings l
            join public.categories c on c.id = l.category_id
           where l.status = 'published' and l.price > 0
           group by 1, 2, 3
        ) x
    ),
    'time_to_publish', (
      select jsonb_build_object(
               'n', count(*),
               'avg_hours', round((avg(extract(epoch from (published_at - created_at)) / 3600))::numeric, 1),
               'median_hours', round((percentile_cont(0.5) within group (order by extract(epoch from (published_at - created_at)) / 3600))::numeric, 1)
             )
        from public.listings
       where published_at >= p_from and published_at < p_to and published_at >= created_at
    ),
    'funnel', jsonb_build_object(
      'start',     (select count(distinct coalesce(user_id::text, visitor_key)) from public.site_events where name = 'publish_start' and created_at >= p_from and created_at < p_to),
      'category',  (select count(distinct coalesce(user_id::text, visitor_key)) from public.site_events where name = 'publish_step' and params->>'step' = 'category' and created_at >= p_from and created_at < p_to),
      'details',   (select count(distinct coalesce(user_id::text, visitor_key)) from public.site_events where name = 'publish_step' and params->>'step' = 'details' and created_at >= p_from and created_at < p_to),
      'photos',    (select count(distinct coalesce(user_id::text, visitor_key)) from public.site_events where name = 'publish_step' and params->>'step' = 'photos' and created_at >= p_from and created_at < p_to),
      'review',    (select count(distinct coalesce(user_id::text, visitor_key)) from public.site_events where name = 'publish_step' and params->>'step' = 'review' and created_at >= p_from and created_at < p_to),
      'submitted', (select count(distinct coalesce(user_id::text, visitor_key)) from public.site_events where name = 'publish_listing' and created_at >= p_from and created_at < p_to),
      'published', (select count(*) from public.listings where published_at >= p_from and published_at < p_to),
      'abandoned', (select count(distinct coalesce(user_id::text, visitor_key)) from public.site_events where name = 'publish_abandon' and created_at >= p_from and created_at < p_to),
      'drafts',    (select count(*) from public.listings where status = 'draft' and created_at >= p_from and created_at < p_to)
    ),
    'moderation', (
      select jsonb_build_object(
               'submitted',      count(*) filter (where action like 'listing.submit.%'),
               'auto_published', count(*) filter (where action = 'listing.submit.auto_published'),
               'approved',       count(*) filter (where action = 'admin.listing.approve'),
               'rejected',       count(*) filter (where action = 'admin.listing.reject'),
               'archived',       count(*) filter (where action = 'admin.listing.archive'),
               'edits_approved', count(*) filter (where action = 'admin.listing.approve_edit'),
               'edits_rejected', count(*) filter (where action = 'admin.listing.reject_edit'),
               'reports',        (select count(*) from public.listing_reports where created_at >= p_from and created_at < p_to),
               'pending_now',    (select count(*) from public.listings where status = 'pending_review'),
               'review_median_hours', (
                 select round((percentile_cont(0.5) within group (order by extract(epoch from (reviewed_at - created_at)) / 3600))::numeric, 1)
                   from public.listings where reviewed_at >= p_from and reviewed_at < p_to and reviewed_at >= created_at
               )
             )
        from public.activity_log
       -- Every action counted above starts with one of these: the partial
       -- index activity_log_moderation_idx holds exactly these rows.
       where type = 'action' and (action like 'listing.submit.%' or action like 'admin.listing.%')
         and created_at >= p_from and created_at < p_to
    ),
    'quality', jsonb_build_object(
      'online',   (select count(*) from public.listings where status = 'published'),
      'no_photo', (select count(*) from public.listings l where l.status = 'published'
                     and not exists (select 1 from public.listing_photos p where p.listing_id = l.id)),
      'no_price', (select count(*) from public.listings where status = 'published' and not price_on_request and (price is null or price <= 0)),
      'expiring', (select count(*) from public.listings
                    where status = 'published' and expires_at >= now() and expires_at < now() + make_interval(days => greatest(1, p_expiring_days))),
      'expiring_list', (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'reference', reference, 'expires_at', expires_at) order by expires_at), '[]'::jsonb)
          from (select id, title, reference, expires_at from public.listings
                 where status = 'published' and expires_at >= now() and expires_at < now() + make_interval(days => greatest(1, p_expiring_days))
                 order by expires_at limit 20) x
      )
    )
  );
$$;

revoke execute on function public.analytics_marketplace(timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.analytics_marketplace(timestamptz, timestamptz, integer) to service_role;

notify pgrst, 'reload schema';
