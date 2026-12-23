-- Add a 'Sports' category for Cal Poly home games.
--
-- Sports events show in the main feed like every other category and get
-- their own filter chip. Additive only: no existing row changes.
--
-- Run once in the Supabase SQL Editor, BEFORE merging the code that writes
-- Sports rows (scripts/scrape-calpoly.mjs). Until then the scraper's upserts
-- would be rejected by the old check constraint.

alter table public.events
  drop constraint if exists events_category_check;

alter table public.events
  add constraint events_category_check
  check (category in (
    'Music', 'Food & Drink', 'Arts', 'Community', 'Family', 'Outdoors', 'Sports'
  ));
