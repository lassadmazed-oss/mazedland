-- 0240 · Prospection: « فسخ », a lead taken off the board.
--
-- The owner, 2026-12-24: leads pile up in « قال نعم » and « نتصلو بيه » that
-- will never go further (nobody answers, the yes was not one, the lead was
-- typed by mistake); the team wants a button to remove them.
--
-- A removed lead is not erased: its status becomes « deleted », every screen
-- leaves it out, and its history stays. The daily report counts what each
-- member did that day from prospect_events, and the « messages per day » cap
-- counts the « contacted » events: erasing the lead would erase those events
-- with it (on delete cascade), rewrite past reports and hand back the day's
-- messages. The event « deleted » says who removed it and when.
--
-- Its name, number and post text are cleared after the same delay as a
-- refused lead (src/lib/prospection/daily.ts).

alter table public.prospect_leads drop constraint if exists prospect_leads_status_check;
alter table public.prospect_leads add constraint prospect_leads_status_check
  check (status in ('to_contact', 'contacted', 'confirmed', 'online', 'declined', 'deleted'));

alter table public.prospect_events drop constraint if exists prospect_events_kind_check;
alter table public.prospect_events add constraint prospect_events_kind_check
  check (kind in (
    'created', 'contacted', 'no_answer', 'thinking', 'interested', 'refused', 'wrong_number',
    'confirmed', 'published', 'sms', 'note', 'assigned', 'broker', 'deleted'
  ));
