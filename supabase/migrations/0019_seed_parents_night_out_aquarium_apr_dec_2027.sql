-- Seed the rest of 2027 for Parents' Night Out at Central Coast Aquarium,
-- Avila Beach: the second Friday of each month from April to December.
-- Jan-Mar are in 0017 and 0018.
--
-- The dates are from the aquarium's own Parents' Night Out page, which lists
-- all twelve 2027 dates and says 4:30-9 PM each time. Apr 9 also arrived
-- as a /submit submission at 4:30 PM. Copy, venue and pricing match 0017.
--
-- No events row covers Central Coast Aquarium from April to December 2027.
-- The ids carry no source prefix, which marks them hand-curated.
--
-- Apr-Oct are in PDT (-07:00); Nov 12 and Dec 10 are in PST (-08:00), since
-- DST ends Nov 7, 2027. 4:30 PM local is the next day in UTC either way, so
-- each slug uses the local date.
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
  ('parents-night-out-central-coast-aquarium-2027-04-09', '2027-04-09T16:30-07:00'::timestamptz, '2027-04-09T21:00-07:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-05-14', '2027-05-14T16:30-07:00'::timestamptz, '2027-05-14T21:00-07:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-06-11', '2027-06-11T16:30-07:00'::timestamptz, '2027-06-11T21:00-07:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-07-09', '2027-07-09T16:30-07:00'::timestamptz, '2027-07-09T21:00-07:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-08-13', '2027-08-13T16:30-07:00'::timestamptz, '2027-08-13T21:00-07:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-09-10', '2027-09-10T16:30-07:00'::timestamptz, '2027-09-10T21:00-07:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-10-08', '2027-10-08T16:30-07:00'::timestamptz, '2027-10-08T21:00-07:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-11-12', '2027-11-12T16:30-08:00'::timestamptz, '2027-11-12T21:00-08:00'::timestamptz),
  ('parents-night-out-central-coast-aquarium-2027-12-10', '2027-12-10T16:30-08:00'::timestamptz, '2027-12-10T21:00-08:00'::timestamptz)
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
