// Public Steam store endpoints (no login needed).
import { cached, DAY } from "./cache";

export interface SteamDetails {
  name: string;
  short_description?: string;
  header_image?: string;
  screenshots?: { id: number; path_thumbnail: string; path_full: string }[];
  genres?: { description: string }[];
  release_date?: { date?: string };
}

export interface SteamReviews {
  review_score_desc?: string; // "Very Positive", ...
  total_positive?: number;
  total_reviews?: number;
}

/** Steam answers 403 or 429 when it has temporarily blocked this IP for too many requests. */
export class SteamBlockedError extends Error {}

function check(res: Response, what: string) {
  if (res.status === 403 || res.status === 429) throw new SteamBlockedError(`Steam ${what} HTTP ${res.status}`);
  if (!res.ok) throw new Error(`Steam ${what} HTTP ${res.status}`);
}

export interface SteamUserData {
  loggedIn: boolean;
  owned: number[];
  wishlist: number[];
}

/**
 * The logged-in user's owned apps and wishlist, from the store's own endpoint. Uses the Steam
 * login cookies of this browser; when logged out Steam returns empty lists. Cached for an hour.
 */
export function getUserData(force = false): Promise<SteamUserData> {
  return cached("steam:userdata", 60 * 60 * 1000, async () => {
    const res = await fetch("https://store.steampowered.com/dynamicstore/userdata/", { credentials: "include" });
    check(res, "userdata");
    const body = (await res.json()) as { rgOwnedApps?: number[]; rgWishlist?: number[] };
    const owned = body.rgOwnedApps ?? [];
    const wishlist = body.rgWishlist ?? [];
    return { loggedIn: owned.length > 0 || wishlist.length > 0, owned, wishlist };
  }, force);
}

export function storeUrl(appId: number) {
  return `https://store.steampowered.com/app/${appId}/`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export interface SteamMatch {
  id: number;
  name: string;
  image?: string; // small capsule image
}

/**
 * Humble no longer gives Steam app IDs, so look the title up in Steam's store search.
 * Prefers an exact (normalized) name match, else the first result. Can pick the wrong game.
 */
export function findMatch(title: string, force = false): Promise<SteamMatch | null> {
  return cached(`steam:match:${norm(title)}`, 30 * DAY, async () => {
    const res = await fetch(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=US`,
    );
    check(res, "storesearch");
    const body = (await res.json()) as { items?: { id: number; name: string; tiny_image?: string }[] };
    const items = body.items ?? [];
    const best = items.find((i) => norm(i.name) === norm(title)) ?? items[0];
    return best ? { id: best.id, name: best.name, image: best.tiny_image } : null;
  }, force);
}

export function getDetails(appId: number, force = false): Promise<SteamDetails | null> {
  return cached(`steam:details:${appId}`, 14 * DAY, async () => {
    const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=english`);
    check(res, "appdetails");
    const body = await res.json();
    const entry = body?.[appId];
    return entry?.success ? (entry.data as SteamDetails) : null;
  }, force);
}

/**
 * Overall review summary. /appreviews now redirects to the store homepage, so this uses the
 * store's hover-card endpoint, which carries the same summary ("Very Positive", counts).
 */
export function getReviews(appId: number, force = false): Promise<SteamReviews | null> {
  return cached(`steam:rating:${appId}`, 3 * DAY, async () => {
    const res = await fetch(`https://store.steampowered.com/apphoverpublic/${appId}?l=english&json=1`);
    check(res, "apphoverpublic");
    const body = (await res.json()) as {
      ReviewSummary?: { strReviewSummary?: string; cReviews?: number; cRecommendationsPositive?: number };
    };
    const s = body.ReviewSummary;
    if (!s) return null;
    return {
      review_score_desc: s.strReviewSummary,
      total_reviews: s.cReviews ?? 0,
      total_positive: s.cRecommendationsPositive ?? 0,
    };
  }, force);
}
