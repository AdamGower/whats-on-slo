// Ingest Cal Poly Athletics home games from the official all-sports iCal feed
// (Sidearm Sports). Only home games are kept, so the main feed isn't cluttered
// with road trips: roughly 90 games from late December through May, about four
// or five a week. Rows land in the "Sports" category, which shows in the main
// feed and has its own filter chip.
//
// Home game = SUMMARY says "vs" (road games say "at") AND the LOCATION names
// one of the campus venues below. Neutral-site "vs" games (conference
// tournaments in Henderson, NV and the like) fail the venue check.
//
// Feed shapes seen in December 2026 (all times UTC, "Z"):
//   SUMMARY:Cal Poly Men's Basketball vs Montana - ESPN+
//   SUMMARY:[W] Cal Poly Women's Volleyball vs Sacramento State - Semifinals
//   LOCATION:San Luis Obispo, CA, Mott Athletics Center
//   LOCATION:, Mott Athletics Center          (city sometimes blank)
//   LOCATION:Henderson, NV, Lee's Family Forum (neutral site, dropped)

import crypto from "node:crypto";
import ical from "node-ical";
import { createScraperClient } from "./_supabase.mjs";
import { logRun } from "./_log-run.mjs";
import { fetchWithRetry } from "./_fetch-retry.mjs";
import {
  firstPrunableDay,
  latestPacificDay,
  pruneMissing,
} from "./_prune-missing.mjs";
import { cleanText } from "./_clean-html.mjs";

const ICS_URL = "https://gopoly.com/calendar.ashx/calendar.ics";
const CALENDAR_PAGE = "https://gopoly.com/calendar";
const UA = "whats-on-slo/1.0 (+https://whatsonslo.com)";
const SOURCE_LABEL = "Cal Poly Athletics";
const SOURCE_ATTRIBUTION_LINE = "Source: Cal Poly Athletics";
const COMMUNITY = "San Luis Obispo";
const LOOKAHEAD_DAYS = 180;
// Date-only (all-day) entries get this Pacific hour plus time_tba, matching
// the other scrapers' fallback convention.
const FALLBACK_HOUR = 12;

// Campus venues, matched against LOCATION. `venue` follows the site
// convention: short name plus street, no city.
export const HOME_VENUES = [
  { re: /mott athletics center/i, venue: "Mott Athletics Center, Cal Poly campus" },
  { re: /baggett stadium/i, venue: "Robin Baggett Stadium, Cal Poly campus" },
  { re: /bob janssen field/i, venue: "Bob Janssen Field, Cal Poly campus" },
  { re: /ronca tennis center/i, venue: "Ronca Tennis Center, Cal Poly campus" },
  { re: /spanos stadium/i, venue: "Alex G. Spanos Stadium, Cal Poly campus" },
  { re: /mustang memorial field/i, venue: "Mustang Memorial Field, Cal Poly campus" },
  { re: /anderson aquatic/i, venue: "Anderson Aquatic Center, Cal Poly campus" },
];

// Trailing " - <broadcast>" tags to strip from titles. Other suffixes
// ("- Semifinals", "- Senior Day") carry meaning and stay.
// Matches a trailing segment made only of broadcast names, e.g. " - ESPN+"
// or " - ESPN+ | Spectrum SportsNet".
const NETWORK = String.raw`(?:ESPN\+?|ESPNU|ESPN2|ESPNews|FloWrestling|FloSports|Big West TV|Big West Network|Spectrum SportsNet|Spectrum Sports|KSBY|Mustang Media|Radio|Live Stream|Streaming)`;
const BROADCAST_SUFFIX = new RegExp(String.raw`\s+-\s+(${NETWORK}(?:\s*[|/,&]\s*${NETWORK})*)\s*$`, "i");

export function cleanTitle(summary) {
  let t = cleanText(summary || "");
  t = t.replace(/^\[[A-Z]\]\s*/, ""); // "[W] " / "[M] " gender tags
  let prev;
  do {
    prev = t;
    t = t.replace(BROADCAST_SUFFIX, "");
  } while (t !== prev);
  return t.trim();
}

export function broadcastOf(summary) {
  const m = cleanText(summary || "").match(BROADCAST_SUFFIX);
  return m ? m[1].replace(/\s*[|/,&]\s*/g, " and ") : null;
}

export function isVsGame(title) {
  return /\bvs\.?\s/i.test(title) && !/\s(at|@)\s/i.test(title);
}

// Returns the campus venue for a home game, or null. A LOCATION that names a
// city other than San Luis Obispo is never home, even at a familiar venue name.
export function homeVenue(location) {
  const loc = cleanText(location || "");
  if (!loc) return null;
  const firstPart = loc.split(",")[0].trim();
  if (firstPart && !/^san luis obispo$/i.test(firstPart) && !HOME_VENUES.some((v) => v.re.test(firstPart))) {
    return null;
  }
  const hit = HOME_VENUES.find((v) => v.re.test(loc));
  return hit ? hit.venue : null;
}

// "Cal Poly Men's Basketball vs Montana" -> { sport: "men's basketball", opponent: "Montana" }
export function splitMatchup(title) {
  const m = title.match(/^(?:Cal Poly\s+)?(.+?)\s+vs\.?\s+(.+)$/i);
  if (!m) return { sport: null, opponent: null, note: null };
  // "UC Riverside - New Year's Eve" -> opponent + note
  const [opponent, ...rest] = m[2].split(/\s+-\s+/);
  return { sport: m[1].trim(), opponent: opponent.trim(), note: rest.join(" - ").trim() || null };
}

// The feed's URL field points at Sidearm's admin host and arrives HTML-escaped.
// Only a public gopoly.com page is worth linking; anything else falls back to
// the public calendar.
export function publicUrl(raw) {
  if (!raw) return CALENDAR_PAGE;
  const url = String(raw).replace(/&amp;/g, "&").trim();
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && (u.hostname === "gopoly.com" || u.hostname === "www.gopoly.com")) return u.toString();
  } catch {
    // fall through
  }
  return CALENDAR_PAGE;
}

function pacificDayKey(date) {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

function pacificOffsetMinutes(ms) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((asUtc - ms) / 60000);
}

// Pacific wall-clock "YYYY-MM-DD" + hour -> Date (UTC instant).
export function pacificWallToDate(day, hour, minute = 0) {
  const naive = Date.parse(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  const offset = pacificOffsetMinutes(naive);
  return new Date(naive - offset * 60000);
}

function uidHash(uid) {
  return crypto.createHash("sha1").update(uid).digest("hex").slice(0, 12);
}

export function buildRows(parsed, { now = new Date() } = {}) {
  const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);
  const rows = [];
  const drops = { away: 0, neutral: 0, outOfWindow: 0, noUid: 0 };
  const seen = new Set();

  for (const ev of Object.values(parsed)) {
    if (!ev || ev.type !== "VEVENT" || !ev.start) continue;
    if (!ev.uid) {
      drops.noUid++;
      continue;
    }
    const rawStart = ev.start instanceof Date ? ev.start : new Date(ev.start);
    if (rawStart < windowStart || rawStart > windowEnd) {
      drops.outOfWindow++;
      continue;
    }
    const title = cleanTitle(ev.summary);
    if (!isVsGame(title)) {
      drops.away++;
      continue;
    }
    const venue = homeVenue(ev.location);
    if (!venue) {
      drops.neutral++;
      continue;
    }

    const allDay = ev.datetype === "date";
    const start = allDay
      ? pacificWallToDate(rawStart.toISOString().slice(0, 10), FALLBACK_HOUR)
      : rawStart;
    const end = !allDay && ev.end ? new Date(ev.end) : null;

    const id = `cp-${uidHash(ev.uid)}-${pacificDayKey(start)}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const { sport, opponent, note } = splitMatchup(title);
    const venueName = venue.split(",")[0];
    const tv = broadcastOf(ev.summary);
    let lead = sport && opponent
      ? `Cal Poly ${sport} hosts ${opponent} at ${venueName}.${note ? ` ${note}.` : ""}`
      : `${title} at ${venueName}.`;
    if (tv) lead += ` Streaming on ${tv}.`;

    rows.push({
      id,
      title,
      starts_at: start.toISOString(),
      ends_at: end ? end.toISOString() : null,
      venue,
      community: COMMUNITY,
      description: `${lead}\n\n${SOURCE_ATTRIBUTION_LINE}`,
      source: SOURCE_LABEL,
      source_url: publicUrl(ev.url),
      category: "Sports",
      time_tba: allDay,
    });
  }
  rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { rows, drops };
}

async function main() {
  const supabase = createScraperClient();
  console.log(`Fetching ${ICS_URL} ...`);
  const res = await fetchWithRetry(ICS_URL, {
    headers: { "User-Agent": UA, Accept: "text/calendar" },
  });
  if (res.status !== 200) throw new Error(`Unexpected HTTP ${res.status}`);
  const text = await res.text();
  const parsed = ical.parseICS(text);
  const total = Object.values(parsed).filter((e) => e && e.type === "VEVENT").length;
  console.log(`Parsed ${total} VEVENT entries.`);

  const { rows, drops } = buildRows(parsed);
  console.log(
    `Home games: ${rows.length}. Dropped: away=${drops.away}, neutral-site=${drops.neutral}, outside window=${drops.outOfWindow}, no uid=${drops.noUid}.`
  );
  for (const r of rows) console.log(`  ${r.starts_at}  ${r.title}  @ ${r.venue}`);

  if (rows.length === 0) {
    await logRun(supabase, SOURCE_LABEL, 0, "no-data");
    return;
  }
  const CHUNK = 200;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase
      .from("events")
      .upsert(rows.slice(i, i + CHUNK), { onConflict: "id" });
    if (error) {
      console.error("Upsert failed:", error);
      process.exit(1);
    }
  }
  console.log(`Upserted ${rows.length} events.`);
  await logRun(supabase, SOURCE_LABEL, rows.length, "success");

  // Games Cal Poly reschedules or cancels drop out of the feed; remove them.
  await pruneMissing(supabase, {
    idPrefix: "cp-",
    seenIds: new Set(rows.map((r) => r.id)),
    windowStartDay: firstPrunableDay(),
    windowEndDay: latestPacificDay(rows),
    label: SOURCE_LABEL,
    dryRun: process.env.PRUNE_DRY_RUN === "1",
  });
}

const invokedDirectly =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("scrape-calpoly.mjs");
if (invokedDirectly) {
  main().catch((err) => {
    console.error("Scraper failed:", err);
    process.exit(1);
  });
}
