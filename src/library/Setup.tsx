// First-run setup: checks that the browser is logged in to Humble Bundle (required) and Steam (optional).
import { useEffect, useState } from "react";
import { checkHumbleLogin } from "../humble";
import { getUserData } from "../steam";

type State = "checking" | "ok" | "missing" | { error: string };

export const SETUP_DONE_KEY = "setup:done";

function Step({
  title,
  detail,
  loginUrl,
  state,
  onCheck,
}: {
  title: string;
  detail: string;
  loginUrl: string;
  state: State;
  onCheck: () => void;
}) {
  return (
    <li className="step">
      <span className={`mark ${typeof state === "string" ? state : "error"}`}>
        {state === "checking" ? <span className="spinner" /> : state === "ok" ? "✓" : "!"}
      </span>
      <div className="step-text">
        <b>{title}</b>
        <span className="sub">
          {detail}
        </span>
        <span className={`status ${typeof state === "string" ? state : "error"}`}>
          {state === "ok"
            ? "You're logged in."
            : state === "checking"
              ? "Checking…"
              : state === "missing"
                ? "You're not logged in yet."
                : `Couldn't check: ${state.error}`}
        </span>
      </div>
      {state !== "ok" && (
        <a className="button" href={loginUrl} target="_blank">Log in ↗</a>
      )}
      <button onClick={onCheck} disabled={state === "checking"}>Check</button>
    </li>
  );
}

export function Setup({ onClose }: { onClose: (humbleOk: boolean) => void }) {
  const [humble, setHumble] = useState<State>("checking");
  const [steam, setSteam] = useState<State>("checking");

  const checkHumble = async () => {
    setHumble("checking");
    try {
      setHumble((await checkHumbleLogin()) ? "ok" : "missing");
    } catch (e) {
      setHumble({ error: e instanceof Error ? e.message : String(e) });
    }
  };
  const checkSteam = async () => {
    setSteam("checking");
    try {
      setSteam((await getUserData(true)).loggedIn ? "ok" : "missing");
    } catch (e) {
      setSteam({ error: e instanceof Error ? e.message : String(e) });
    }
  };
  useEffect(() => { void checkHumble(); void checkSteam(); }, []);

  const done = async () => {
    await chrome.storage.local.set({ [SETUP_DONE_KEY]: true });
    onClose(humble === "ok");
  };

  return (
    <div className="overlay">
      <div className="setup">
        <h2>Welcome to Humble Library Browser</h2>
        <p className="intro">
          This extension works through the logins you already have in this browser. It never sees or stores your
          passwords, and everything it loads stays on your computer.
        </p>
        <p className="intro">
          Just make sure you're logged in to the sites below. If one isn't checked yet, click <b>Log in</b>, sign in
          on the page that opens, then come back here and click <b>Check</b>.
        </p>
        <ol>
          <Step
            title="Humble Bundle"
            detail="Needed to load your library: every game, bundle and key you own, and to reveal keys without visiting Humble's site."
            loginUrl="https://www.humblebundle.com/login"
            state={humble}
            onCheck={checkHumble}
          />
          <Step
            title="Steam (optional)"
            detail="Ratings, screenshots and details work without it. Logging in also shows which games you already own or wishlisted, and lets you add a key to your Steam account in one click."
            loginUrl="https://store.steampowered.com/login/"
            state={steam}
            onCheck={checkSteam}
          />
        </ol>
        <div className="setup-actions">
          <button className="primary" onClick={done} disabled={humble !== "ok"}>
            {humble === "ok" ? "Open my library" : "Log in to Humble first"}
          </button>
          {humble !== "ok" && <button className="ghost" onClick={() => onClose(false)}>Close</button>}
        </div>
      </div>
    </div>
  );
}
