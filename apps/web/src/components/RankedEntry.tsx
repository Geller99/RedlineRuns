import { OPEN_STAKES, potFor, roster } from "@redline/shared";
import { matchErrorText, rankedLine } from "../game/liveText";
import type { RaceSession } from "../hooks/useRaceSession";
import { useCarCheck } from "../hooks/useCarCheck";
import { useLiveRoom } from "../hooks/useLiveRoom";
import { useMatchmaking } from "../hooks/useMatchmaking";
import { useRaceStep } from "../hooks/useRaceStep";
import "../styles/raceStep.css";

type RankedEntryProps = {
  readonly session: RaceSession;
};

// RANKED → RACE: pick 50 or 100 CR (the pot under each), then FIND RACE. It sits where the tabs were;
// once the search starts, the queue card takes over (and CANCEL brings the tabs back).
export const RankedEntry = ({ session }: RankedEntryProps) => {
  const wallet = useLiveRoom((s) => s.wallet);
  const stake = useMatchmaking((s) => s.stake);
  const finding = useMatchmaking((s) => s.busy);
  const error = useMatchmaking((s) => s.error);
  const checkBusy = useCarCheck((s) => s.busy);
  const back = useRaceStep((s) => s.back);
  const { setStake, find } = useMatchmaking.getState();
  const { carId } = session.config;
  const tier = roster.find((c) => c.id === carId)?.tier ?? "sport";
  const short = wallet !== null && wallet < stake;

  // FIND RACE: the search (or the car check first) takes over, so the step steps aside. A refusal stays here.
  const go = async () => {
    await find(carId);
    if (!useMatchmaking.getState().error) back();
  };

  const line = short ? "Not enough live credits for this stake" : error ? matchErrorText(error) : rankedLine(tier);

  return (
    <>
      <div className="step-head">
        <button type="button" className="step-back" onClick={back}>← BACK</button>
        <span>RANKED · ENTRY</span>
      </div>
      <div className="stake-picks">
        {OPEN_STAKES.map((s) => (
          <button key={s} type="button" className={s === stake ? "stake-pick on" : "stake-pick"} aria-pressed={s === stake} onClick={() => setStake(s)}>
            <b>{s} CR</b>
            <small>pot {potFor(s)}</small>
          </button>
        ))}
      </div>
      <p className={short || error ? "step-line warn" : "step-line"}>{line}</p>
      <button type="button" className="race-start step-go" disabled={short || finding || checkBusy} onClick={() => void go()}>
        FIND RACE · {stake} CR
      </button>
    </>
  );
};
