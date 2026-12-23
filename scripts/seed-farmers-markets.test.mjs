import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRows, isSkipped, MARKETS } from "./seed-farmers-markets.mjs";

const NOW = new Date("2026-12-23T19:00:00Z"); // Wednesday, Pacific

test("eight weeks of year-round markets, no seasonal ones in winter", () => {
  const { rows, windowEndDay } = buildRows({ now: NOW });
  assert.equal(windowEndDay, "2027-02-16");
  const yearRound = MARKETS.filter((m) => !m.months).length;
  // 13 year-round markets x 8 weeks, minus Fri Dec 25 and Fri Jan 1 (Cambria).
  assert.equal(yearRound, 13);
  assert.equal(rows.length, 13 * 8 - 2);
  assert.ok(!rows.some((r) => r.id.includes("avila") || r.id.includes("cayucos")));
  assert.ok(!rows.some((r) => r.id.endsWith("12-25") || r.id.endsWith("01-01")));
});

test("Thursday night market lands at 6-9 PM Pacific", () => {
  const { rows } = buildRows({ now: NOW });
  const thu = rows.find((r) => r.id === "fm-downtown-slo-thu-2026-12-24");
  assert.ok(thu);
  assert.equal(thu.starts_at, "2026-12-25T02:00:00.000Z");
  assert.equal(thu.ends_at, "2026-12-25T05:00:00.000Z");
  assert.equal(thu.community, "San Luis Obispo");
  assert.equal(thu.category, "Food & Drink");
});

test("seasonal markets appear in season", () => {
  const { rows } = buildRows({ now: new Date("2027-06-01T19:00:00Z"), weeks: 2 });
  assert.ok(rows.some((r) => r.id.startsWith("fm-avila-beach-fri-")));
  assert.ok(rows.some((r) => r.id.startsWith("fm-cayucos-fri-")));
});

test("skip list matches yearly and one-off dates", () => {
  assert.equal(isSkipped("2027-12-25"), true);
  assert.equal(isSkipped("2027-07-04", ["2027-07-04"]), true);
  assert.equal(isSkipped("2027-07-05", ["2027-07-04"]), false);
});
