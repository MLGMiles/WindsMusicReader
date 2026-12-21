import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanTitle, isJunkWord, nameFromFileName, titleCase } from "../src/lib/titles.ts";

test("Roman numeral V and X stay capitals in the middle of a title", () => {
  assert.equal(titleCase("symphony V in e minor"), "Symphony V in E Minor");
  assert.equal(titleCase("Suite X for band"), "Suite X for Band");
});

test("lowercase v is kept as 'versus'", () => {
  assert.equal(titleCase("Smith v Jones"), "Smith v Jones");
});

test("key letters and accidentals", () => {
  assert.equal(titleCase("concerto in a minor"), "Concerto in A Minor");
  assert.equal(titleCase("sonata in b-flat major"), "Sonata in B-flat Major");
  assert.equal(titleCase("prelude in f-sharp minor"), "Prelude in F-sharp Minor");
});

test("small words stay lowercase except first and last", () => {
  assert.equal(titleCase("the march of the toreadors"), "The March of the Toreadors");
});

test("acronyms and mixed case are kept", () => {
  assert.equal(titleCase("BWV 1007 prelude"), "BWV 1007 Prelude");
});

test("a title in all capitals is fixed", () => {
  assert.equal(titleCase("OVERTURE TO EGMONT"), "Overture to Egmont");
});

test("file names become readable titles", () => {
  assert.equal(
    nameFromFileName("208781780-Overture-Egmont-Beethoven-pdf.pdf"),
    "Overture Egmont Beethoven",
  );
  assert.equal(nameFromFileName("IMSLP12345-Clair_de_Lune.pdf"), "Clair de Lune");
});

test("web addresses and site names are removed", () => {
  assert.equal(cleanTitle("Nocturne Op 9 www.example.com"), "Nocturne Op 9");
  assert.equal(cleanTitle("Canon in D - IMSLP"), "Canon in D");
});

test("an empty name falls back to something", () => {
  assert.equal(nameFromFileName(".pdf"), ".pdf".replace(/\.pdf$/i, "").trim() || "Untitled");
});

test("junk words are recognised, catalogue numbers are not", () => {
  assert.equal(isJunkWord("a8f3k2"), true);
  assert.equal(isJunkWord("xkqzrtplmn"), true);
  assert.equal(isJunkWord("BWV1007"), false);
  assert.equal(isJunkWord("Trumpet1"), false);
});

test("site names, domains and 'pdf' are removed only as whole words", () => {
  assert.equal(cleanTitle("Clair de Lune pdf free"), "Clair de Lune");
  assert.equal(cleanTitle("pdf Canon in D"), "Canon in D");
  assert.equal(cleanTitle("Canon in D imslp imslp"), "Canon in D");
  assert.equal(cleanTitle("Spdf Canon"), "Spdf Canon");
  assert.equal(cleanTitle("A.com B"), "B");
  assert.equal(cleanTitle("Suite 1812 and 20481 and 2024"), "Suite 1812 and and 2024");
});
