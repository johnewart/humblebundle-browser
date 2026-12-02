// Steam match + overall rating per title, and a slow background pass for the list.
import { findMatch, getReviews, SteamBlockedError, type SteamMatch, type SteamReviews } from "../steam";

export interface SteamInfo {
  appId: number;
  name: string;
  image?: string;
  pct: number | null; // % positive, null when there are no reviews
  total: number;
  desc?: string; // "Very Positive", ...
}

/** force skips the cache (the detail panel's reload button). */
export async function steamInfoFor(title: string, force = false): Promise<SteamInfo | null> {
  const m = await findMatch(title, force);
  if (!m) return null;
  // A failed review lookup still leaves us the match (image, screenshots); not cached, so it retries later.
  const r = await getReviews(m.id, force).catch(() => null);
  const total = r?.total_reviews ?? 0;
  return {
    appId: m.id,
    name: m.name,
    image: m.image,
    total,
    pct: total ? Math.round((100 * (r?.total_positive ?? 0)) / total) : null,
    desc: r?.review_score_desc,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Steam info for the titles already in the cache, without any network request. */
export async function cachedInfoFor(titles: string[]): Promise<Record<string, SteamInfo | null>> {
  type Entry<T> = { value: T } | undefined;
  const matches = await chrome.storage.local.get(titles.map((t) => `steam:match:${norm(t)}`));
  const out: Record<string, SteamInfo | null> = {};
  const found: [string, SteamMatch][] = [];
  for (const t of titles) {
    const e = matches[`steam:match:${norm(t)}`] as Entry<SteamMatch | null>;
    if (!e) continue;
    if (e.value === null) out[t] = null;
    else found.push([t, e.value]);
  }
  const reviews = await chrome.storage.local.get(found.map(([, m]) => `steam:rating:${m.id}`));
  for (const [t, m] of found) {
    const r = (reviews[`steam:rating:${m.id}`] as Entry<SteamReviews | null>)?.value;
    const total = r?.total_reviews ?? 0;
    out[t] = {
      appId: m.id,
      name: m.name,
      image: m.image,
      total,
      pct: total ? Math.round((100 * (r?.total_positive ?? 0)) / total) : null,
      desc: r?.review_score_desc,
    };
  }
  return out;
}

/** Steam's own color bands: positive from 70%, mixed from 40%. */
export function ratingClass(pct: number | null | undefined): string {
  if (pct === null || pct === undefined) return "none";
  return pct >= 70 ? "pos" : pct >= 40 ? "mixed" : "neg";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isCached = async (title: string) => {
  const key = `steam:match:${title.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  return key in (await chrome.storage.local.get(key));
};

// Each uncached game costs 2 requests (search + reviews). 4 s per game is ~30 requests a minute,
// well under Steam's store API limit (roughly 200 per 5 minutes).
const GAP_MS = 4_000;
const BLOCKED_WAIT_MS = 10 * 60_000;

/**
 * Looks up each title ONE at a time, pausing after each uncached lookup, so it stays under
 * Steam's rate limit and leaves room for clicks. Reports each result and the title in progress.
 * If Steam blocks us (403/429) it stops sending anything for 10 minutes, then retries the same title.
 * Any other error skips the title.
 */
export async function enrichAll(
  titles: string[],
  onResult: (title: string, info: SteamInfo | null) => void,
  onCurrent: (title: string | null) => void,
  onBlocked: (until: Date | null) => void,
  cancelled: () => boolean,
): Promise<void> {
  for (let i = 0; i < titles.length && !cancelled(); ) {
    const title = titles[i];
    const fromCache = await isCached(title);
    onCurrent(title);
    try {
      onResult(title, await steamInfoFor(title));
    } catch (e) {
      if (e instanceof SteamBlockedError) {
        onCurrent(null);
        onBlocked(new Date(Date.now() + BLOCKED_WAIT_MS));
        // Sleep in short steps so pausing takes effect promptly.
        for (let waited = 0; waited < BLOCKED_WAIT_MS && !cancelled(); waited += 5_000) await sleep(5_000);
        onBlocked(null);
        continue; // same title again
      }
    }
    i++;
    if (!fromCache) await sleep(GAP_MS);
  }
  onCurrent(null);
}
