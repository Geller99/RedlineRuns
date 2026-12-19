import type { CSSProperties } from "react";
import { PRIVATE_STAKE_STEP, potFor } from "@redline/shared";
import type { RaceSession } from "../hooks/useRaceSession";
import { useCarCheck } from "../hooks/useCarCheck";
import { useLiveMode } from "../hooks/useLiveMode";
import { useLiveRoom } from "../hooks/useLiveRoom";
import { useMatchmaking } from "../hooks/useMatchmaking";
import { useRaceStep } from "../hooks/useRaceStep";
import { DifficultySelect } from "./pickers/DifficultySelect";
import { DistanceSelect } from "./pickers/DistanceSelect";
import "../styles/pitSheet.css";
import "../styles/raceStep.css";

type PrivateEntryProps = {
  readonly session: RaceSession;
};

const NO_WALLET_MAX = 1000; // the wallet hasn't loaded yet: the slider still has somewhere to go

// The slider's top: everything you have, in whole steps of 25 (at least one step).
const maxStakeFor = (wallet: number | null): number =>
  Math.max(PRIVATE_STAKE_STEP, Math.floor((wallet ?? NO_WALLET_MAX) / PRIVATE_STAKE_STEP) * PRIVATE_STAKE_STEP);

// PRIVATE → RACE: the room's rules (distance, difficulty) and its entry on a slider, from 25 up to your
// credits. CREATE ROOM opens your room with the code and link to send; "Have a code? JOIN" joins a friend's.
export const PrivateEntry = ({ session }: PrivateEntryProps) => {
  const wallet = useLiveRoom((s) => s.wallet);
  const connecting = useLiveRoom((s) => s.status === "connecting");
  const checkBusy = useCarCheck((s) => s.busy);
  const picked = useRaceStep((s) => s.privateStake);
  const { back, setPrivateStake } = useRaceStep.getState();
  const openDialog = useLiveMode((s) => s.openDialog);
  const { config, changeConfig } = session;
  const picker = { config, onChange: changeConfig, disabled: false };
  const max = maxStakeFor(wallet);
  const stake = Math.min(picked, max); // the slider never sits past what you have
  const short = wallet !== null && wallet < stake;
  const pct = max > PRIVATE_STAKE_STEP ? ((stake - PRIVATE_STAKE_STEP) / (max - PRIVATE_STAKE_STEP)) * 100 : 100;
  const fill = { "--fill": `linear-gradient(90deg, #57dfff ${pct}%, #2a3446 ${pct}%)` } as CSSProperties; // the filled part of the track

  // CREATE ROOM: a worn car gets the car check first (its GO opens the private match dialog, which creates the
  // room at this entry). Otherwise straight to your room: the dialog shows "Opening your room…", then the code.
  const create = async () => {
    setPrivateStake(stake);
    useMatchmaking.getState().clearPending();
    back();
    if (await useCarCheck.getState().check(config.carId)) return;
    openDialog("room");
    await useLiveRoom.getState().create({ finishM: config.distanceM, difficulty: config.difficulty, stake, carId: config.carId });
  };

  return (
    <>
      <div className="step-head">
        <button type="button" className="step-back" onClick={back}>← BACK</button>
        <span>PRIVATE · ENTRY</span>
      </div>
      <div className="pit-settings">
        <label>DISTANCE <DistanceSelect {...picker} /></label>
        <label>DIFFICULTY <DifficultySelect {...picker} /></label>
      </div>
      <div className="step-value">
        <b>{stake} CR</b>
        <small>each · winner takes {potFor(stake)} CR</small>
      </div>
      <div>
        <input
          className="entry-range"
          type="range"
          min={PRIVATE_STAKE_STEP}
          max={max}
          step={PRIVATE_STAKE_STEP}
          value={stake}
          style={fill}
          aria-label="Private race entry"
          aria-valuetext={`${stake} CR`}
          onChange={(e) => setPrivateStake(Number(e.currentTarget.value))}
        />
        <div className="entry-ends">
          <span className={stake === PRIVATE_STAKE_STEP ? "on" : undefined}>{PRIVATE_STAKE_STEP}</span>
          <span className={stake === max ? "on" : undefined}>MAX {max}</span>
        </div>
      </div>
      {short && <p className="step-line warn">Not enough live credits for this entry</p>}
      <button type="button" className="race-start step-go" disabled={short || checkBusy || connecting} onClick={() => void create()}>
        CREATE ROOM
      </button>
      <button type="button" className="step-link" onClick={() => openDialog("join")}>Have a code? JOIN</button>
    </>
  );
};
