import assert from "node:assert/strict";
import { test } from "node:test";

import { ACCENTS, accentHex } from "../src/lib/accent.ts";

test("accent picks light or dark variants", () => {
  assert.equal(accentHex("red", false), "#ff3b30");
  assert.equal(accentHex("red", true), "#ff453a");
});

test("unknown or missing accent falls back to blue", () => {
  assert.equal(accentHex(undefined, false), ACCENTS.blue.light);
  assert.equal(accentHex("nope", true), ACCENTS.blue.dark);
});
