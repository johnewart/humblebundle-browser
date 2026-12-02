import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionIdError, getActionId, loadLibrary, NotLoggedInError, setActionId } from "../humble";
import { LIBRARY_URL, toItems, type LibraryItem } from "./model";
import { cachedInfoFor, enrichAll, ratingClass, type SteamInfo } from "./steamInfo";
import { Detail } from "./Detail";
import { Setup, SETUP_DONE_KEY } from "./Setup";
import { getUserData } from "../steam";

type KeyFilter = "all" | "unrevealed" | "revealed" | "expired" | "downloads";
type OwnFilter = "any" | "owned" | "notOwned" | "wishlist";
type Sort = "recent" | "rating" | "name" | "bundle";
type Status =
  | { kind: "loading"; done: number; total: number }
  | { kind: "login" }
  | { kind: "action"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready" };

const FILTERS: [KeyFilter, string][] = [
  ["all", "All"],
  ["unrevealed", "Unrevealed"],
  ["revealed", "Revealed"],
  ["expired", "Expired"],
  ["downloads", "DRM-free"],
];

const KEY_LABEL: Record<LibraryItem["keyState"], string> = {
  none: "",
  unrevealed: "Unrevealed",
  revealed: "Revealed",
  expired: "Expired",
};

export function App() {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [status, setStatus] = useState<Status>({ kind: "loading", done: 0, total: 0 });
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<KeyFilter>("all");
  const [minRating, setMinRating] = useState(0);
  const [sort, setSort] = useState<Sort>("recent");
  const [selected, setSelected] = useState<LibraryItem | null>(null);
  const [actionId, setActionIdInput] = useState("");
  const [steam, setSteam] = useState<Record<string, SteamInfo | null>>({});
  const [steamRunning, setSteamRunning] = useState(false);
  const [steamCurrent, setSteamCurrent] = useState<string | null>(null);
  const [steamBlockedUntil, setSteamBlockedUntil] = useState<Date | null>(null);
  const [ownership, setOwnership] = useState<OwnFilter>("any");
  const [user, setUser] = useState<{ loggedIn: boolean; owned: Set<number>; wishlist: Set<number> } | null>(null);
  const [userError, setUserError] = useState<string | null>(null);

  const loadUser = async (force = false) => {
    setUserError(null);
    try {
      const u = await getUserData(force);
      setUser({ loggedIn: u.loggedIn, owned: new Set(u.owned), wishlist: new Set(u.wishlist) });
    } catch (e) {
      setUserError(String(e));
    }
  };
  useEffect(() => { void loadUser(); }, []);

  // Show the setup screen on first run.
  const [showSetup, setShowSetup] = useState(false);
  useEffect(() => {
    chrome.storage.local.get(SETUP_DONE_KEY).then((v) => { if (!v[SETUP_DONE_KEY]) setShowSetup(true); });
  }, []);

  const onRevealed = useCallback((itemId: string, key: string) => {
    const update = (it: LibraryItem): LibraryItem => (it.id === itemId ? { ...it, key, keyState: "revealed" } : it);
    setItems((prev) => prev.map(update));
    setSelected((prev) => (prev ? update(prev) : prev));
  }, []);
  const stopSteam = useRef<() => void>(() => {});

  const recordSteam = useCallback((title: string, info: SteamInfo | null) => {
    setSteam((prev) => ({ ...prev, [title]: info }));
  }, []);

  // Titles with a Steam key the list has no Steam result for yet.
  const steamTitles = useMemo(
    () => [...new Set(items.filter((it) => it.keyType === "steam").map((it) => it.name))],
    [items],
  );
  const steamLeft = steamTitles.filter((t) => !(t in steam)).length;

  const startSteamPass = () => {
    stopSteam.current();
    let stop = false;
    stopSteam.current = () => {
      stop = true;
      setSteamRunning(false);
      setSteamCurrent(null);
      setSteamBlockedUntil(null);
    };
    setSteamRunning(true);
    const todo = steamTitles.filter((t) => !(t in steam));
    enrichAll(todo, recordSteam, setSteamCurrent, setSteamBlockedUntil, () => stop).then(() => {
      if (!stop) setSteamRunning(false);
    });
  };

  const load = async (force = false) => {
    setStatus({ kind: "loading", done: 0, total: 0 });
    try {
      const entries = await loadLibrary((done, total) => setStatus({ kind: "loading", done, total }), force);
      setItems(toItems(entries));
      setStatus({ kind: "ready" });
    } catch (e) {
      if (e instanceof NotLoggedInError) setStatus({ kind: "login" });
      else if (e instanceof ActionIdError) {
        setActionIdInput(await getActionId());
        setStatus({ kind: "action", message: e.message });
      } else setStatus({ kind: "error", message: String(e) });
    }
  };
  useEffect(() => { void load(); }, []);

  // Steam is on demand: show only what is already cached (no requests). The list pass runs
  // only when the user presses "Load Steam ratings"; clicking a game looks that one up.
  useEffect(() => {
    if (!steamTitles.length) return;
    let live = true;
    cachedInfoFor(steamTitles).then((found) => live && setSteam((prev) => ({ ...found, ...prev })));
    return () => { live = false; stopSteam.current(); };
  }, [steamTitles]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pct = (it: LibraryItem) => steam[it.name]?.pct ?? -1;
    const out = items.filter((it) => {
      if (q && !it.name.toLowerCase().includes(q) && !it.bundle.toLowerCase().includes(q)) return false;
      if (minRating && pct(it) < minRating) return false;
      if (ownership !== "any") {
        const id = steam[it.name]?.appId;
        const owned = id !== undefined && !!user?.owned.has(id);
        if (ownership === "owned" && !owned) return false;
        if (ownership === "notOwned" && (owned || id === undefined)) return false;
        if (ownership === "wishlist" && !(id !== undefined && user?.wishlist.has(id))) return false;
      }
      switch (filter) {
        case "unrevealed": return it.keyState === "unrevealed";
        case "revealed": return it.keyState === "revealed";
        case "expired": return it.keyState === "expired";
        case "downloads": return it.hasDownloads;
        default: return true;
      }
    });
    if (sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "bundle") out.sort((a, b) => a.bundle.localeCompare(b.bundle) || a.name.localeCompare(b.name));
    else if (sort === "rating")
      out.sort((a, b) => pct(b) - pct(a) || (steam[b.name]?.total ?? 0) - (steam[a.name]?.total ?? 0));
    else out.sort((a, b) => a.order - b.order);
    return out;
  }, [items, query, filter, minRating, sort, steam, ownership, user]);

  return (
    <div className="layout">
      {showSetup && (
        <Setup
          onClose={(humbleOk) => {
            setShowSetup(false);
            void loadUser(true);
            if (humbleOk && status.kind !== "ready") void load(true);
          }}
        />
      )}
      <header>
        <div className="row">
          <h1>Humble Library</h1>
          <input className="search" autoFocus placeholder="Search games or bundles" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="ghost" onClick={() => load(true)} disabled={status.kind === "loading"} title="Reload from Humble">↻ Refresh</button>
          <button className="ghost setup-btn" onClick={() => setShowSetup(true)} title="Check Humble and Steam logins">Setup</button>
        </div>
        <div className="row">
          <div className="chips">
            {FILTERS.map(([value, label]) => (
              <button key={value} className={`chip ${filter === value ? "on" : ""}`} onClick={() => setFilter(value)}>{label}</button>
            ))}
          </div>
          <label>
            Steam
            <select value={ownership} onChange={(e) => setOwnership(e.target.value as OwnFilter)} disabled={!user?.loggedIn}>
              <option value="any">Any</option>
              <option value="notOwned">Not owned</option>
              <option value="owned">Already owned</option>
              <option value="wishlist">On wishlist</option>
            </select>
          </label>
          {user && !user.loggedIn && (
            <span className="count" style={{ marginLeft: 0 }}>
              <a href="https://store.steampowered.com/login/" target="_blank">Log in to Steam</a> to see what you own{" "}
              <button className="icon" title="Check again" onClick={() => loadUser(true)}>↻</button>
            </span>
          )}
          {userError && (
            <span className="count" style={{ marginLeft: 0 }} title={userError}>
              Steam ownership unavailable <button className="icon" title="Retry" onClick={() => loadUser(true)}>↻</button>
            </span>
          )}
          <label>
            Rating
            <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))}>
              <option value={0}>Any</option>
              <option value={70}>70%+</option>
              <option value={80}>80%+</option>
              <option value={90}>90%+</option>
            </select>
          </label>
          <label>
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="recent">Most recent</option>
              <option value="rating">Steam rating</option>
              <option value="name">Name</option>
              <option value="bundle">Bundle</option>
            </select>
          </label>
          <span className="count">{shown.length.toLocaleString()} of {items.length.toLocaleString()}</span>
          {steamTitles.length > 0 && (
            steamRunning ? (
              <button className="ghost steam" onClick={() => stopSteam.current()} title="Pause loading Steam ratings">
                {steamBlockedUntil ? (
                  <>Steam is blocking requests; retrying at {steamBlockedUntil.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · Pause</>
                ) : (
                  <><span className="spinner" /> Steam ratings: {steamLeft.toLocaleString()} left · Pause</>
                )}
              </button>
            ) : steamLeft > 0 ? (
              <button className="ghost steam" onClick={startSteamPass}>
                ▶ Load Steam ratings ({steamLeft.toLocaleString()} left)
              </button>
            ) : (
              <span className="count">Steam ratings loaded</span>
            )
          )}
        </div>
      </header>

      {status.kind === "loading" && <p className="banner">Loading library… {status.done}/{status.total || "?"}</p>}
      {status.kind === "login" && (
        <p className="banner">
          Not logged in. <a href="https://www.humblebundle.com/login" target="_blank">Log in to Humble Bundle</a>, then press Refresh.
        </p>
      )}
      {status.kind === "action" && (
        <p className="banner error">
          {status.message} Copy the <code>next-action</code> request header of the <code>/home/library</code> POST
          from DevTools on <a href={LIBRARY_URL} target="_blank">your library</a> and paste it here:{" "}
          <input value={actionId} onChange={(e) => setActionIdInput(e.target.value)} size={46} />{" "}
          <button onClick={async () => { await setActionId(actionId); await load(true); }}>Save and retry</button>
        </p>
      )}
      {status.kind === "error" && <p className="banner error">{status.message}</p>}

      <main>
        <ul className="list">
          {shown.map((it) => {
            const s = steam[it.name];
            return (
              <li key={it.id} className={selected?.id === it.id ? "active" : ""} onClick={() => setSelected(it)}>
                {s?.image ? <img src={s.image} alt="" loading="lazy" /> : <div className="noimg" />}
                <div className="text">
                  <div className="name">{it.name}</div>
                  <div className="sub">
                    {it.bundle}
                    {it.keyState !== "none" && <span className={`key-state ${it.keyState}`}>{KEY_LABEL[it.keyState]}</span>}
                    {s && user?.owned.has(s.appId) && <span className="own">Owned on Steam</span>}
                    {s && user?.wishlist.has(s.appId) && <span className="own wish">★ Wishlist</span>}
                  </div>
                </div>
                {steamCurrent === it.name && <span className="spinner" title="Loading from Steam" />}
                {s?.pct != null && (
                  <span className={`rating ${ratingClass(s.pct)}`} title={`${s.desc ?? ""} · ${s.total.toLocaleString()} reviews`}>
                    {s.pct}%
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <section className="detail">
          {selected ? <Detail item={selected} onInfo={recordSteam} owned={user?.owned} wishlist={user?.wishlist} onRevealed={onRevealed} /> : <p className="empty">Pick a game to see its Steam page, rating and key.</p>}
        </section>
      </main>
    </div>
  );
}
