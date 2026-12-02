// Activating a Steam key. Two ways:
//  - registerPageUrl: Steam's own activation page with the key filled in (the user confirms there).
//  - activateKey: one click, posting to the request that page uses (undocumented). It runs inside a
//    store.steampowered.com tab so it carries Steam's Origin and the logged-in session.
import { runInSite } from "./tabs";

export function registerPageUrl(key: string) {
  return `https://store.steampowered.com/account/registerkey?key=${encodeURIComponent(key)}`;
}

export type ActivationResult =
  | { ok: true; items: string[] }
  | { ok: false; code: number | null; message: string; lockout?: boolean };

// Steam's purchase_result_details codes, as community tools document them (not official).
const REASONS: Record<number, string> = {
  9: "You already own this product on Steam. The key was not used.",
  13: "This key is not available in your region.",
  14: "Steam says the key is invalid.",
  15: "This key was already activated by another account.",
  24: "This key needs a base game you don't own.",
  36: "This key is for PlayStation, not Steam.",
  50: "This is a Steam Wallet code; redeem it on Steam's wallet page.",
  53: "Too many activation attempts. Steam blocks activation for about an hour.",
};

// Runs in the Steam store tab.
async function postRegisterKey(key: string) {
  const sessionid = document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/)?.[1];
  if (!sessionid) return { loggedOut: true as const };
  const fd = new FormData();
  fd.append("product_key", key);
  fd.append("sessionid", decodeURIComponent(sessionid));
  const res = await fetch("/account/ajaxregisterkey/", { method: "POST", body: fd, credentials: "include" });
  const text = await res.text();
  return { status: res.status, text };
}

export async function activateKey(key: string): Promise<ActivationResult> {
  const r = await runInSite("https://store.steampowered.com/*", "https://store.steampowered.com/account/registerkey", postRegisterKey, [key]);
  if ("loggedOut" in r) return { ok: false, code: null, message: "Not logged in to Steam in this browser." };
  let body: {
    success?: number;
    purchase_result_details?: number;
    purchase_receipt_info?: { line_items?: { line_item_description?: string }[] };
  };
  try {
    body = JSON.parse(r.text);
  } catch {
    return { ok: false, code: null, message: `Unexpected answer from Steam (HTTP ${r.status}). Use Steam's activation page instead.` };
  }
  if (body.success === 1) {
    return { ok: true, items: (body.purchase_receipt_info?.line_items ?? []).map((l) => l.line_item_description ?? "").filter(Boolean) };
  }
  const code = body.purchase_result_details ?? null;
  return {
    ok: false,
    code,
    message: (code !== null && REASONS[code]) || `Steam refused the key (code ${code ?? "unknown"}).`,
    lockout: code === 53,
  };
}
