import { useEffect, useState } from "react";
import { BEST_SIGNUP_BONUS, LIVE_START_CREDITS, roster } from "@redline/shared";
import { bestResultLine, bestResultText } from "../game/bestText";
import { shareClip, type ShareOutcome } from "../live/share";
import { useAccount } from "../hooks/useAccount";
import { useBest } from "../hooks/useBest";
import { useClip } from "../hooks/useClip";
import { useLiveMode } from "../hooks/useLiveMode";
import { RaceReport } from "./RaceReport";
import "../styles/resultsSheet.css";
import "../styles/live.css";
import "../styles/best.css";

// After a best race (BestWon · BestLost): styled like the results sheet. VICTORY or DEFEAT against their best,
// your time, the gap, accuracy, YOUR CAR (CHANGE goes back to the car picker), then SHARE VIDEO and RACE AGAIN.
// Guests also get the sign-up box with the bonus.
// LEAVE (top right, beside RACE REPORT) goes back to your own game.
export const BestResult = () => {
  const best = useBest((s) => s.best);
  const carId = useBest((s) => s.carId);
  const check = useBest((s) => s.check);
  const server = useBest((s) => s.server);
  const report = useBest((s) => s.report);
  const guestName = useBest((s) => s.guestName);
  const signedIn = useAccount((s) => s.status === "signedIn");
  const myId = useAccount((s) => s.me?.id ?? null);
  const clip = useClip((s) => s.status);
  const blob = useClip((s) => s.blob);
  const ext = useClip((s) => s.ext);
  const [expanded, setExpanded] = useState(false);
  const [video, setVideo] = useState<ShareOutcome | null>(null);

  // A new run starts fresh: report folded, video not shared yet.
  useEffect(() => {
    setExpanded(false);
    setVideo(null);
  }, [check]);

  if (!best || !check) return null;
  const text = bestResultText(check, best.ownerName);
  const yours = myId === best.ownerId; // racing your own link: nobody gets told
  const car = roster.find((c) => c.id === carId); // the whole roster: a retired car still has its name
  const videoLabel =
    clip === "recording" ? "PREPARING…" : clip === "unsupported" || clip === "none" ? "NO VIDEO HERE" : video === "saved" ? "VIDEO SAVED ✓" : "SHARE VIDEO";

  // SIGN UP: LIVE on, straight into the sign-in steps. The name step offers the name you raced with,
  // and claiming it pays the bonus for this run (the server checks the run is a guest's, from the last hour).
  const signUp = () => {
    useAccount.getState().setPendingBonus({ runId: server?.id ?? null, name: guestName.trim() });
    useBest.getState().close();
    useLiveMode.getState().setLive(true);
  };

  return (
    <>
      <div className="sheet-head">
        <span>RESULT · BEAT MY RUN</span>
        <span className="bm-head-actions">
          <button type="button" className="sheet-toggle" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
            RACE REPORT {expanded ? "⌄" : "⌃"}
          </button>
          <button type="button" className="bm-leave" onClick={useBest.getState().close}>LEAVE</button>
        </span>
      </div>
      <div className={`result-head ${text.tone}`}>
        <strong>{text.title}</strong>
        <b>{text.time}</b>
        <small>{text.gap}</small>
      </div>
      <p className="result-line">{bestResultLine(report?.accuracy ?? null, best.ownerName, yours)}</p>
      {expanded && <RaceReport report={report} bestS={null} newBest={false} distanceM={best.finishM} />}
      {/* YOUR CAR: the car you just raced; tap to swap cars, then RACE from the line */}
      <button type="button" className="bm-car" onClick={useBest.getState().pit}>
        <span>
          <small>YOUR CAR</small>
          <b>{car ? `${car.displayName} · ${car.engineName}` : "Pick a car"}</b>
        </span>
        <em>CHANGE ›</em>
      </button>
      <div className="result-actions live-actions bm-actions">
        <button
          type="button"
          className="result-pit"
          disabled={clip !== "ready" || !blob}
          onClick={() => blob && void shareClip(blob, ext, `best-${best.ownerName.toLowerCase()}`).then(setVideo)}
        >
          {videoLabel}
        </button>
        <button type="button" className="result-again" onClick={useBest.getState().race}>RACE AGAIN</button>
      </div>
      {!signedIn && (
        <div className="bm-signup">
          <div>
            <b>SIGN UP · +{BEST_SIGNUP_BONUS} CR BONUS</b>
            <small>
              Keep the name {guestName.trim()} and start live racing with {(LIVE_START_CREDITS + BEST_SIGNUP_BONUS).toLocaleString("en-US")} CR
              instead of {LIVE_START_CREDITS.toLocaleString("en-US")}.
            </small>
          </div>
          <button type="button" onClick={signUp}>SIGN UP</button>
        </div>
      )}
    </>
  );
};
