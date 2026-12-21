// Scrape Paso Robles Main Street Association (downtown Paso) events.
//
// pasoroblesdowntown.org runs WordPress with The Events Calendar plugin, whose
// public REST API (/wp-json/tribe/events/v1/events) returns structured events:
// real start/end times with a timezone, venue name and address, cost, image
// and the event page URL. No HTML scraping needed.
//
// Main Street is the organizer of these events (Vine Street Showcase, Teddy
// Bear Tea, Santa's Cinema Party...), and goslo.events re-lists many of them,
// sometimes twice under different titles. Rows here use the "pd-" prefix,
// which src/lib/dedup.ts treats as organizer-direct: at read time a pd- row
// absorbs other sources' listings of the same event (same town, same start,
// similar title), so the site shows one card with the organizer's details.

import * as cheerio from "cheerio";
import { createScraperClient } from "./_supabase.mjs";
import { logRun } from "./_log-run.mjs";
import { fetchWithRetry } from "./_fetch-retry.mjs";
import { cleanText, cleanTextPreservingBreaks } from "./_clean-html.mjs";
import {
  firstPrunableDay,
  latestPacificDay,
  pacificDay,
  pruneMissing,
} from "./_prune-missing.mjs";

const SOURCE = "Paso Robles Main Street";
const API = "https://pasoroblesdowntown.org/wp-json/tribe/events/v1/events";
const UA = "whats-on-slo/1.0 (+https://whatsonslo.com)";
const TZ = "America/Los_Angeles";
const MAX_PAGES = 10;
// Date-only (all-day) events get this Pacific hour and the time_tba flag,
// matching the other scrapers' fallback convention.
const FALLBACK_HOUR = 12;
// A multi-day listing longer than this is a season or exhibit run, not a
// string of evenings; it gets one row on its first day rather than dozens.
const MAX_SPLIT_DAYS = 7;

// --- time helpers ----------------------------------------------------------

// Minutes Pacific time is ahead of UTC at a given instant (negative: -480 or
// -420 depending on DST).
function pacificOffsetMinutes(ms) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(
    +parts.year,
    +parts.month - 1,
    +parts.day,
    +parts.hour,
    +parts.minute,
    +parts.second
  );
  return Math.round((asUtc - ms) / 60_000);
}

// "2026-12-12" + "18:00" Pacific -> "2026-12-13T02:00:00.000Z". Two passes so
// a time near a DST switch picks up the offset in force at that local time.
export function pacificToUtcIso(day, hhmm) {
  const [y, mo, d] = day.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const naive = Date.UTC(y, mo - 1, d, hh, mm);
  let ms = naive - pacificOffsetMinutes(naive) * 60_000;
  ms = naive - pacificOffsetMinutes(ms) * 60_000;
  return new Date(ms).toISOString();
}

function addDays(day, n) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// --- field cleanup ---------------------------------------------------------

const DATE_OR_TIME =
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d|\b(mon|tues?|wed|thu|thurs|fri|sat|sun)[a-z]*day\b|\b\d{1,2}(:\d{2})?\s*(am|pm)\b|\bnoon\b/i;

// "Santa’s Cinema Party • December 13 • 10 AM–Noon" -> "Santa’s Cinema Party".
// Trailing " • " / " | " segments that only restate the date or time are
// dropped; the card shows both already, and the cleaner title is what other
// sources use, which helps dedup.
export function cleanTitle(raw) {
  const title = cleanText(raw);
  const segments = title.split(/\s+[•|]\s+/);
  while (segments.length > 1 && DATE_OR_TIME.test(segments[segments.length - 1])) {
    segments.pop();
  }
  return segments.join(" • ").trim();
}

// The site builds pages with Avada's fusion builder: wrapper divs, inline CSS
// variables, "Reserve Tickets" buttons and images. Keep the words, as prose:
// one paragraph per block, list items joined into a sentence, buttons dropped
// (their link is the event page's job).
export function descriptionToProse(html) {
  if (!html) return "";
  const $ = cheerio.load(`<div id="root">${html}</div>`);
  $("#root style, #root script, #root img, #root .fusion-button, #root noscript").remove();
  $("#root ul, #root ol").each((_, list) => {
    const items = $(list)
      .children("li")
      .map((_, li) => cleanText($(li).text()).replace(/[.;,]$/, ""))
      .get()
      .filter(Boolean);
    $(list).replaceWith(items.length ? `<p>${escapeHtml(items.join(", "))}.</p>` : "");
  });
  $("#root br").replaceWith("\n");
  $("#root p, #root h1, #root h2, #root h3, #root h4, #root h5, #root h6, #root li, #root div").each(
    (_, el) => {
      $(el).prepend("\n\n").append("\n\n");
    }
  );
  const text = cleanTextPreservingBreaks($("#root").text());
  return text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// `venue` convention: short name plus street, no city/state/ZIP (the town is
// appended when rendering). The plugin's venue name sometimes ends in the
// city ("Vine Street (between 8th and 21st), Paso Robles"); the address is
// added only when it isn't the same street the name already describes.
export function buildVenue(venue) {
  if (!venue || Array.isArray(venue)) return "Downtown Paso Robles";
  const city = cleanText(venue.city);
  let name = cleanText(venue.venue);
  if (city) {
    name = name.replace(new RegExp(`,\\s*${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"), "");
  }
  name = name.trim() || "Downtown Paso Robles";
  const address = cleanText(venue.address);
  if (!address) return name;
  const firstWord = (s) => s.toLowerCase().match(/[a-z0-9]+/)?.[0] ?? "";
  if (firstWord(address) === firstWord(name) || name.toLowerCase().includes(address.toLowerCase())) {
    return name;
  }
  return `${name}, ${address}`;
}

export function guessCategory(title, categories = []) {
  const t = `${title} ${categories.join(" ")}`.toLowerCase();
  if (/\b(santa|teddy|kids?|children|family|trick[- ]or[- ]treat|easter|egg hunt|halloween)\b/.test(t))
    return "Family";
  if (/\b(concert|music|band|jazz|blues|symphony)\b/.test(t)) return "Music";
  if (/\b(wine|tasting|brew|beer|food|dinner|brunch|tea|chili|cook-?off)\b/.test(t))
    return "Food & Drink";
  if (/\b(art|gallery|artist|theatre|theater|film|craft)\b/.test(t)) return "Arts";
  if (/\b(hike|run|walk|ride|5k|10k)\b/.test(t)) return "Outdoors";
  return "Community";
}

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// --- API -> rows -----------------------------------------------------------

// One API event becomes one row per Pacific day it covers (CLAUDE.md: expiry
// keys on start date, so a two-night event stored as one row would vanish
// before its second night). Each day keeps the event's daily start/end clock
// times. Ids use the LOCAL date so a two-night event's rows never collide.
export function buildRows(events, { now = new Date() } = {}) {
  const rows = [];
  const today = pacificDay(now.toISOString());
  for (const ev of events) {
    if (ev.status && ev.status !== "publish") continue;
    if (ev.hide_from_listings) continue;
    const title = cleanTitle(ev.title);
    const [startDay, startClock] = String(ev.start_date || "").split(" ");
    const [endDayRaw, endClock] = String(ev.end_date || "").split(" ");
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(startDay || "")) continue;
    const endDay = /^\d{4}-\d{2}-\d{2}$/.test(endDayRaw || "") ? endDayRaw : startDay;

    const allDay = Boolean(ev.all_day);
    const startHHMM = allDay ? `${FALLBACK_HOUR}:00` : startClock.slice(0, 5);
    const endHHMM = allDay ? null : (endClock || "").slice(0, 5) || null;

    let span = Math.max(0, daysBetween(startDay, endDay));
    if (span + 1 > MAX_SPLIT_DAYS) span = 0;

    const description = buildDescription(ev);
    const venue = buildVenue(ev.venue);
    const community = cleanText(ev.venue?.city) || "Paso Robles";
    const category = guessCategory(title, (ev.categories || []).map((c) => c.name));
    const imageUrl = ev.image?.url || null;
    const slug = slugify(ev.slug || title) || String(ev.id);

    for (let i = 0; i <= span; i++) {
      const day = addDays(startDay, i);
      if (day < today) continue;
      const startsAt = pacificToUtcIso(day, startHHMM);
      let endsAt = null;
      if (endHHMM) {
        // Same-day end on each night; an end clock at or before the start
        // clock (a show running past midnight) ends the next morning.
        const endSameDay = pacificToUtcIso(day, endHHMM);
        endsAt =
          Date.parse(endSameDay) > Date.parse(startsAt)
            ? endSameDay
            : pacificToUtcIso(addDays(day, 1), endHHMM);
      }
      if (endsAt && Date.parse(endsAt) < now.getTime()) continue; // already over
      rows.push({
        id: `pd-${slug}-${day}`,
        title,
        starts_at: startsAt,
        ends_at: endsAt,
        venue,
        community,
        description,
        source: SOURCE,
        source_url: ev.url || "https://pasoroblesdowntown.org/downtown-events/",
        category,
        image_url: imageUrl,
        time_tba: allDay,
      });
    }
  }
  return rows;
}

// The excerpt, when the site writes one, is a one-sentence summary kept apart
// from the body ("Santa’s Cinema Party is a FREE family holiday event on...").
// It makes the best opening paragraph, so it leads unless the body already
// contains it.
export function buildDescription(ev) {
  const excerpt = descriptionToProse(ev.excerpt);
  const body = descriptionToProse(ev.description);
  const leadsWithExcerpt =
    excerpt && !body.toLowerCase().includes(excerpt.slice(0, 60).toLowerCase());
  const parts = [leadsWithExcerpt ? excerpt : "", body];
  const cost = cleanText(ev.cost);
  const prose = parts.filter(Boolean).join("\n\n");
  if (cost && !prose.toLowerCase().includes(cost.toLowerCase())) {
    parts.push(/^admission\b/i.test(cost) ? `${cost}.` : `Cost: ${cost}.`);
  }
  const text = parts.filter(Boolean).join("\n\n");
  return text || "A downtown Paso Robles event. See the Main Street listing for details.";
}

// How far back the health probe looks for past events when nothing is
// upcoming. Main Street posts in bursts (holiday season, Vine Street
// showcases), so gaps of several weeks are normal.
const QUIET_LOOKBACK_DAYS = 90;

// What to log for a run. An empty upcoming list is normal between Main
// Street's seasons, so it is 'quiet' (no alert) as long as the API still
// shows past events: that proves the endpoint and plugin are still there.
// Upcoming events that all got filtered out, or an API with no past events
// either, stay 'no-data' so the monitor alerts on possible drift.
export function runStatus({ upcomingCount, rowCount, recentPastCount }) {
  if (rowCount > 0) return "success";
  if (upcomingCount === 0 && recentPastCount > 0) return "quiet";
  return "no-data";
}

// Count published events in the lookback window before today. Any failure
// counts as zero, which leaves the run as 'no-data' and alerts.
async function countRecentPastEvents(now) {
  const today = pacificDay(now.toISOString());
  const url =
    `${API}?per_page=1&start_date=${addDays(today, -QUIET_LOOKBACK_DAYS)}` +
    `&end_date=${addDays(today, -1)}`;
  try {
    const res = await fetchWithRetry(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
    });
    if (!res.ok) return 0;
    const data = await res.json();
    return Number(data.total) || 0;
  } catch (err) {
    console.warn(`Past-events probe failed: ${err.message}`);
    return 0;
  }
}

// Page through the API from today onward. Returns the events and whether
// every page came back, so the prune only runs on a complete read.
async function fetchAllEvents(now) {
  const events = [];
  let url = `${API}?per_page=50&start_date=${pacificDay(now.toISOString())}`;
  for (let page = 1; url && page <= MAX_PAGES; page++) {
    const res = await fetchWithRetry(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
    });
    // No upcoming events comes back as a 200 with an empty list, so any
    // non-OK status here means the API itself broke.
    if (!res.ok) throw new Error(`Main Street events API ${res.status} on page ${page}`);
    const data = await res.json();
    events.push(...(data.events || []));
    url = data.next_rest_url || null;
    if (url && page === MAX_PAGES) {
      console.warn(`Stopped after ${MAX_PAGES} pages; later events not read.`);
      return { events, complete: false };
    }
  }
  return { events, complete: true };
}

async function main() {
  const supabase = createScraperClient();
  const now = new Date();
  console.log("Fetching Paso Robles Main Street events API...");
  const { events, complete } = await fetchAllEvents(now);
  console.log(`API returned ${events.length} events.`);

  const rows = buildRows(events, { now });
  console.log(`Built ${rows.length} rows.`);
  for (const r of rows) {
    const pt = new Date(r.starts_at).toLocaleString("en-US", { timeZone: TZ });
    console.log(`  ${r.id}  ${pt}  ${r.title} @ ${r.venue}`);
  }

  if (rows.length === 0) {
    const recentPastCount = events.length === 0 ? await countRecentPastEvents(now) : 0;
    const status = runStatus({ upcomingCount: events.length, rowCount: 0, recentPastCount });
    if (status === "quiet") {
      console.log(
        `No upcoming events listed; API is healthy (${recentPastCount} in the last ` +
          `${QUIET_LOOKBACK_DAYS} days). Logging as quiet.`
      );
    }
    await logRun(supabase, SOURCE, 0, status);
    console.log("Nothing to upsert.");
    return;
  }

  const { error } = await supabase.from("events").upsert(rows, { onConflict: "id" });
  if (error) {
    console.error("Upsert failed:", error);
    process.exit(1);
  }

  await pruneMissing(supabase, {
    idPrefix: "pd-",
    seenIds: new Set(rows.map((r) => r.id)),
    windowStartDay: firstPrunableDay(now),
    windowEndDay: latestPacificDay(rows),
    covered: complete,
    label: SOURCE,
    dryRun: process.env.PRUNE_DRY_RUN === "1",
  });

  await logRun(supabase, SOURCE, rows.length, "success");
  console.log(`Done. ${rows.length} events upserted.`);
}

// Only run main when invoked directly; the test imports the pure exports.
const invokedDirectly =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("scrape-paso-downtown.mjs");
if (invokedDirectly) {
  main().catch((err) => {
    console.error("Scraper failed:", err);
    process.exit(1);
  });
}
