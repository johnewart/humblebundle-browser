// Runs a function inside a tab of another site, so its requests carry that site's Origin and
// cookies. Reuses an open tab of the site, or opens one in the background and waits for it to load.

async function siteTab(match: string, openUrl: string): Promise<number> {
  const [tab] = await chrome.tabs.query({ url: match });
  if (tab?.id !== undefined && tab.status === "complete") return tab.id;
  const created = tab ?? (await chrome.tabs.create({ url: openUrl, active: false }));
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

/** func must be self-contained: it runs in the page and cannot use outer variables. */
export async function runInSite<A extends unknown[], R>(
  match: string,
  openUrl: string,
  func: (...args: A) => Promise<R> | R,
  args: A,
): Promise<R> {
  const tabId = await siteTab(match, openUrl);
  const [injected] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  if (!injected) throw new Error("Could not run the request in the site tab.");
  return injected.result as R;
}
