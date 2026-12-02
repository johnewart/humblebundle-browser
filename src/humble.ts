// Humble Bundle's redesigned library: a Next.js server action, POST /home/library.
// Next.js refuses server actions whose Origin is not humblebundle.com, so the request is
// run inside a humblebundle.com tab via chrome.scripting (opened in the background if needed).
import { cached, DAY } from "./cache";
import { discoverActions, LIBRARY_ACTION } from "./humbleActions";

const LIBRARY_URL = "https://www.humblebundle.com/home/library";

// The action ID is a build hash; it changes when Humble deploys. Overridable in the UI.
export const DEFAULT_ACTION_ID = "602732ef35bb92c7b7b50878afc3878e94f4d49157";
const ACTION_ID_KEY = "humble:actionId";

// Router state for /home/library, copied from the site's own request.
const ROUTER_STATE_TREE =
  "%5B%22%22%2C%7B%22children%22%3A%5B%22(default)%22%2C%7B%22children%22%3A%5B%22(account)%22%2C%7B%22children%22%3A%5B%22home%22%2C%7B%22children%22%3A%5B%22library%22%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C0%5D%7D%2Cnull%2Cnull%2C4%5D%7D%2Cnull%2Cnull%2C8%5D%7D%2Cnull%2Cnull%2C8%5D%7D%2Cnull%2Cnull%2C8%5D%7D%2Cnull%2Cnull%2C24%5D";

const PAGE_SIZE = 100; // the site uses 5; if the server caps it, totalPages still tells us how many pages there are

export class NotLoggedInError extends Error {}
export class ActionIdError extends Error {}

// Only the fields we use; all optional because none of this is documented.
export interface HumbleKey {
  id: string;
  title?: string;
  type?: string; // "steam", "gog", ...
  redemptionData?: { keyFormatted?: string | null } | null;
  redeemedAt?: string | null;
  redemptionExpiryDate?: string | null;
  giftStatus?: string;
  expired?: boolean;
  redeemable?: boolean;
}

export interface HumbleEntitlement {
  id: string;
  title: string;
  subTitle?: string;
  type?: string;
  contentId?: string;
  entitlements?: { keys?: HumbleKey[]; downloads?: unknown[] };
  deliveryMethods?: string[];
}

interface LibraryPage {
  results: HumbleEntitlement[];
  pagination?: { page: number; totalPages: number; totalDocs: number };
  success?: boolean;
}

export async function getActionId(): Promise<string> {
  const v = (await chrome.storage.local.get(ACTION_ID_KEY))[ACTION_ID_KEY];
  return typeof v === "string" && v ? v : DEFAULT_ACTION_ID;
}

export async function setActionId(id: string): Promise<void> {
  await chrome.storage.local.set({ [ACTION_ID_KEY]: id.trim() });
}

async function humbleTab(): Promise<number> {
  const [tab] = await chrome.tabs.query({ url: "https://www.humblebundle.com/*" });
  if (tab?.id !== undefined && tab.status === "complete") return tab.id;
  const created = tab ?? (await chrome.tabs.create({ url: LIBRARY_URL, active: false }));
  const id = created.id!;
  await new Promise<void>((resolve) => {
    const listener = (tabId: number, info: chrome.tabs.TabChangeInfo) => {
      if (tabId === id && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
  return id;
}

// Runs inside the humblebundle.com tab: must be self-contained (no outer variables).
async function postLibraryAction(actionId: string, tree: string, page: number, limit: number) {
  const fd = new FormData();
  // React encodes the action's (prevState, formData) arguments like this: field "0" is the
  // argument list, "$K1" points at the form fields prefixed with "_1_".
  fd.append("_1_requestId", String(page));
  fd.append("_1_query", "");
  fd.append("_1_sort", "mostRecent");
  fd.append("_1_cursor", String((page - 1) * limit));
  fd.append("_1_page", String(page));
  fd.append("_1_limit", String(limit));
  fd.append("_1_hideRevealed", "false");
  fd.append("_1_hideExpired", "false");
  fd.append("_1_dateExpires", "0");
  fd.append("0", JSON.stringify([{ results: [], success: true, requestId: String(page - 1) }, "$K1"]));
  const res = await fetch("/home/library", {
    method: "POST",
    credentials: "include",
    headers: { accept: "text/x-component", "next-action": actionId, "next-router-state-tree": tree },
    body: fd,
  });
  return { status: res.status, type: res.headers.get("content-type") ?? "", text: await res.text() };
}

/** Finds the line of a React Server Components ("N:{json}") response that holds the results. */
export function parseRsc(text: string): LibraryPage | null {
  for (const line of text.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    try {
      const value = JSON.parse(line.slice(colon + 1));
      if (value && Array.isArray(value.results)) return value as LibraryPage;
    } catch {
      // not a JSON line
    }
  }
  return null;
}

async function fetchPage(tabId: number, actionId: string, page: number): Promise<LibraryPage> {
  const [injected] = await chrome.scripting.executeScript({
    target: { tabId },
    func: postLibraryAction,
    args: [actionId, ROUTER_STATE_TREE, page, PAGE_SIZE],
  });
  const r = injected?.result as { status: number; type: string; text: string } | undefined;
  if (!r) throw new Error("Could not run the request in the Humble tab.");
  if (r.status === 401 || r.status === 403) throw new NotLoggedInError();
  if (r.status === 400 || r.status === 404 || /server action/i.test(r.text)) {
    throw new ActionIdError(`Humble rejected the library action (HTTP ${r.status}); the action ID is probably outdated.`);
  }
  if (!r.type.includes("x-component")) throw new NotLoggedInError();
  const parsed = parseRsc(r.text);
  if (!parsed) throw new Error(`Unexpected response from Humble (HTTP ${r.status}): ${r.text.slice(0, 300)}`);
  return parsed;
}

/** For the setup screen: can we read the library? Finds a new action hash once if needed. */
export async function checkHumbleLogin(): Promise<boolean> {
  const tabId = await humbleTab();
  try {
    await fetchPage(tabId, await getActionId(), 1);
    return true;
  } catch (e) {
    if (e instanceof NotLoggedInError) return false;
    if (!(e instanceof ActionIdError)) throw e;
    const fresh = (await discoverActions().catch(() => ({} as Record<string, string>)))[LIBRARY_ACTION];
    if (!fresh) throw e;
    await setActionId(fresh);
    try {
      await fetchPage(tabId, fresh, 1);
      return true;
    } catch (e2) {
      if (e2 instanceof NotLoggedInError) return false;
      throw e2;
    }
  }
}

/** Loads the whole library, page by page. Cached for a day; force reloads. */
export async function loadLibrary(
  onProgress: (done: number, total: number) => void,
  force = false,
): Promise<HumbleEntitlement[]> {
  return cached("humble:library", DAY, async () => {
    const tabId = await humbleTab();
    let actionId = await getActionId();
    let refreshed = false;
    // If Humble rejects the hash (a new release), look up the current one by name and retry once.
    const fetchWithRefresh = async (page: number): Promise<LibraryPage> => {
      try {
        return await fetchPage(tabId, actionId, page);
      } catch (e) {
        if (!(e instanceof ActionIdError) || refreshed) throw e;
        refreshed = true;
        const fresh = (await discoverActions().catch(() => ({} as Record<string, string>)))[LIBRARY_ACTION];
        if (!fresh || fresh === actionId) throw e;
        actionId = fresh;
        await setActionId(fresh);
        return fetchPage(tabId, actionId, page);
      }
    };
    const all: HumbleEntitlement[] = [];
    let page = 1;
    let totalPages = 1;
    do {
      const p = await fetchWithRefresh(page);
      all.push(...p.results);
      totalPages = p.pagination?.totalPages ?? page;
      onProgress(all.length, p.pagination?.totalDocs ?? all.length);
      if (p.results.length === 0) break;
      page++;
    } while (page <= totalPages);
    // Pages can overlap if the paging fields are not what we think; keep one copy per id.
    return [...new Map(all.map((e) => [e.id, e])).values()];
  }, force);
}
