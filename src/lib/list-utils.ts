/** Small list helpers for the website (no imports, so they can be tested on their own). */

/** "Band, Solo,,Etudes" → ["Band", "Solo", "Etudes"]; repeats (any case) are dropped. */
export function parseTags(text: string) {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const tag = raw.trim();
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      tags.push(tag);
    }
  }
  return tags;
}

/** Moves the item at `from` to `to` (a new list); out-of-range moves change nothing. */
export function moveItem<T>(list: T[], from: number, to: number) {
  if (to < 0 || to >= list.length || from < 0 || from >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
