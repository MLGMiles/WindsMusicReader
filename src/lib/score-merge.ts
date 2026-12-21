import type { Score } from "./storage";

/**
 * The rules sync uses to decide which side wins for a score. Kept apart from sync.ts (which talks
 * to the server) so they can be tested on their own.
 */

/** `at`: when composer or tags changed; `titleAt`: when the title was last renamed. */
export type RemoteMeta = { composer?: string; tags?: string[]; at: number; titleAt?: number };

/** Titles compared loosely: case, spaces and punctuation don't matter. */
export const titleKey = (title: string) =>
  title
    .toLowerCase()
    .replace(/\.pdf$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Whether a score on this device that the server doesn't know is the same piece as a server
 * score: same title, and both page counts known and equal (a title alone could be a different
 * piece).
 */
export function sameScore(
  local: { title: string; pageCount?: number },
  remote: { title: string; page_count: number | null },
) {
  const key = titleKey(local.title);
  if (!key || key === "untitled") return false;
  return (
    titleKey(remote.title) === key &&
    remote.page_count != null &&
    local.pageCount != null &&
    remote.page_count === local.pageCount
  );
}

/**
 * Which side's title wins. The title has its own rename time (kept in `meta`), so turning a page
 * on one device can't undo a rename made on another. Without rename times (older data, or a
 * database without the meta column) the side with the newer score row wins.
 */
export function titleSides(input: {
  hasMeta: boolean;
  remoteNewer: boolean;
  localNewer: boolean;
  remoteTitleAt: number;
  localTitleAt: number;
}) {
  const remoteAt = input.hasMeta ? input.remoteTitleAt : 0;
  const localAt = input.hasMeta ? input.localTitleAt : 0;
  const timed = remoteAt > 0 || localAt > 0;
  return {
    fromRemote: timed ? remoteAt > localAt : input.remoteNewer,
    fromLocal: timed ? localAt > remoteAt : input.localNewer,
  };
}

/** The meta both sides should end up with: newer composer and tags, newer rename time. */
export function mergeMeta(local: Score, remote: RemoteMeta | null | undefined): RemoteMeta {
  const localAt = local.metaUpdatedAt ?? 0;
  const remoteAt = remote?.at ?? 0;
  const from =
    remoteAt > localAt
      ? { composer: remote?.composer, tags: remote?.tags }
      : { composer: local.composer, tags: local.tags };
  const titleAt = Math.max(local.titleUpdatedAt ?? 0, remote?.titleAt ?? 0);
  return {
    ...(from.composer ? { composer: from.composer } : {}),
    ...(from.tags?.length ? { tags: from.tags } : {}),
    at: Math.max(localAt, remoteAt),
    ...(titleAt ? { titleAt } : {}),
  };
}

/**
 * When the user last changed the score itself (not just turned a page): used to decide whether
 * an edit made here should bring back a score deleted on another device.
 */
export const editedAt = (s: Score) =>
  Math.max(
    s.addedAt ?? 0,
    s.titleUpdatedAt ?? 0,
    s.metaUpdatedAt ?? 0,
    s.annotationsUpdatedAt ?? 0,
  );
