-- 0235 — a notice that repeats is told once, with a count (owner's plan, 2026-12-05).
--
-- In seven days the admins got 2 735 « Publication à reprendre » and 1 165
-- « Promotion à valider » — five people, one row per event — and one person with
-- a demande got up to 125 « Un bien correspond à votre demande » in a day.
--
--   1. _notify_admins: while an admin has not read a notice of the same kind and
--      title, opened less than `admin_notice_group_hours` ago (0 = never grouped),
--      a new one updates it instead — latest text, `payload.repeats` + 1, moved to
--      the top (created_at = now()). Read it, and the next one is a new notice.
--      The day's Prospection reports stay one per day.
--   2. notify_request_match: the first `requests_match_alerts_per_day` annonces of
--      a Tunisian day for one demande each get their notice; the next ones update
--      the day's last notice — « N nouvelles annonces pour votre demande » — without
--      marking it unread again, so the person is alerted once.

-- ── 1. Admin notices ────────────────────────────────────────────────────────
create or replace function public._notify_admins(p_kind text, p_title text, p_body text, p_link text, p_payload jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count   int := 0;
  v_section text;
  v_hours   int;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  -- The console section the kind belongs to (src/lib/admin/sections.ts).
  -- Kinds with no section — a site error, a QA report — are for the full
  -- admins only.
  v_section := case
    when p_kind like 'admin_listing%' then 'annonces'
    when p_kind like 'admin_shop%' then 'agences'
    when p_kind in ('admin_receipt_pending', 'admin_clawback_owed', 'admin_payout_pending', 'admin_final_payment_overdue') then 'paiements'
    when p_kind like 'admin_social%' then 'social'
    when p_kind like 'admin_sms%' or p_kind like 'admin_email%' then 'notifications'
    else null
  end;

  -- The day's reports are one per day by nature: never folded into yesterday's.
  v_hours := case
    when p_kind in ('admin_prospect_report', 'admin_prospect_followup') then 0
    else public.setting_days('admin_notice_group_hours', 24)
  end;

  with targets as (
    select p.id
      from public.profiles p
     where p.role = 'admin'
       and p.banned_at is null
       and p.deleted_at is null
       and (p.admin_scopes is null or (v_section is not null and v_section = any (p.admin_scopes)))
  ),
  open_notice as (
    -- Each admin's newest unread notice of this kind and title still in its window.
    select distinct on (n.user_id) n.id, n.user_id
      from public.notifications n
      join targets t on t.id = n.user_id
     where v_hours > 0
       and n.kind = p_kind
       and n.title = p_title
       and n.read_at is null
       and coalesce((n.payload ->> 'first_at')::timestamptz, n.created_at) > now() - make_interval(hours => v_hours)
     order by n.user_id, n.created_at desc
  ),
  bumped as (
    update public.notifications n
       set body = p_body,
           link = p_link,
           created_at = now(),
           payload = v_payload
             || jsonb_build_object(
                  'repeats', coalesce((n.payload ->> 'repeats')::int, 1) + 1,
                  'first_at', coalesce(n.payload ->> 'first_at', n.created_at::text))
      from open_notice o
     where n.id = o.id
    returning n.user_id
  ),
  inserted as (
    insert into public.notifications (user_id, kind, title, body, link, payload)
    select t.id, p_kind, p_title, p_body, p_link, v_payload || jsonb_build_object('first_at', now()::text)
      from targets t
     where not exists (select 1 from open_notice o where o.user_id = t.id)
    returning user_id
  )
  select (select count(*) from bumped) + (select count(*) from inserted) into v_count;
  return v_count;
end;
$$;

-- ── 2. A demande's annonces of the day ──────────────────────────────────────
create or replace function public.notify_request_match(
  p_user_id uuid,
  p_request_id uuid,
  p_listing_id uuid,
  p_title text,
  p_per_day integer
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day_start timestamptz := date_trunc('day', now() at time zone 'Africa/Tunis') at time zone 'Africa/Tunis';
  v_today     int;
  v_last      record;
  v_n         int;
begin
  select count(*)::int into v_today
    from public.notifications
   where user_id = p_user_id
     and kind = 'request_match'
     and payload ->> 'request_id' = p_request_id::text
     and coalesce((payload ->> 'first_at')::timestamptz, created_at) >= v_day_start;

  if v_today < greatest(coalesce(p_per_day, 1), 1) then
    insert into public.notifications (user_id, kind, title, body, link, payload)
    values (
      p_user_id, 'request_match',
      'Un bien correspond à votre demande',
      format('« %s » vient d''être publié et correspond à votre demande.', p_title),
      '/annonces/' || p_listing_id,
      jsonb_build_object('request_id', p_request_id, 'first_at', now()::text, 'vars', jsonb_build_object('title', p_title))
    );
    return 'sent';
  end if;

  -- The day's last notice for this demande says how many came, and the newest.
  select id, payload into v_last
    from public.notifications
   where user_id = p_user_id
     and kind = 'request_match'
     and payload ->> 'request_id' = p_request_id::text
     and coalesce((payload ->> 'first_at')::timestamptz, created_at) >= v_day_start
   order by created_at desc
   limit 1
   for update;
  v_n := coalesce((v_last.payload ->> 'repeats')::int, 1) + 1;
  update public.notifications
     set title = 'Nouvelles annonces pour votre demande',
         body = format('%s nouvelles annonces aujourd''hui. La dernière : « %s ».', v_n, p_title),
         link = '/account/requests',
         created_at = now(),
         payload = payload || jsonb_build_object(
           'repeats', v_n,
           'vars', jsonb_build_object('variant', 'many', 'count', v_n, 'title', p_title))
   where id = v_last.id;
  return 'grouped';
end;
$$;

revoke all on function public.notify_request_match(uuid, uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.notify_request_match(uuid, uuid, uuid, text, integer) to service_role;
