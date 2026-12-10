-- Seed a one-off community submission: Sips & Symbols - Tarot Gathering at
-- Dracaena Wines, Paso Robles.
--
-- Submitted through /submit by Lori Budd (Dracaena Wines) for Mon Jan 4, 2027.
-- The form gave the end as "7:57 AM", before the start. The Eventbrite page
-- (event 2005403461738), header and body alike, says 5:30 PM - 7:30 PM, so
-- that is what is stored. Venue address is from the same page.
--
-- BigBigSLO and goslo have carried earlier months of this series (Sept, Nov,
-- Dec 2026) but nothing yet for Jan 4, and no other row covers Dracaena Wines
-- that day. The id carries no source prefix, which marks it hand-curated so it
-- wins dedup if a scraper picks the January date up later.
--
-- Jan 4 is in PST (-08:00). 5:30 PM PST is 01:30 UTC on Jan 5, so the slug uses
-- the local date, 2027-01-04.
--
-- The hook paragraph is 45 words, under DESCRIPTION_WORD_LIMIT (50), checked
-- with truncateWords in src/lib/event-format.ts so the card shows it whole.
--
-- Run once in the Supabase SQL Editor.

insert into public.events
  (id, title, starts_at, ends_at, venue, community, description, source, source_url, category)
values
  ('sips-symbols-tarot-gathering-2027-01-04',
   'Sips & Symbols - Tarot Gathering',
   '2027-01-04T17:30-08:00', '2027-01-04T19:30-08:00',
   'Dracaena Wines, 1244 Pine Street, Suite 101B', 'Paso Robles',
   'Sips & Symbols is a relaxed tarot night at Dracaena Wines, run like a book club: chat, connect and work out what the cards mean together. Newcomers and experienced readers are equally welcome, and the $20 ticket covers your first glass of the signature Rosé.

Other pours are available for an upcharge. Bring your own tarot deck if you have one, since the winery cannot promise enough spares to go around. Tickets are on Eventbrite, with refunds up to seven days before the event.',
   'Dracaena Wines', 'https://www.eventbrite.com/e/sips-and-symbols-january-tickets-2005403461738',
   'Community')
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
