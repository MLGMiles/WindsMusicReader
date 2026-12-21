/** Cleaning up and capitalizing score titles. Pure functions, no imports (so they can be tested on their own). */

/**
 * A readable name from a file name: "208781780-Overture-Egmont-Beethoven-pdf.pdf" becomes
 * "Overture Egmont Beethoven".
 */
export function nameFromFileName(fileName: string) {
  const cleaned = cleanTitle(cleanTitle(fileName).replace(/[_-]+/g, " "));
  return cleaned || fileName.replace(/\.pdf$/i, "").trim() || "Untitled";
}

/** Names of sites that score downloads often carry in their titles or file names. */
const SITE_WORDS =
  /(^|[^a-z])(?:imslp|pmlp\d*|petrucci\s+music\s+library|pdf\s*coffee|scribd|dokumen\s*pub|musescore|musicnotes|sheet\s*music\s*plus|sheetmusicplus|free\s*scores|8notes|vdoc\s*pub|idoc\s*pub|pdfroom|z\s*library)(?![a-z])/gi;
const DOMAIN =
  /(^|[^\w.])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|info|pub|co|uk|de|fr|it|ru|edu|gov|biz|me|us|ca|au|nl|es|pl|jp|cz|app|site|online)(?![a-z0-9])(?:\/\S*)?/gi;
const SEPARATOR = "[-–—|:_~/]";

/** Catalogue numbers that mix letters and digits on purpose: BWV1007, K525, Op27, HWV56… */
const CATALOGUE = /^(?:bwv|kv?|op|opus|no|nr|hob|d|rv|hwv|woo|s|l|twv|sz|bb|m|mvt|wq|h)\.?\d+[a-z]?$/i;

/**
 * True for a word that is an ID or a code rather than part of a title: a mix of letters
 * and digits that switches back and forth (a8f3k2, 5f2e9c1d), a long code
 * (Xk29Pq83Lm0z), or a long run of letters with almost no vowels (xkqzrtplmn).
 */
export function isJunkWord(word: string) {
  const bare = word.replace(/^[.'"]+|[.'"]+$/g, "");
  if (bare.length < 5 || CATALOGUE.test(bare)) return false;
  const hasDigit = /\d/.test(bare);
  const hasLetter = /[a-z]/i.test(bare);
  if (hasDigit && hasLetter) {
    const runs = bare.match(/\d+|[a-z]+/gi)?.length ?? 0;
    // "Trumpet1", "2ndMvt" are fine; "a8f3k2" or a 12-character code is not.
    if (runs >= 3 || bare.length >= 12) return true;
    // Hex IDs: "5f2e9c" (letters only a–f).
    return /^[0-9a-f]{6,}$/i.test(bare) && !/^[a-f]+$/i.test(bare);
  }
  if (hasLetter && /^[a-z]+$/i.test(bare) && bare.length >= 8) {
    const vowels = (bare.match(/[aeiouyäöüéèáàíóú]/gi) ?? []).length;
    if (vowels / bare.length < 0.15) return true;
    // Random mixed case such as "xKqTzPwR": many case switches inside the word.
    const switches = (bare.slice(1).match(/[a-z][A-Z]|[A-Z][a-z]/g) ?? []).length;
    if (switches >= 4) return true;
  }
  return false;
}

/** Words kept lowercase in a title unless they come first or last. */
const SMALL_WORDS = new Set(
  "a an the and but or nor for so yet as at by in of off on per to up via vs v from into with over than und et e y de da di del della des du la le les von van der den für fur zu au aux".split(" "),
);
const ROMAN = /^(?:[ivx]+)$/i;

/**
 * Title capitalization: capitalize each word except short articles, conjunctions and
 * prepositions (and, the, of, in…) in the middle. The first and last words, and words after
 * a colon or dash, are always capitalized. Words that already have capitals inside them
 * (BWV, McCartney, iPad), Roman numerals (II, IV) and key letters ("in a minor" → "in A Minor")
 * are kept or fixed up.
 */
export function titleCase(title: string) {
  const shouting = /[A-Z]/.test(title) && !/[a-z]/.test(title);
  const parts = title.split(/(\s+)/);
  const words = parts.filter((part) => part.trim());
  let index = -1;
  let afterBreak = true;
  return parts
    .map((part) => {
      if (!part.trim()) return part;
      index += 1;
      const first = index === 0 || afterBreak;
      const last = index === words.length - 1;
      afterBreak = /[:\-–—|]$/.test(part) || /^[-–—|]$/.test(part);
      const previous = words[index - 1]?.toLowerCase();
      const pieces = part.split("-");
      return pieces
        .map((piece, i) => {
          // "B-flat", "F-sharp": the accidental stays lowercase after the key letter.
          if (i > 0 && /^(?:flat|sharp)$/i.test(piece) && /^[a-g]$/i.test(pieces[0]))
            return piece.toLowerCase();
          return fixWord(piece, { first: first && i === 0, last, previous, shouting });
        })
        .join("-");
    })
    .join("");
}

function fixWord(
  word: string,
  { first, last, previous, shouting }: { first: boolean; last: boolean; previous?: string; shouting: boolean },
) {
  const match = /^([^\p{L}\d]*)([\p{L}\d'’.]*)(.*)$/u.exec(word);
  if (!match || !match[2]) return word;
  const [, lead, core, tail] = match;
  const bare = core.replace(/\.$/, "");
  // Key letters after "in": "in a minor" → "in A Minor", "in b-flat" → "in B-flat".
  if (/^[a-g]$/i.test(bare) && previous === "in") return lead + core.toUpperCase() + tail;
  // A single capital I, V or X is a numeral ("Symphony V in E"); a lowercase "v" is "versus".
  if (ROMAN.test(bare) && (bare.length > 1 || bare === "I" || bare === "V" || bare === "X")) return lead + core.toUpperCase() + tail;
  // Keep acronyms and mixed case (BWV, IMSLP, iPad, McCartney), unless the whole title is in capitals.
  if (!shouting && /[A-Z]/.test(core.slice(1))) return word;
  const lower = core.toLocaleLowerCase();
  if (!first && !last && SMALL_WORDS.has(lower.replace(/\.$/, ""))) return lead + lower + tail;
  return lead + lower.charAt(0).toLocaleUpperCase() + lower.slice(1) + tail;
}

/**
 * Tidies a suggested score name: drops web addresses and domains, site names such as IMSLP
 * and PDF Coffee, "pdf", and numbers longer than 3 digits (except years like 1824).
 */
export function cleanTitle(title: string) {
  return title
    .replace(/\.pdf$/i, "")
    .replace(/(?:https?:\/\/|www\.)\S+/gi, " ")
    // No lookbehind (older Safari can't parse it): the character before a match is captured
    // and put back.
    .replace(DOMAIN, (_match, before: string) => `${before} `)
    .replace(SITE_WORDS, (_match, before: string) => `${before} `)
    .replace(/(^|[^a-z])pdf(?:[\s_-]*free)?(?![a-z])/gi, (_match, before: string) => `${before} `)
    .replace(/\d{4,}/g, (n) => (/^(1\d{3}|20\d{2})$/.test(n) ? n : " "))
    .replace(/[^\s_\-–—|:~/()[\],;]+/g, (word) => (isJunkWord(word) ? " " : word))
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(new RegExp(`\\s*${SEPARATOR}(?:\\s*${SEPARATOR})+\\s*`, "g"), (m) =>
      ` ${m.trim()[0]} `,
    )
    .replace(new RegExp(`^[\\s,.;]*(?:${SEPARATOR}[\\s,.;]*)*|(?:[\\s,;]*${SEPARATOR})*[\\s,;]*$`, "g"), "")
    .replace(/\s+/g, " ")
    .trim();
}
