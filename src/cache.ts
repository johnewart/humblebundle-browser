// Small TTL cache on chrome.storage.local.
type Entry<T> = { at: number; value: T };

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, force = false): Promise<T> {
  if (!force) {
    const got = (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
    if (got && Date.now() - got.at < ttlMs) return got.value;
  }
  const value = await load();
  await chrome.storage.local.set({ [key]: { at: Date.now(), value } satisfies Entry<T> });
  return value;
}

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
