-- Add a 'quiet' status to scraper_logs for sources that are working but
-- have nothing upcoming listed.
--
-- Paso Robles Main Street posts events in seasonal bursts. After its last
-- holiday event (2026-12-12) its events API answered normally with an empty
-- list, and the monitor emailed a zero-events alert every six hours. The
-- scraper now checks that the API still shows recent past events; if so it
-- logs 'quiet', which the monitor lists but does not alert on.
--
-- Until this runs, the scraper's 'quiet' insert is rejected (logRun warns
-- and carries on), so no alert is sent but the run isn't recorded either.
--
-- Run once in the Supabase SQL Editor.

alter table public.scraper_logs
  drop constraint if exists scraper_logs_status_check;

alter table public.scraper_logs
  add constraint scraper_logs_status_check
  check (status in ('success', 'no-data', 'not-modified', 'out-of-season', 'blocked', 'quiet'));
