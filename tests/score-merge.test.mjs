import assert from "node:assert/strict";
import { test } from "node:test";

import {
  editedAt,
  mergeMeta,
  sameScore,
  titleKey,
  titleSides,
} from "../src/lib/score-merge.ts";

const score = (extra = {}) => ({ id: "a", title: "Song", addedAt: 100, lastPage: 0, ...extra });

test("a rename survives a later page turn on another device", () => {
  // B renamed at t=200; A turned a page at t=300, so A's score row is newer.
  const sides = titleSides({
    hasMeta: true,
    remoteNewer: true, // seen from B: the server row (A's page turn) is newer
    localNewer: false,
    remoteTitleAt: 0,
    localTitleAt: 200,
  });
  assert.equal(sides.fromLocal, true);
  assert.equal(sides.fromRemote, false);
});

test("the newer rename wins", () => {
  const sides = titleSides({
    hasMeta: true,
    remoteNewer: false,
    localNewer: true,
    remoteTitleAt: 500,
    localTitleAt: 200,
  });
  assert.equal(sides.fromRemote, true);
  assert.equal(sides.fromLocal, false);
});

test("without rename times the newer row wins", () => {
  const remote = titleSides({
    hasMeta: true,
    remoteNewer: true,
    localNewer: false,
    remoteTitleAt: 0,
    localTitleAt: 0,
  });
  assert.deepEqual(remote, { fromRemote: true, fromLocal: false });
  const noMeta = titleSides({
    hasMeta: false,
    remoteNewer: false,
    localNewer: true,
    remoteTitleAt: 900,
    localTitleAt: 100,
  });
  assert.deepEqual(noMeta, { fromRemote: false, fromLocal: true });
});

test("merged meta takes the newer composer and the newer rename time", () => {
  const local = score({ composer: "Old", metaUpdatedAt: 10, titleUpdatedAt: 300 });
  const merged = mergeMeta(local, { composer: "New", tags: ["Band"], at: 20, titleAt: 100 });
  assert.deepEqual(merged, { composer: "New", tags: ["Band"], at: 20, titleAt: 300 });
  const kept = mergeMeta(score({ composer: "Mine", metaUpdatedAt: 50 }), { composer: "Theirs", at: 20 });
  assert.equal(kept.composer, "Mine");
  assert.equal(kept.at, 50);
});

test("turning pages does not count as editing a score", () => {
  const read = score({ updatedAt: 9_999 });
  assert.equal(editedAt(read), 100); // only when it was added
  assert.equal(editedAt(score({ annotationsUpdatedAt: 400 })), 400);
  assert.equal(editedAt(score({ titleUpdatedAt: 700, metaUpdatedAt: 500 })), 700);
});

test("titles match loosely", () => {
  assert.equal(titleKey("Clair  de Lune.pdf"), "clair de lune");
  assert.equal(titleKey("Clair-de-Lune"), "clair de lune");
});

test("duplicates are linked only when page counts are known and equal", () => {
  const remote = { title: "Clair de Lune", page_count: 5 };
  assert.equal(sameScore({ title: "clair de lune", pageCount: 5 }, remote), true);
  assert.equal(sameScore({ title: "clair de lune", pageCount: 6 }, remote), false);
  assert.equal(sameScore({ title: "clair de lune" }, remote), false);
  assert.equal(sameScore({ title: "clair de lune", pageCount: 5 }, { ...remote, page_count: null }), false);
  assert.equal(sameScore({ title: "Untitled", pageCount: 5 }, { title: "Untitled", page_count: 5 }), false);
});
