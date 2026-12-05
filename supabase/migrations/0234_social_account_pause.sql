-- ============================================================================
-- 0234 · A social account waits after a block, and posts one at a time
--
-- From 2026-11-16 to 2026-12-05 Instagram answered 2 337 posts with « User is
-- performing too many actions » (code 9, subcode 2207069). Two things in the
-- engine made it so:
--
--  · Several runs posted at the same moment. Approving an ask starts a run at
--    once (after() in /api/admin/social/requests/:id), beside the 5-minute
--    cron; each run read « last post 20 minutes ago » before any of them had
--    posted, and 8 or 9 Instagram posts left within a few seconds (2026-12-04
--    08:53 and 11:47). take_social_slot makes the slot a compare-and-set on the
--    account's row: one run gets it, the others wait.
--
--  · A block did not stop the account. The error was taken as « permanent »:
--    that job failed and the next one was tried five minutes later, and the
--    next, 100 to 250 times a day — no post went out from 11-17 to 11-29.
--    pause_social_account makes the whole account wait: social_pause_minutes
--    the first time, twice as long when it is blocked again within a day,
--    24 hours at most.
--
-- Server only (service role), like the rest of the publisher.
-- ============================================================================

alter table public.social_accounts
  add column if not exists paused_until timestamptz,
  add column if not exists pause_minutes integer,
  add column if not exists slot_taken_at timestamptz;

comment on column public.social_accounts.paused_until is
  'After Meta said too many (rate limit, action block), nothing is posted on this account before this moment (0234).';
comment on column public.social_accounts.pause_minutes is
  'Length of the last pause, doubled when the account is blocked again within a day (0234).';
comment on column public.social_accounts.slot_taken_at is
  'When a run last took the posting slot of this account: one post per social_min_gap_minutes, whatever the number of runs (0234).';

-- The account's posting slot. NULL: taken, post now. Otherwise the minutes to
-- wait and why: « paused » (a block) or « spacing » (another run just posted).
create or replace function public.take_social_slot(p_account uuid, p_gap_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  update public.social_accounts
     set slot_taken_at = now()
   where id = p_account
     and (paused_until is null or paused_until <= now())
     and (slot_taken_at is null or slot_taken_at <= now() - make_interval(mins => greatest(coalesce(p_gap_minutes, 0), 0)))
  returning id into a;
  if found then
    return null;
  end if;

  select paused_until, slot_taken_at into a from public.social_accounts where id = p_account;
  if not found then
    return null; -- no such account: the engine's own checks decide
  end if;
  if a.paused_until is not null and a.paused_until > now() then
    return jsonb_build_object('why', 'paused', 'wait', greatest(1, ceil(extract(epoch from a.paused_until - now()) / 60))::int);
  end if;
  return jsonb_build_object(
    'why', 'spacing',
    'wait', greatest(1, ceil(extract(epoch from a.slot_taken_at + make_interval(mins => greatest(coalesce(p_gap_minutes, 0), 0)) - now()) / 60))::int
  );
end;
$$;

-- Meta said too many: the account waits. Already waiting: the pause stands
-- (two runs that hit the block together do not double it twice). Blocked again
-- within a day of the last pause: twice as long, 24 hours at most. Returns when
-- it may post again, and whether this call started the pause.
create or replace function public.pause_social_account(p_account uuid, p_minutes integer)
returns table (paused_until timestamptz, started boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  a record;
  m integer;
begin
  select s.paused_until, s.pause_minutes into a from public.social_accounts s where s.id = p_account for update;
  if not found then
    return;
  end if;
  if a.paused_until is not null and a.paused_until > now() then
    return query select a.paused_until, false;
    return;
  end if;
  m := greatest(coalesce(p_minutes, 180), 1);
  if a.paused_until is not null and a.paused_until > now() - interval '24 hours' then
    m := greatest(m, coalesce(a.pause_minutes, m) * 2);
  end if;
  m := least(m, 1440);
  update public.social_accounts s
     set paused_until = now() + make_interval(mins => m),
         pause_minutes = m
   where s.id = p_account;
  return query select now() + make_interval(mins => m), true;
end;
$$;

revoke all on function public.take_social_slot(uuid, integer) from public, anon, authenticated;
revoke all on function public.pause_social_account(uuid, integer) from public, anon, authenticated;
grant execute on function public.take_social_slot(uuid, integer) to service_role;
grant execute on function public.pause_social_account(uuid, integer) to service_role;
