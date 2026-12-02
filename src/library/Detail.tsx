import { useEffect, useState } from "react";
import { getDetails, SteamBlockedError, storeUrl, type SteamDetails } from "../steam";
import { LIBRARY_URL, type LibraryItem } from "./model";
import { ratingClass, steamInfoFor, type SteamInfo } from "./steamInfo";
import { activateKey, registerPageUrl, type ActivationResult } from "../steamRegister";
import { getRevealActionId, revealKey, RevealActionIdError, setRevealActionId } from "../humbleReveal";

function RevealKey({
  item,
  alreadyOwned,
  onRevealed,
}: {
  item: LibraryItem;
  alreadyOwned: boolean;
  onRevealed: (itemId: string, key: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState(false);
  const [actionId, setActionIdInput] = useState("");

  const reveal = async () => {
    // Only ask when revealing is probably a mistake: the game is already on the user's Steam account.
    if (alreadyOwned && !confirm(`You already own "${item.name}" on Steam, so this key is one you could gift instead. Reveal it anyway?`)) return;
    setBusy(true);
    setError(null);
    try {
      onRevealed(item.id, await revealKey(item.id, item.keyType ?? "steam"));
    } catch (e) {
      if (e instanceof RevealActionIdError) {
        setActionError(true);
        setActionIdInput(await getRevealActionId());
      }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p>
        <b>{item.keyType ?? "Key"} key not revealed.</b>
        {item.expires && <> Redeem by {new Date(item.expires).toLocaleDateString()}.</>}
      </p>
      <div className="activate">
        <button className="primary" onClick={reveal} disabled={busy}>
          {busy ? <><span className="spinner" /> Revealing…</> : "Reveal key"}
        </button>
        <a href={LIBRARY_URL} target="_blank">Humble library ↗</a>
        {error && <p className="warn">{error}</p>}
        {actionError && (
          <p className="sub">
            Reveal a key on Humble's site with DevTools open, copy the <code>next-action</code> header of the{" "}
            <code>/home/library/content/…</code> POST, and paste it here:{" "}
            <input value={actionId} onChange={(e) => setActionIdInput(e.target.value)} size={46} />{" "}
            <button onClick={async () => { await setRevealActionId(actionId); setActionError(false); setError(null); }}>Save</button>
          </p>
        )}
      </div>
    </div>
  );
}

function SteamActivate({ steamKey, alreadyOwned }: { steamKey: string; alreadyOwned: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActivationResult | null>(null);

  const activate = async () => {
    if (
      alreadyOwned &&
      !confirm("You already own this game on Steam. Steam will refuse the key, and failed attempts count toward its activation lockout. Try anyway?")
    ) return;
    setBusy(true);
    setResult(null);
    try {
      setResult(await activateKey(steamKey));
    } catch (e) {
      setResult({ ok: false, code: null, message: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="activate">
      <button className="primary" onClick={activate} disabled={busy || result?.ok === true}>
        {busy ? <><span className="spinner" /> Activating…</> : "Activate on Steam"}
      </button>
      <a href={registerPageUrl(steamKey)} target="_blank">Open Steam's activation page ↗</a>
      {result?.ok && <p className="ok">Activated: {result.items.join(", ") || "done"}.</p>}
      {result && !result.ok && (
        <p className="warn">
          {result.message}{" "}
          {!result.lockout && result.code !== 9 && <>Try <a href={registerPageUrl(steamKey)} target="_blank">Steam's activation page</a>.</>}
        </p>
      )}
    </div>
  );
}

export function Detail({
  item,
  onInfo,
  owned,
  wishlist,
  onRevealed,
}: {
  item: LibraryItem;
  onInfo: (title: string, info: SteamInfo | null) => void;
  owned?: Set<number>;
  wishlist?: Set<number>;
  onRevealed: (itemId: string, key: string) => void;
}) {
  const [info, setInfo] = useState<SteamInfo | null | undefined>(undefined); // undefined = loading
  const [details, setDetails] = useState<SteamDetails | null>(null);
  const [big, setBig] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // attempt > 0 means the user asked to reload: skip the cache.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { setAttempt(0); }, [item.id]);

  useEffect(() => {
    setInfo(undefined); setDetails(null); setBig(null); setCopied(false); setError(null);
    let live = true;
    const force = attempt > 0;
    steamInfoFor(item.name, force)
      .then((i) => {
        onInfo(item.name, i); // also show it in the list
        if (!live) return;
        setInfo(i);
        if (i) getDetails(i.appId, force).then((d) => live && setDetails(d)).catch(() => {});
      })
      .catch((e) => {
        if (!live) return;
        setInfo(null);
        setError(
          e instanceof SteamBlockedError
            ? "Steam is temporarily blocking requests from this network (too many requests). Try again in 10–15 minutes."
            : String(e),
        );
      });
    return () => { live = false; };
  }, [item.id, attempt]);

  const mismatch = info && info.name.toLowerCase() !== item.name.toLowerCase();

  return (
    <article>
      {details?.header_image && <img className="hero" src={details.header_image} alt="" />}

      <div className="title-row">
        <div>
          <h2>
            {item.name}{" "}
            <button
              className="icon"
              title="Reload from Steam"
              disabled={info === undefined}
              onClick={() => setAttempt((a) => a + 1)}
            >
              {info === undefined ? <span className="spinner" /> : "↻"}
            </button>
          </h2>
          <p className="sub">
            {item.bundle || "No bundle"}
            {details?.release_date?.date && <> · Released {details.release_date.date}</>}
          </p>
          {details?.genres && (
            <div className="tags">{details.genres.map((g) => <span key={g.description}>{g.description}</span>)}</div>
          )}
        </div>
        {info && (
          <a className={`score ${ratingClass(info.pct)}`} href={`${storeUrl(info.appId)}#app_reviews_hash`} target="_blank">
            <b>{info.pct !== null ? `${info.pct}%` : "—"}</b>
            <span>{info.desc ?? "No reviews"}</span>
            <small>{info.total.toLocaleString()} reviews</small>
          </a>
        )}
      </div>

      {info && owned?.has(info.appId) && (
        <p className="owned-note">
          You already own this on Steam{item.keyState === "unrevealed" ? ", so this key is a good one to gift." : "."}
        </p>
      )}
      {info && wishlist?.has(info.appId) && <p className="owned-note wish">★ On your Steam wishlist.</p>}

      <div className="card">
        {item.keyState === "revealed" && item.key && (
          <div className="key">
            <span className="label">{item.keyType ?? ""} key</span>
            <code>{item.key}</code>
            <button onClick={() => navigator.clipboard.writeText(item.key!).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
          </div>
        )}
        {item.keyState === "revealed" && item.key && item.keyType === "steam" && (
          <SteamActivate
            key={item.id}
            steamKey={item.key}
            alreadyOwned={!!(info && owned?.has(info.appId))}
          />
        )}
        {item.keyState === "unrevealed" && (
          <RevealKey key={item.id} item={item} alreadyOwned={!!(info && owned?.has(info.appId))} onRevealed={onRevealed} />
        )}
        {item.keyState === "expired" && <p><b>Key expired.</b></p>}
        {item.keyState === "none" && <p>No key; see <a href={LIBRARY_URL} target="_blank">Humble's site</a> for downloads.</p>}
      </div>

      {info === undefined && <p className="sub"><span className="spinner" /> Loading from Steam…</p>}
      {info === null && !error && <p className="sub">Not found on Steam.</p>}
      {error && (
        <p className="warn">
          Steam lookup failed: {error} <button onClick={() => setAttempt((a) => a + 1)}>Retry</button>
        </p>
      )}
      {info && (
        <>
          {mismatch && <p className="warn">Matched to “{info.name}” on Steam by title; it may be a different game.</p>}
          {details?.short_description && <p className="desc" dangerouslySetInnerHTML={{ __html: details.short_description }} />}
          {big && <img className="big" src={big} alt="" onClick={() => setBig(null)} />}
          <div className="shots">
            {details?.screenshots?.map((s) => (
              <img key={s.id} src={s.path_thumbnail} alt="" loading="lazy" onClick={() => setBig(s.path_full)} />
            ))}
          </div>
          <p><a href={storeUrl(info.appId)} target="_blank">Open on Steam ↗</a></p>
        </>
      )}
    </article>
  );
}
