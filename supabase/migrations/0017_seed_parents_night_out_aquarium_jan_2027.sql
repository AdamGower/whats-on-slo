-- Seed a community submission: Parents' Night Out at Central Coast Aquarium,
-- Avila Beach.
--
-- Submitted through /submit by Central Coast Aquarium staff for Fri Jan 8,
-- 2027, 4:30 PM. The aquarium's page body agrees: 4:30-9 PM on the second
-- Friday of every month, starting Jan 8, 2027, ages 8-14, capped at 20
-- children. Pricing and the street address are from the same page.
--
-- Only the submitted date is seeded here. No events row covers Central Coast
-- Aquarium in January 2027. The id carries no source prefix, which marks it
-- hand-curated so it wins dedup if a scraper picks the date up later.
--
-- Jan 8 is in PST (-08:00). 4:30 PM PST is 00:30 UTC on Jan 9, so the slug
-- uses the local date, 2027-01-08.
--
-- The hook paragraph is 43 words, under DESCRIPTION_WORD_LIMIT (50), checked
-- with truncateWords in src/lib/event-format.ts so the card shows it whole.
--
-- Run once in the Supabase SQL Editor.

insert into public.events
  (id, title, starts_at, ends_at, venue, community, description, source, source_url, category)
values
  ('parents-night-out-central-coast-aquarium-2027-01-08',
   'Parents'' Night Out at Central Coast Aquarium',
   '2027-01-08T16:30-08:00', '2027-01-08T21:00-08:00',
   'Central Coast Aquarium, 50 San Juan Street', 'Avila Beach',
   'Central Coast Aquarium''s new Parents'' Night Out lets kids ages 8 to 14 explore the tanks after hours while their grown-ups enjoy an evening to themselves. Young ocean explorers meet nocturnal swell sharks and take a biofluorescent ocean journey, and pizza is provided.

It runs 4:30 to 9 PM on the second Friday of every month, with room for 20 children. Pre-registration is $55, or $65 on the day, with a $5 sibling discount and 10% off for aquarium members. Sign up through the aquarium''s website.',
   'Central Coast Aquarium', 'https://www.centralcoastaquarium.org/events/plan-an-event/parents-night-out/',
   'Family')
on conflict (id) do update set
  title = excluded.title,
  starts_at = excluded.starts_at,
  ends_at = excluded.ends_at,
  venue = excluded.venue,
  community = excluded.community,
  description = excluded.description,
  source = excluded.source,
  source_url = excluded.source_url,
  category = excluded.category,
  updated_at = now();
