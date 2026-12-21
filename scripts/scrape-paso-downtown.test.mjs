// Tests for scrape-paso-downtown.mjs.
// Run with: `node --test scripts/scrape-paso-downtown.test.mjs`

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildDescription,
  buildRows,
  buildVenue,
  cleanTitle,
  descriptionToProse,
  guessCategory,
  pacificToUtcIso,
  runStatus,
} from "./scrape-paso-downtown.mjs";

test("an empty upcoming list is quiet only while the API still shows past events", () => {
  assert.equal(runStatus({ upcomingCount: 3, rowCount: 3, recentPastCount: 0 }), "success");
  assert.equal(runStatus({ upcomingCount: 0, rowCount: 0, recentPastCount: 11 }), "quiet");
  // No past events either: the API may have moved or emptied, so alert.
  assert.equal(runStatus({ upcomingCount: 0, rowCount: 0, recentPastCount: 0 }), "no-data");
  // Upcoming events that all got filtered out point at parser drift: alert.
  assert.equal(runStatus({ upcomingCount: 4, rowCount: 0, recentPastCount: 11 }), "no-data");
});

const NOW = new Date("2026-12-09T17:00:00Z");

// Minimal hand-written events in The Events Calendar REST API shape.
function apiEvent(over = {}) {
  return {
    id: 1,
    status: "publish",
    hide_from_listings: false,
    title: "Holiday Stroll",
    slug: "holiday-stroll",
    url: "https://pasoroblesdowntown.org/downtown-event/holiday-stroll/",
    description: "<p>A stroll.</p>",
    excerpt: "",
    all_day: false,
    start_date: "2026-12-12 18:00:00",
    end_date: "2026-12-12 21:00:00",
    cost: "",
    image: { url: "https://pasoroblesdowntown.org/wp-content/uploads/stroll.jpg" },
    categories: [{ name: "Winter Events" }],
    venue: { venue: "Park Cinemas", address: "1100 Pine Street", city: "Paso Robles" },
    ...over,
  };
}

test("Pacific local times convert to UTC across standard and daylight time", () => {
  assert.equal(pacificToUtcIso("2026-12-12", "18:00"), "2026-12-13T02:00:00.000Z");
  assert.equal(pacificToUtcIso("2026-07-04", "18:00"), "2026-07-05T01:00:00.000Z");
});

test("trailing date and time segments come off the title", () => {
  assert.equal(cleanTitle("Santa&#8217;s Cinema Party • December 13 • 10 AM–Noon"), "Santa’s Cinema Party");
  assert.equal(cleanTitle("Art After Dark | Saturday"), "Art After Dark");
  assert.equal(cleanTitle("Wine • Food • Fun"), "Wine • Food • Fun", "non-date segments stay");
});

test("venue drops the city and skips an address that repeats the street", () => {
  assert.equal(
    buildVenue({ venue: "Vine Street (between 8th and 21st), Paso Robles", address: "Vine Street - Between 8th and 21st Streets", city: "Paso Robles" }),
    "Vine Street (between 8th and 21st)"
  );
  assert.equal(buildVenue({ venue: "Park Cinemas", address: "1100 Pine Street", city: "Paso Robles" }), "Park Cinemas, 1100 Pine Street");
  assert.equal(buildVenue([]), "Downtown Paso Robles", "the API sends [] when there is no venue");
});

test("builder markup becomes prose: lists joined, buttons and images dropped", () => {
  const html = `<div class="fusion-row" style="--awb-x:1;"><div style="text-align:center;"><a class="fusion-button" href="#"><span>Reserve Tickets Now!</span></a></div>
    <div class="fusion-text"><h3>A Morning of Fun</h3><p><strong>Sunday | 10 AM</strong><br />Park Cinemas</p>
    <ul><li>Santa</li><li>Popcorn &amp; a drink</li><li>Toys.</li></ul><img src="x.jpg" /></div></div>`;
  assert.equal(
    descriptionToProse(html),
    "A Morning of Fun\n\nSunday | 10 AM Park Cinemas\n\nSanta, Popcorn & a drink, Toys."
  );
});

test("the excerpt leads the description unless the body repeats it", () => {
  assert.equal(
    buildDescription({ excerpt: "<p>A free family morning.</p>", description: "<p>Movies and toys.</p>", cost: "Free" }),
    "A free family morning.\n\nMovies and toys."
  );
  assert.equal(
    buildDescription({ excerpt: "Movies and toys.", description: "<p>Movies and toys.</p>", cost: "$15.00 – $20.00" }),
    "Movies and toys.\n\nCost: $15.00 – $20.00."
  );
});

test("categories come from the title", () => {
  assert.equal(guessCategory("36th Annual Victorian Teddy Bear Tea"), "Family");
  assert.equal(guessCategory("Vine Street Christmas Victorian Showcase"), "Community");
  assert.equal(guessCategory("Downtown Wine Walk"), "Food & Drink");
});

test("a single evening becomes one row keyed on the local date", () => {
  const [row, ...rest] = buildRows([apiEvent({ cost: "Free" })], { now: NOW });
  assert.equal(rest.length, 0);
  assert.equal(row.id, "pd-holiday-stroll-2026-12-12");
  assert.equal(row.starts_at, "2026-12-13T02:00:00.000Z", "stored in UTC, the next calendar day");
  assert.equal(row.ends_at, "2026-12-13T05:00:00.000Z");
  assert.equal(row.venue, "Park Cinemas, 1100 Pine Street");
  assert.equal(row.community, "Paso Robles");
  assert.equal(row.source, "Paso Robles Main Street");
  assert.equal(row.time_tba, false);
  assert.equal(row.description, "A stroll.\n\nCost: Free.");
});

test("a two-evening event splits into two rows with distinct local-date ids", () => {
  const rows = buildRows(
    [apiEvent({ start_date: "2026-12-11 17:00:00", end_date: "2026-12-12 21:00:00" })],
    { now: NOW }
  );
  assert.deepEqual(rows.map((r) => r.id), ["pd-holiday-stroll-2026-12-11", "pd-holiday-stroll-2026-12-12"]);
  assert.deepEqual(rows.map((r) => r.starts_at), ["2026-12-12T01:00:00.000Z", "2026-12-13T01:00:00.000Z"]);
  assert.deepEqual(rows.map((r) => r.ends_at), ["2026-12-12T05:00:00.000Z", "2026-12-13T05:00:00.000Z"]);
});

test("all-day events get the noon fallback and the Time TBA flag", () => {
  const [row] = buildRows(
    [apiEvent({ all_day: true, start_date: "2026-12-12 00:00:00", end_date: "2026-12-12 23:59:59" })],
    { now: NOW }
  );
  assert.equal(row.starts_at, "2026-12-12T20:00:00.000Z");
  assert.equal(row.ends_at, null);
  assert.equal(row.time_tba, true);
});

test("past, hidden, unpublished and over-long runs are handled", () => {
  const rows = buildRows(
    [
      apiEvent({ slug: "over", start_date: "2026-12-08 18:00:00", end_date: "2026-12-08 21:00:00" }),
      apiEvent({ slug: "hidden", hide_from_listings: true }),
      apiEvent({ slug: "draft", status: "draft" }),
      apiEvent({ slug: "exhibit", start_date: "2026-12-10 10:00:00", end_date: "2027-01-31 17:00:00" }),
    ],
    { now: NOW }
  );
  assert.deepEqual(rows.map((r) => r.id), ["pd-exhibit-2026-12-10"], "a seven-week run is one row, not 53");
});
