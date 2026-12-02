// Turns Humble library entitlements into one row per item.
import type { HumbleEntitlement } from "../humble";

export interface LibraryItem {
  id: string;
  name: string;
  bundle: string;
  order: number; // position in Humble's "most recent" order
  keyType?: string; // "steam", "gog", ...
  key?: string | null; // revealed key, if any
  keyState: "none" | "revealed" | "unrevealed" | "expired";
  expires?: string | null;
  hasDownloads: boolean;
}

export function toItems(entries: HumbleEntitlement[]): LibraryItem[] {
  return entries.map((e, order) => {
    const k = e.entitlements?.keys?.[0];
    const key = k?.redemptionData?.keyFormatted ?? null;
    return {
      id: e.id,
      name: e.title,
      bundle: e.subTitle ?? "",
      order,
      keyType: k?.type ?? e.type,
      key,
      keyState: !k ? "none" : key ? "revealed" : k.expired ? "expired" : "unrevealed",
      expires: k?.redemptionExpiryDate,
      hasDownloads: (e.entitlements?.downloads?.length ?? 0) > 0,
    };
  });
}

export const LIBRARY_URL = "https://www.humblebundle.com/home/library";
