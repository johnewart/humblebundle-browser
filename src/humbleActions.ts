// Finds the current hashes of Humble's Next.js server actions, by name, in the site's own JavaScript.
// Each page's HTML lists its /_next/static/chunks/*.js files; those contain lines like
//   createServerReference)("602732ef…", x.callServer, void 0, x.findSourceMapURL, "filterUserLibrary")
// The hashes change when Humble deploys; the names do not (unless Humble renames the function).
import { runInSite } from "./tabs";

export const LIBRARY_ACTION = "filterUserLibrary";
export const REVEAL_ACTION = "redeemEntitlementAction";

// Runs in the humblebundle.com tab: self-contained.
async function scanActions(pages: string[]): Promise<Record<string, string>> {
  const chunks = new Set<string>();
  for (const page of pages) {
    const html = await (await fetch(page, { credentials: "include" })).text();
    // Script tags and the router payload both mention chunk paths.
    for (const m of html.matchAll(/static\/chunks\/[A-Za-z0-9._~\-\/%]+?\.js/g)) chunks.add("/_next/" + m[0]);
  }
  const found: Record<string, string> = {};
  const ref = /createServerReference\)\(\s*"([0-9a-f]{40,})"[^;]*?"([A-Za-z_$][\w$]*)"\s*\)/g;
  await Promise.all(
    [...chunks].map(async (url) => {
      try {
        const js = await (await fetch(url)).text();
        for (const m of js.matchAll(ref)) found[m[2]] = m[1];
      } catch {
        // ignore a chunk that fails to load
      }
    }),
  );
  return found;
}

/**
 * Looks the actions up afresh. sampleItemId lets it include an item page, where the reveal
 * action's code lives. Returns name -> hash for every action found.
 */
export async function discoverActions(sampleItemId?: string): Promise<Record<string, string>> {
  const pages = ["/home/library"];
  if (sampleItemId) pages.push(`/home/library/content/${encodeURIComponent(sampleItemId)}`);
  return runInSite("https://www.humblebundle.com/*", "https://www.humblebundle.com/home/library", scanActions, [pages]);
}
