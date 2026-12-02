// Revealing a Humble key in the extension. Humble's site does it with a Next.js server action:
// POST /home/library/content/{item id}, body [itemId, keyType, "$undefined"], answer
// {"success":true,"key":"..."}. Revealing is PERMANENT: the key can no longer be gifted.
import { runInSite } from "./tabs";
import { discoverActions, REVEAL_ACTION } from "./humbleActions";

export const DEFAULT_REVEAL_ACTION_ID = "70a063d851fa8043a39d236fb1e55ae89f6d4e56dc";
const REVEAL_ACTION_KEY = "humble:revealActionId";

export async function getRevealActionId(): Promise<string> {
  const v = (await chrome.storage.local.get(REVEAL_ACTION_KEY))[REVEAL_ACTION_KEY];
  return typeof v === "string" && v ? v : DEFAULT_REVEAL_ACTION_ID;
}

export async function setRevealActionId(id: string): Promise<void> {
  await chrome.storage.local.set({ [REVEAL_ACTION_KEY]: id.trim() });
}

export class RevealActionIdError extends Error {}

// Router state of the item's page, copied verbatim from the site's own request, with the item id swapped in.
const ROUTER_TREE_TEMPLATE =
  "%5B%22%22%2C%7B%22children%22%3A%5B%22(default)%22%2C%7B%22children%22%3A%5B%22(account)%22%2C%7B%22children%22%3A%5B%22home%22%2C%7B%22children%22%3A%5B%22library%22%2C%7B%22children%22%3A%5B%22content%22%2C%7B%22children%22%3A%5B%5B%22id%22%2C%22{ID}%22%2C%22d%22%2Cnull%5D%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C0%5D%7D%2Cnull%2Cnull%2C0%5D%7D%2Cnull%2Cnull%2C0%5D%7D%2Cnull%2Cnull%2C0%5D%7D%2Cnull%2Cnull%2C4%5D%7D%2Cnull%2Cnull%2C8%5D%7D%2Cnull%2Cnull%2C8%5D%7D%2Cnull%2Cnull%2C8%5D%7D%2Cnull%2Cnull%2C24%5D";

function routerTree(itemId: string): string {
  return ROUTER_TREE_TEMPLATE.replace("{ID}", encodeURIComponent(itemId));
}

// Runs in the humblebundle.com tab.
async function postReveal(actionId: string, tree: string, itemId: string, keyType: string) {
  const res = await fetch(`/home/library/content/${encodeURIComponent(itemId)}`, {
    method: "POST",
    credentials: "include",
    headers: {
      accept: "text/x-component",
      "content-type": "text/plain;charset=UTF-8",
      "next-action": actionId,
      "next-router-state-tree": tree,
    },
    body: JSON.stringify([itemId, keyType, "$undefined"]),
  });
  return { status: res.status, type: res.headers.get("content-type") ?? "", text: await res.text() };
}

export async function revealKey(itemId: string, keyType: string): Promise<string> {
  const send = (actionId: string) =>
    runInSite("https://www.humblebundle.com/*", "https://www.humblebundle.com/home/library", postReveal, [
      actionId,
      routerTree(itemId),
      itemId,
      keyType,
    ]);
  const rejected = (r: { status: number; text: string }) => r.status === 400 || r.status === 404 || /server action/i.test(r.text);

  let actionId = await getRevealActionId();
  let r = await send(actionId);
  if (rejected(r)) {
    // A rejected action does nothing on Humble's side, so retrying with the current hash is safe.
    const fresh = (await discoverActions(itemId).catch(() => ({} as Record<string, string>)))[REVEAL_ACTION];
    if (fresh && fresh !== actionId) {
      actionId = fresh;
      await setRevealActionId(fresh);
      r = await send(actionId);
    }
  }
  if (rejected(r)) {
    throw new RevealActionIdError(`Humble rejected the reveal action (HTTP ${r.status}); its action ID is probably outdated.`);
  }
  if (!r.type.includes("x-component")) throw new Error(`Not logged in to Humble, or unexpected answer (HTTP ${r.status}).`);
  for (const line of r.text.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    try {
      const v = JSON.parse(line.slice(colon + 1));
      if (v && typeof v === "object" && "success" in v) {
        if (v.success && typeof v.key === "string" && v.key) {
          await rememberKey(itemId, v.key);
          return v.key;
        }
        throw new Error(`Humble did not reveal the key: ${JSON.stringify(v).slice(0, 200)}`);
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Humble did not")) throw e;
    }
  }
  throw new Error(`Unexpected answer from Humble (HTTP ${r.status}).`);
}

// Puts the key into the cached library, so it survives a reload without a Refresh.
async function rememberKey(itemId: string, key: string) {
  const entry = (await chrome.storage.local.get("humble:library"))["humble:library"] as
    | { at: number; value: { id: string; entitlements?: { keys?: { redemptionData?: { keyFormatted?: string | null } | null }[] } }[] }
    | undefined;
  const item = entry?.value.find((e) => e.id === itemId);
  const k = item?.entitlements?.keys?.[0];
  if (!entry || !k) return;
  k.redemptionData = { ...(k.redemptionData ?? {}), keyFormatted: key };
  await chrome.storage.local.set({ "humble:library": entry });
}
