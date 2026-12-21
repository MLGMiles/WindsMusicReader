import assert from "node:assert/strict";
import { test } from "node:test";

import { buildImagePdf } from "../src/lib/pdf-writer.ts";

const page = (n) => ({
  jpeg: new Uint8Array([0xff, 0xd8, n, 0xff, 0xd9]),
  pixelWidth: 10,
  pixelHeight: 20,
  pointWidth: 612,
  pointHeight: 792,
});

test("the cross-reference table points at the objects", () => {
  const bytes = buildImagePdf([page(1), page(2)]);
  const text = Buffer.from(bytes).toString("latin1");
  const start = Number(/startxref\n(\d+)\n%%EOF/.exec(text)[1]);
  assert.equal(text.slice(start, start + 4), "xref");
  const entries = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(entries.length, 8); // catalog, page tree, 2 × (page, contents, image) minus none
  entries.forEach((offset, i) => {
    assert.ok(text.slice(offset).startsWith(`${i + 1} 0 obj`), `object ${i + 1} at ${offset}`);
  });
});

test("the page tree counts the pages", () => {
  const text = Buffer.from(buildImagePdf([page(1), page(2), page(3)])).toString("latin1");
  assert.match(text, /\/Count 3/);
});
