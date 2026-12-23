import { DRIVER_NAME_MAX } from "@redline/shared";
import { bestHead } from "../game/bestText";
import type { RaceConfig } from "../game/races";
import { useAccount } from "../hooks/useAccount";
import { guestNameOk, useBest } from "../hooks/useBest";
import { BestRunCard } from "./BestRunCard";
import { CarSelect } from "./pickers/CarSelect";
import "../styles/account.css";
import "../styles/pitSheet.css";
import "../styles/live.css";
import "../styles/best.css";

type BestEntryProps = {
  readonly config: RaceConfig; // the picker needs a whole config; only its car changes here
};

// The entry screen (BestEntry · BestEntryMe): their run, your name (guests only), your car, RACE.
// The ghost waits at the line beside you meanwhile. Signed in, your account's name is used and ← goes back;
// a guest gets LEAVE instead (back to the offline game).
export const BestEntry = ({ config }: BestEntryProps) => {
  const best = useBest((s) => s.best);
  const carId = useBest((s) => s.carId);
  const guestName = useBest((s) => s.guestName);
  const racing = useBest((s) => s.status === "racing");
  const { setCar, setGuestName, race, close } = useBest.getState();
  const signedIn = useAccount((s) => s.status === "signedIn");
  if (!best) return null;

  const nameOk = signedIn || guestNameOk(guestName);
  const head = bestHead(best.ownerName);

  return (
    <>
      {signedIn ? (
        <div className="sheet-head">
          <button type="button" className="sheet-toggle" onClick={close}>← BACK</button>
          <span>{head}</span>
        </div>
      ) : (
        <div className="sheet-head">
          <span>{head}</span>
          {/* LEAVE: back to your own game, like the room card's LEAVE */}
          <button type="button" className="bm-leave" onClick={close}>LEAVE</button>
        </div>
      )}
      <BestRunCard best={best} yours={false} />
      {!signedIn && (
        <label className="acc-field">
          YOUR NAME
          <input
            className="acc-name"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={DRIVER_NAME_MAX}
            value={guestName}
            onChange={(e) => setGuestName(e.currentTarget.value)}
          />
        </label>
      )}
      {!signedIn && guestName.trim() !== "" && !nameOk && <p className="acc-error">3–8 letters, numbers or _</p>}
      <div className="pit-car">
        <CarSelect config={{ ...config, carId }} onChange={(next) => setCar(next.carId)} disabled={racing} allOpen />
      </div>
      <button type="button" className="race-start bm-race" disabled={!nameOk || racing} onClick={race}>RACE</button>
      <p className="bm-note">
        {signedIn
          ? `No money on it, no wear, and it doesn't move your rank. ${best.ownerName} sees how you did.`
          : "Free run, no account needed. Your car takes no wear."}
      </p>
    </>
  );
};
