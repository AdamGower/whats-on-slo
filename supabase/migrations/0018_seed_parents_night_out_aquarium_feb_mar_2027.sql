-- Seed two more community submissions for Parents' Night Out at Central Coast
-- Aquarium, Avila Beach: Fri Feb 12 and Fri Mar 12, 2027. Jan 8 is in 0017.
--
-- Both submissions gave a 4:00 PM start. The aquarium's page body says
-- 4:30-9 PM on the second Friday of every month and lists both dates, so 4:30
-- is what is stored. Copy, venue and pricing match 0017.
--
-- No events row covers Central Coast Aquarium in February or March 2027. The
-- ids carry no source prefix, which marks them hand-curated.
--
-- Both dates are in PST (-08:00); DST starts Mar 14, 2027. 4:30 PM PST is
-- 00:30 UTC the next day, so each slug uses the local date.
--
-- The hook paragraph is 43 words, under DESCRIPTION_WORD_LIMIT (50), checked
-- with truncateWords in src/lib/event-format.ts so the card shows it whole.
--
-- Run once in the Supabase SQL Editor.

insert into public.events
  (id, title, starts_at, ends_at, venue, community, description, source, source_url, category)
select v.id, 'Parents'' Night Out at Central Coast Aquarium', v.starts_at, v.ends_at,
   'Central Coast Aquarium, 50 San Juan Street', 'Avila Beach',
   'Central Coast Aquarium''s new Parents'' Night Out lets kids ages 8 to 14 explore the tanks after hours while their grown-ups enjoy an evening to themselves. Young ocean explorers meet nocturnal swell sharks and take a biofluorescent ocean journey, and pizza is provided.

It runs 4:30 to 9 PM on the second Friday of every month, with room for 20 children. Pre-registration is $55, or $65 on the day, with a $5 sibling discount and 10% off for aquarium members. Sign up through the aquarium''s website.',
   'Central Coast Aquarium', 'https://www.centralcoastaquarium.org/events/plan-an-event/parents-night-out/',
   'Family'
from (values
  ('parents-night-out-central-coast-aquarium-2027-02-12', '2027-02-12T16:30-08:00'::timestamptz, '2027-02-12T21:00-08:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-03-12', '2027-03-12T16:30-08:00'::timestamptz, '2027-03-12T21:00-08:00'::timestamptz)
) as v(id, starts_at, ends_at)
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
