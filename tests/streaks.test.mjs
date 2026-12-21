import assert from "node:assert/strict";
import { test } from "node:test";

import { computeStreaks, dayCount } from "../src/lib/streaks.ts";

const day = (s) => ({ seconds: s });
const today = new Date(2026, 11, 20, 9, 30);

test("empty log has no streak", () => {
  assert.deepEqual(computeStreaks({}, today), { current: 0, longest: 0, today: false });
});

test("counts consecutive days ending today", () => {
  const log = { "2026-12-18": day(60), "2026-12-19": day(60), "2026-12-20": day(5) };
  assert.deepEqual(computeStreaks(log, today), { current: 3, longest: 3, today: true });
});

test("streak survives until a whole day is missed", () => {
  const log = { "2026-12-18": day(60), "2026-12-19": day(60) };
  assert.equal(computeStreaks(log, today).current, 2);
  assert.equal(computeStreaks(log, today).today, false);
  const missed = { "2026-12-17": day(60), "2026-12-18": day(60) };
  assert.equal(computeStreaks(missed, today).current, 0);
  assert.equal(computeStreaks(missed, today).longest, 2);
});

test("longest streak can be in the past, and crosses month and year ends", () => {
  const log = {
    "2026-12-30": day(10),
    "2026-12-31": day(10),
    "2027-01-01": day(10),
    "2027-01-02": day(10),
    "2027-01-10": day(10),
  };
  const s = computeStreaks(log, new Date(2027, 0, 10));
  assert.equal(s.current, 1);
  assert.equal(s.longest, 4);
});

test("minSeconds only counts days that reached the goal", () => {
  const log = { "2026-12-19": day(1800), "2026-12-20": day(100) };
  assert.equal(computeStreaks(log, today, 1800).current, 1);
  assert.equal(computeStreaks(log, today, 1800).today, false);
});

test("zero-second days do not count", () => {
  assert.equal(computeStreaks({ "2026-12-20": day(0) }, today).current, 0);
});

test("dayCount pluralizes", () => {
  assert.equal(dayCount(1), "1 day");
  assert.equal(dayCount(2), "2 days");
});
