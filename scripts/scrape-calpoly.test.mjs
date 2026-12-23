// Tests for scrape-calpoly.mjs. The fixture is hand-built in the shape of the
// live Sidearm feed (see the header comment in the scraper).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ical from "node-ical";
import {
  buildRows,
  cleanTitle,
  homeVenue,
  isVsGame,
  splitMatchup,
  pacificWallToDate,
  publicUrl,
} from "./scrape-calpoly.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const NOW = new Date("2026-12-23T19:00:00Z");

async function rows() {
  const text = await fs.readFile(path.join(here, "__fixtures__", "calpoly-athletics.ics"), "utf8");
  return buildRows(ical.parseICS(text), { now: NOW });
}

test("keeps only upcoming home games", async () => {
  const { rows: r, drops } = await rows();
  assert.deepEqual(
    r.map((x) => x.title),
    [
      "Cal Poly Women's Basketball vs California Baptist",
      "Cal Poly Men's Basketball vs Long Beach State",
      "Cal Poly Women's Tennis vs Colorado State",
      "Cal Poly Baseball vs Saint Mary's",
    ]
  );
  assert.equal(drops.away, 1);
  assert.equal(drops.neutral, 1);
  assert.equal(drops.outOfWindow, 1);
});

test("rows carry Sports category, campus venue and SLO community", async () => {
  const { rows: r } = await rows();
  for (const row of r) {
    assert.equal(row.category, "Sports");
    assert.equal(row.community, "San Luis Obispo");
    assert.match(row.venue, /Cal Poly campus$/);
    assert.match(row.id, /^cp-[0-9a-f]{12}-\d{4}-\d{2}-\d{2}$/);
  }
  const mbb = r.find((x) => x.title.includes("Long Beach"));
  assert.equal(mbb.description.split("\n")[0], "Cal Poly Men's Basketball hosts Long Beach State at Mott Athletics Center. Streaming on ESPN+.");
  assert.equal(mbb.source_url, "https://gopoly.com/calendar");
  const wbb = r.find((x) => x.title.includes("California Baptist"));
  assert.equal(wbb.source_url, "https://gopoly.com/sports/womens-basketball/schedule");
  // 02:00Z on Jan 8 is 6 PM Pacific on Jan 7; the id uses the Pacific day.
  assert.match(mbb.id, /-2027-01-07$/);
});

test("all-day entries get noon Pacific and time_tba", async () => {
  const { rows: r } = await rows();
  const tennis = r.find((x) => x.title.includes("Tennis"));
  assert.equal(tennis.time_tba, true);
  assert.equal(tennis.starts_at, "2027-01-23T20:00:00.000Z");
});

test("title, venue and matchup helpers", () => {
  assert.equal(cleanTitle("[W] Cal Poly Women's Volleyball vs Sacramento State - Semifinals"), "Cal Poly Women's Volleyball vs Sacramento State - Semifinals");
  assert.equal(cleanTitle("Cal Poly Softball vs Lafayette - ESPN+"), "Cal Poly Softball vs Lafayette");
  assert.equal(cleanTitle("Cal Poly Men's Basketball vs CSUN - ESPN+ | Spectrum SportsNet"), "Cal Poly Men's Basketball vs CSUN");
  assert.equal(cleanTitle("Cal Poly Women's Basketball vs Long Beach State - Women in Sports Day"), "Cal Poly Women's Basketball vs Long Beach State - Women in Sports Day");
  assert.equal(isVsGame("Cal Poly Baseball vs. Fresno State"), true);
  assert.equal(isVsGame("Cal Poly Baseball at Fresno State"), false);
  assert.equal(homeVenue("San Luis Obispo, CA, Bob Janssen Field"), "Bob Janssen Field, Cal Poly campus");
  assert.equal(homeVenue(", Mott Athletics Center"), "Mott Athletics Center, Cal Poly campus");
  assert.equal(homeVenue("Henderson, NV, Lee's Family Forum"), null);
  assert.equal(homeVenue("Stanford, CA, Smith Family Stadium"), null);
  assert.equal(homeVenue(""), null);
  assert.deepEqual(splitMatchup("Cal Poly Wrestling vs Little Rock"), { sport: "Wrestling", opponent: "Little Rock", note: null });
  assert.deepEqual(splitMatchup("Cal Poly Women's Basketball vs UC Riverside - New Year's Eve"), { sport: "Women's Basketball", opponent: "UC Riverside", note: "New Year's Eve" });
  assert.equal(publicUrl("https://admin.gopoly.com/calendar.aspx?game_id=9830&amp;sport_id=12"), "https://gopoly.com/calendar");
  assert.equal(publicUrl("https://gopoly.com/sports/baseball/schedule"), "https://gopoly.com/sports/baseball/schedule");
  assert.equal(publicUrl(undefined), "https://gopoly.com/calendar");
});

test("pacificWallToDate handles both offsets", () => {
  assert.equal(pacificWallToDate("2027-01-07", 18).toISOString(), "2027-01-08T02:00:00.000Z");
  assert.equal(pacificWallToDate("2027-04-07", 18).toISOString(), "2027-04-08T01:00:00.000Z");
});
