import assert from "node:assert/strict";
import { test } from "node:test";

import { moveItem, parseTags } from "../src/lib/list-utils.ts";

test("tags are split, trimmed and de-duplicated", () => {
  assert.deepEqual(parseTags("Band, Solo,,Etudes"), ["Band", "Solo", "Etudes"]);
  assert.deepEqual(parseTags("band, Band\n Solo "), ["band", "Solo"]);
  assert.deepEqual(parseTags("  "), []);
});

test("an item moves up and down; impossible moves change nothing", () => {
  assert.deepEqual(moveItem(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
  const list = ["a", "b"];
  assert.equal(moveItem(list, 0, 5), list);
  assert.equal(moveItem(list, -1, 0), list);
  assert.equal(moveItem(list, 1, 1), list);
});
