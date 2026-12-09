// Tests for cross-source duplicate handling in src/lib/dedup.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import {
  collapseSameSourceMultiVenue,
  dedupRows,
  isWeakDescription,
  sourceScore,
} from "../src/lib/dedup.ts";

function row(id, over = {}) {
  return {
    id,
    title: "Show",
    starts_at: "2026-11-22T23:00:00Z",
    ends_at: null,
    venue: "Somewhere",
    community: "San Luis Obispo",
    description: "",
    source: id.split("-")[0],
    source_url: "https://example.com",
    category: "Music",
    image_url: null,
    time_tba: false,
    ...over,
  };
}

const RICH = "A full description of the concert program with soloists and the works being performed.";

test("placeholder descriptions are weak, real ones are not", () => {
  assert.equal(isWeakDescription("Live undefined at Performing Arts Center San Luis Obispo."), true);
  assert.equal(isWeakDescription("Live music at Fremont Theater."), true);
  assert.equal(isWeakDescription("The event is held on November 20, 2026 at Hotel Cheval in Paso Robles, CA."), true);
  assert.equal(isWeakDescription(""), true);
  assert.equal(isWeakDescription(RICH), false);
});

test("same title and minute in the same town merges across differing venue names", () => {
  const out = dedupRows([
    row("tm-1", { title: "SLO Master Chorale: Novemberfest", venue: "Performing Arts Center San Luis Obispo", description: "Live undefined at Performing Arts Center San Luis Obispo." }),
    row("vs-2", { title: "SLO Master Chorale: Novemberfest", venue: "Harold Miossi Hall – Performing Arts Center San Luis Obispo", description: RICH }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "tm-1", "Ticketmaster keeps the listing");
  assert.equal(out[0].description, RICH, "but borrows the real description");
});

test("same-source rows at different venues are not merged by the second pass", () => {
  const out = dedupRows([
    row("lib-1", { venue: "Atascadero Library", community: "Atascadero" }),
    row("lib-2", { venue: "Cambria Library", community: "Atascadero" }),
  ]);
  assert.equal(out.length, 2);
});

test("matinee and evening showings from the winning source both stay", () => {
  const out = dedupRows([
    row("vs-1", { starts_at: "2026-11-21T21:30:00Z", ends_at: "2026-11-21T21:30:00Z", venue: "PCPA Marian Theatre" }),
    row("vs-2", { starts_at: "2026-11-22T03:00:00Z", ends_at: "2026-11-22T03:00:00Z", venue: "PCPA Marian Theatre" }),
    row("gs-3", { starts_at: "2026-11-21T21:30:00Z", ends_at: "2026-11-21T23:30:00Z", venue: "PCPA Marian Theatre" }),
  ]);
  assert.deepEqual(out.map((r) => r.id), ["vs-1", "vs-2"]);
  assert.equal(out[0].ends_at, "2026-11-21T23:30:00Z", "real end time borrowed from goslo");
  assert.equal(out[1].ends_at, "2026-11-22T03:00:00Z", "no match, left as is");
});

test("a weak winner borrows the richest description from its duplicates", () => {
  const out = dedupRows([
    row("bbs-1", { venue: "BarrelHouse Brewing", description: "The event is held on November 20, 2026 at BarrelHouse Brewing in Paso Robles, CA." }),
    row("gs-2", { venue: "BarrelHouse Brewing (Paso Robles)", description: RICH }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "bbs-1");
  assert.equal(out[0].description, RICH);
});

// The three goslo listings below mirror what goslo carried on 2026-12-09 for
// Main Street events: one exact copy and two re-titled copies.
const PASO = { community: "Paso Robles" };
const VINE_START = "2026-12-13T02:00:00Z";
const TEA_START = "2026-12-19T22:00:00Z";

test("Main Street absorbs goslo's exact and re-titled copies of its events", () => {
  const out = dedupRows([
    row("pd-vine-street-showcase-2026-12-12", { ...PASO, title: "Vine Street Christmas Victorian Showcase", starts_at: VINE_START, venue: "Vine Street (between 8th and 21st)", description: RICH }),
    row("gs-vine-1", { ...PASO, title: "Vine Street Christmas Victorian Showcase", starts_at: VINE_START, venue: "Paso Robles Downtown" }),
    row("gs-vine-2", { ...PASO, title: "40th Annual Vine Street Victorian Showcase", starts_at: VINE_START, venue: "Downtown Paso Robles" }),
    row("pd-teddy-2026-12-19", { ...PASO, title: "36th Annual Victorian Teddy Bear Tea", starts_at: TEA_START, venue: "Downtown Paso Robles, 1232 Park St #200", image_url: null }),
    row("gs-tea-1", { ...PASO, title: "36th Annual Victorian Teddy Bear Tea", starts_at: TEA_START, venue: "Paso Robles Downtown" }),
    row("gs-tea-2", { ...PASO, title: "36th Annual Teddy Bear Affair", starts_at: TEA_START, venue: "Paso Robles Park Ballroom", image_url: "https://example.com/tea.jpg" }),
  ]);
  assert.deepEqual(out.map((r) => r.id), ["pd-vine-street-showcase-2026-12-12", "pd-teddy-2026-12-19"]);
  assert.equal(out[1].image_url, "https://example.com/tea.jpg", "borrows an image it lacked");
});

test("an organizer row absorbs a same-day copy that has no real time", () => {
  const out = dedupRows([
    row("pd-santa-2026-12-13", { ...PASO, title: "Santa’s Cinema Party", starts_at: "2026-12-13T18:00:00Z", venue: "Park Cinemas, 1100 Pine Street" }),
    row("gs-santa", { ...PASO, title: "Santas Cinema Party (Free)", starts_at: "2026-12-13T20:00:00Z", venue: "Paso Robles Downtown", time_tba: true }),
  ]);
  assert.deepEqual(out.map((r) => r.id), ["pd-santa-2026-12-13"]);
});

test("Ticketmaster still outranks the organizer for a ticketed show", () => {
  const out = dedupRows([
    row("pd-concert-2026-12-12", { ...PASO, title: "Holiday Concert in the Park", starts_at: VINE_START, venue: "City Park" }),
    row("tm-9", { ...PASO, title: "Holiday Concert: Paso Robles Park", starts_at: VINE_START, venue: "Downtown City Park" }),
  ]);
  assert.deepEqual(out.map((r) => r.id), ["tm-9"]);
});

test("different events at the same minute in Paso stay separate", () => {
  const out = dedupRows([
    row("pd-vine-2026-12-12", { ...PASO, title: "Vine Street Christmas Victorian Showcase", starts_at: VINE_START, venue: "Vine Street (between 8th and 21st)" }),
    row("gs-other", { ...PASO, title: "Live Music: The Christmas Carolers", starts_at: VINE_START, venue: "Pappy McGregor's" }),
    row("bbs-other", { ...PASO, title: "Victorian Holiday Wine Dinner", starts_at: VINE_START, venue: "Hotel Cheval" }),
    row("gs-elsewhere", { title: "Vine Street Christmas Victorian Showcase", community: "Atascadero", starts_at: VINE_START, venue: "Somewhere" }),
  ]);
  assert.equal(out.length, 4);
});

test("every scraper's id prefix has a source score, so none passes as hand-curated", () => {
  const dir = new URL(".", import.meta.url);
  const scrapers = readdirSync(dir).filter((f) => /^scrape-.*(?<!\.test)\.mjs$/.test(f));
  assert.ok(scrapers.length >= 10, "found the scrapers");
  for (const file of scrapers) {
    const src = readFileSync(new URL(file, dir), "utf8");
    const prefixes = [...src.matchAll(/\bid(?::|\s*=)\s*`([a-z]+)-/g)].map((m) => m[1]);
    assert.ok(prefixes.length > 0, `${file}: could not find how it builds row ids`);
    for (const p of prefixes) {
      assert.ok(sourceScore(`${p}-x`) > 0, `${file}: prefix "${p}-" is missing from SOURCE_PRIORITY`);
    }
  }
});

test("Sea Pines ranks below real-time sources and above goslo", () => {
  const at = { title: "Concerts on the Green", venue: "Sea Pines Golf Resort", community: "Los Osos" };
  const day = "2026-12-12T22:00:00Z";
  assert.deepEqual(
    dedupRows([row("sp-1", { ...at, starts_at: day, time_tba: true }), row("bbs-1", { ...at, starts_at: day })]).map((r) => r.id),
    ["bbs-1"]
  );
  assert.deepEqual(
    dedupRows([row("sp-1", { ...at, starts_at: day, time_tba: true }), row("gs-1", { ...at, starts_at: day })]).map((r) => r.id),
    ["sp-1"]
  );
});

test("one source, one venue, two times on a day stays as two showings", () => {
  const out = collapseSameSourceMultiVenue([
    row("vs-1", { starts_at: "2026-11-21T21:30:00Z", venue: "PCPA Marian Theatre" }),
    row("vs-2", { starts_at: "2026-11-22T03:00:00Z", venue: "PCPA Marian Theatre" }),
  ]);
  assert.equal(out.length, 2);
  assert.ok(out.every((r) => r.venue === "PCPA Marian Theatre"));
});

test("one source, several venues on a day still collapses with a count", () => {
  const out = collapseSameSourceMultiVenue([
    row("lib-1", { venue: "Atascadero Library" }),
    row("lib-2", { venue: "Cambria Library" }),
    row("lib-3", { venue: "Nipomo Library" }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].venue, "3 library branches");
});
