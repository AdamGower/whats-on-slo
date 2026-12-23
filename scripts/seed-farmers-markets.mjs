// Weekly certified farmers markets across SLO County.
//
// None of the markets publishes a feed, but their schedules are fixed and
// the County Agriculture Department keeps the authoritative list. This
// script turns that list into one row per market per week, LOOKAHEAD_WEEKS
// ahead, and upserts them on every scrape run. Ids are deterministic
// (fm-<market>-<YYYY-MM-DD>), so re-runs are idempotent.
//
// Source of the schedule (checked Dec 23, 2026):
// https://www.slocounty.ca.gov/departments/agriculture-weights-and-measures/all-forms-documents/information/farmers-market-and-organics/farmers-market-schedule
//
// To change a market's day, hours or season, edit MARKETS below. To drop a
// single date (a holiday closure, a rain-out the market announced), add it to
// SKIP_DATES. Rows for that date are removed on the next run.

import { createScraperClient } from "./_supabase.mjs";
import { logRun } from "./_log-run.mjs";
import { firstPrunableDay, pruneMissing } from "./_prune-missing.mjs";
import { pacificWallToDate } from "./scrape-calpoly.mjs";

const SOURCE_LABEL = "SLO County Farmers Markets";
const SOURCE_URL =
  "https://www.slocounty.ca.gov/departments/agriculture-weights-and-measures/all-forms-documents/information/farmers-market-and-organics/farmers-market-schedule";
const LOOKAHEAD_WEEKS = 8;

// day: 0 = Sunday ... 6 = Saturday. months: active months (1-12); omit for
// year-round.
export const MARKETS = [
  { slug: "baywood-los-osos-mon", title: "Baywood / Los Osos Farmers Market", day: 1, start: "14:00", end: "16:30", venue: "Santa Maria St between 2nd and 3rd St", community: "Los Osos" },
  { slug: "paso-robles-tue", title: "Paso Robles Tuesday Farmers Market", day: 2, start: "09:30", end: "12:00", venue: "11th St and Spring St", community: "Paso Robles" },
  { slug: "slo-tank-farm-tue", title: "SLO Tuesday Farmers Market at Tank Farm", day: 2, start: "14:30", end: "17:30", venue: "Farm Supply lot, 224 Tank Farm Rd", community: "San Luis Obispo" },
  { slug: "arroyo-grande-wed", title: "Arroyo Grande Wednesday Farmers Market", day: 3, start: "08:30", end: "11:00", venue: "Smart & Final lot, 1464 E Grand Ave", community: "Arroyo Grande" },
  { slug: "atascadero-wed", title: "Atascadero Farmers Market", day: 3, start: "15:00", end: "18:00", venue: "Sunken Gardens, East Mall", community: "Atascadero" },
  { slug: "morro-bay-thu", title: "Morro Bay Thursday Farmers Market", day: 4, start: "14:30", end: "16:30", venue: "Spencer's lot, 2650 Main St", community: "Morro Bay" },
  { slug: "downtown-slo-thu", title: "Downtown SLO Thursday Night Farmers Market", day: 4, start: "18:00", end: "21:00", venue: "Higuera St between Chorro and Osos St", community: "San Luis Obispo" },
  { slug: "avila-beach-fri", title: "Avila Beach Farmers Market", day: 5, start: "16:00", end: "22:00", venue: "Front St Promenade", community: "Avila Beach", months: [5, 6, 7, 8] },
  { slug: "cambria-fri", title: "Cambria Farmers Market", day: 5, start: "14:30", end: "17:30", venue: "1000 Main St", community: "Cambria" },
  { slug: "cayucos-fri", title: "Cayucos Farmers Market", day: 5, start: "10:00", end: "12:30", venue: "Ocean Ave and D St", community: "Cayucos", months: [6, 7, 8] },
  { slug: "arroyo-grande-sat", title: "Arroyo Grande Village Farmers Market", day: 6, start: "12:00", end: "14:30", venue: "214 E Branch St, between Short and Mason St", community: "Arroyo Grande" },
  { slug: "morro-bay-sat", title: "Morro Bay Saturday Farmers Market", day: 6, start: "14:30", end: "17:30", venue: "Main St and Morro Bay Blvd", community: "Morro Bay" },
  { slug: "paso-robles-sat", title: "Paso Robles Saturday Farmers Market", day: 6, start: "09:00", end: "13:00", venue: "11th St and Spring St", community: "Paso Robles" },
  { slug: "slo-madonna-sat", title: "SLO Saturday Farmers Market at Madonna Road", day: 6, start: "08:00", end: "10:45", venue: "World Market lot, 325 Madonna Rd", community: "San Luis Obispo" },
  { slug: "templeton-sat", title: "Templeton Farmers Market", day: 6, start: "09:00", end: "12:30", venue: "City Park, 6th St", community: "Templeton" },
];

// "MM-DD" every year, or "YYYY-MM-DD" for one date. Christmas Day and New
// Year's Day are assumed closed; confirm with the markets and edit as needed.
export const SKIP_DATES = ["12-25", "01-01"];

function pacificToday(now) {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

function addDays(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function weekday(day) {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export function isSkipped(day, skip = SKIP_DATES) {
  return skip.includes(day) || skip.includes(day.slice(5));
}

function describe(m) {
  const season = m.months ? " Runs in season only." : "";
  return (
    `Certified farmers market with local growers selling fresh produce, flowers and more, every week at ${m.venue}.${season}` +
    `\n\nSource: SLO County Department of Agriculture farmers market schedule`
  );
}

export function buildRows({ now = new Date(), weeks = LOOKAHEAD_WEEKS, markets = MARKETS, skip = SKIP_DATES } = {}) {
  const today = pacificToday(now);
  const lastDay = addDays(today, weeks * 7 - 1);
  const rows = [];
  for (let day = today; day <= lastDay; day = addDays(day, 1)) {
    if (isSkipped(day, skip)) continue;
    const dow = weekday(day);
    const month = Number(day.slice(5, 7));
    for (const m of markets) {
      if (m.day !== dow) continue;
      if (m.months && !m.months.includes(month)) continue;
      const [sh, sm] = m.start.split(":").map(Number);
      const [eh, em] = m.end.split(":").map(Number);
      rows.push({
        id: `fm-${m.slug}-${day}`,
        title: m.title,
        starts_at: pacificWallToDate(day, sh, sm).toISOString(),
        ends_at: pacificWallToDate(day, eh, em).toISOString(),
        venue: m.venue,
        community: m.community,
        description: describe(m),
        source: SOURCE_LABEL,
        source_url: SOURCE_URL,
        category: "Food & Drink",
        time_tba: false,
      });
    }
  }
  return { rows, windowEndDay: lastDay };
}

async function main() {
  const supabase = createScraperClient();
  const { rows, windowEndDay } = buildRows();
  console.log(`Generated ${rows.length} market dates through ${windowEndDay}.`);
  const { error } = await supabase.from("events").upsert(rows, { onConflict: "id" });
  if (error) {
    console.error("Upsert failed:", error);
    process.exit(1);
  }
  await logRun(supabase, SOURCE_LABEL, rows.length, rows.length ? "success" : "no-data");
  // Removes dates dropped from MARKETS or added to SKIP_DATES.
  await pruneMissing(supabase, {
    idPrefix: "fm-",
    seenIds: new Set(rows.map((r) => r.id)),
    windowStartDay: firstPrunableDay(),
    windowEndDay,
    covered: true,
    label: SOURCE_LABEL,
    dryRun: process.env.PRUNE_DRY_RUN === "1",
  });
}

const invokedDirectly =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("seed-farmers-markets.mjs");
if (invokedDirectly) {
  main().catch((err) => {
    console.error("Farmers market seeding failed:", err);
    process.exit(1);
  });
}
