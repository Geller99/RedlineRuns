import { canDrive, roster } from "@redline/shared";
import type { RaceSession } from "../hooks/useRaceSession";
import { useAccount } from "../hooks/useAccount";
import { useBest } from "../hooks/useBest";
import { useCarCheck } from "../hooks/useCarCheck";
import { useMatchmaking } from "../hooks/useMatchmaking";
import { useProfile } from "../hooks/useProfile";
import { useRaceStep } from "../hooks/useRaceStep";
import { CarSelect } from "./pickers/CarSelect";
import { ModeSwitch } from "./ModeSwitch";
import "../styles/pitSheet.css";
import "../styles/live.css";
import "../styles/raceStep.css";

type RaceTabProps = {
  readonly session: RaceSession;
};

// RACE (TabRace, DeskRace): the same on a phone and in the desktop left panel. Your car and the pit wrench,
// the RANKED ◯ PRIVATE switch, then RACE | BEAT MY RUN. RACE opens the entry step in place of the tabs
// (RankedEntry: 50 or 100 CR; PrivateEntry: the rules and any entry up to your credits).
// BEAT MY RUN opens your link (BestShare); it's greyed out until you have a live ¼ mile time to race.
export const RaceTab = ({ session }: RaceTabProps) => {
  const checkBusy = useCarCheck((s) => s.busy);
  const openPit = useCarCheck((s) => s.openPit);
  const me = useProfile((s) => s.me);
  const hasBest = me !== null && me.stats.bestQuarterS !== null;
  const mode = useMatchmaking((s) => s.mode);
  const finding = useMatchmaking((s) => s.busy);
  const { setMode } = useMatchmaking.getState();
  const openStep = useRaceStep((s) => s.open);
  const { config, changeConfig } = session;
  const picker = { config, onChange: changeConfig, disabled: false };
  // A car picked offline (where every car is open) can be rank-locked live: say so, and hold RACE.
  const peak = useAccount((s) => s.me?.peak ?? "ROOKIE");
  const car = roster.find((c) => c.id === config.carId);
  const locked = car !== undefined && !canDrive(car, peak);

  return (
    <>
      <div className="sheet-head">
        <span>RACE CLUB · LIVE</span>
      </div>
      {/* your car, and the wrench: the pit (engine and tires, any time) swaps into the drawer */}
      <div className="pit-car with-wrench">
        <CarSelect {...picker} short />
        <button type="button" className="car-wrench" aria-label="Pit" disabled={checkBusy} onClick={() => void openPit(config.carId)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
          </svg>
        </button>
      </div>
      {/* RANKED (open matchmaking) or PRIVATE (a room for a friend): small, so RACE stays the main button */}
      <ModeSwitch mode={mode} onChange={setMode} />
      {locked && <p className="step-line warn">🔒 {car?.unlock} car in live races: pick another</p>}
      <div className="race-actions">
        <button type="button" className="race-start" disabled={checkBusy || finding || locked} onClick={() => openStep(mode === "open" ? "ranked" : "private")}>
          RACE
        </button>
        <button type="button" className="race-best" disabled={!hasBest} onClick={() => me && void useBest.getState().openShare(me.name)}>
          BEAT MY RUN
        </button>
      </div>
    </>
  );
};
