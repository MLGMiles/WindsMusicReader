import assert from "node:assert/strict";
import { test } from "node:test";

import { dayColor, dayTextColor } from "../src/lib/practice-colors.ts";

test("no practice has no color", () => {
  assert.equal(dayColor(0, 1800), null);
  assert.equal(dayColor(0, 1800, true), null);
});

test("default palette is unchanged", () => {
  assert.equal(dayColor(1800, 1800), "#2ee55a");
  assert.equal(dayColor(900, 1800), "hsl(55, 85%, 50%)");
  assert.equal(dayTextColor(100, 1800), "#ffffff");
  assert.equal(dayTextColor(1800, 1800), "#1c1c1e");
});

test("color-blind palette gets darker toward the goal and stays capped", () => {
  assert.equal(dayColor(1800, 1800, true), "hsl(220, 90%, 35%)");
  assert.equal(dayColor(9000, 1800, true), "hsl(220, 90%, 35%)");
  assert.equal(dayColor(180, 1800, true), "hsl(67, 90%, 76%)");
  assert.equal(dayTextColor(180, 1800, true), "#1c1c1e");
  assert.equal(dayTextColor(1800, 1800, true), "#ffffff");
});
