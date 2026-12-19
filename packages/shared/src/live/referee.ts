import { roster } from "../cars/roster";
import { raceWear } from "../economy/garage";
import { createAiDriver } from "../sim/ai";
import { createHumanDriver } from "../sim/drivers";
import { COUNTDOWN_SECONDS, type InputLog, type RaceInput } from "../sim/inputs";
import { MAX_RACE_S, advanceRace, raceResult, startRace, type RaceSetup } from "../sim/race";
import type { RacerSetup, RoomSettings } from "./protocol";
import type { RaceOutcome } from "./room";

// The referee: the server replays both drivers' taps through the same physics the phones run,
// and its answer is final. Pure functions: the room calls them, tests call them.

export const LATE_TAP_S = 0.5; // a tap may arrive this late and still count at the moment it was made
const FUTURE_TAP_S = 0.25; // allowance for clocks: a tap can't claim to be from further in the future than this
const SETTLE_AFTER_S = 3; // once someone finishes, the other car gets this long before the result is final

// ── Lag: the server times each phone itself ──
// It sends a probe stamped with its own clock; the phone echoes it straight back. The round trip is
// measured on the server's clock alone, so a phone can't claim a better (or worse) ping than it has,
// beyond answering slowly. Measured and kept, but no longer used to time taps (see acceptTap).

export const LAG_SAMPLES = 5; // the last 5 round trips count
export const DEFAULT_LAG_S = 0.1; // no echo yet: a typical phone connection
const ECHO_MAX_MS = 5_000; // an echo older than this is stale (or made up): ignored

// A new echo → the round trips to keep (newest last). Null: not a believable echo, keep what you had.
export const addLagSample = (samples: readonly number[], at: number, now: number): readonly number[] | null => {
  const rttMs = now - at;
  if (!Number.isFinite(rttMs) || rttMs < 0 || rttMs > ECHO_MAX_MS) return null;
  return [...samples, rttMs].slice(-LAG_SAMPLES);
};

// One-way lag in seconds: half the middle round trip of the last few (one slow trip doesn't count).
export const lagSeconds = (samples: readonly number[]): number => {
  if (samples.length === 0) return DEFAULT_LAG_S;
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return Math.min(LATE_TAP_S, middle / 2 / 1000);
};

// The live race as a sim setup: each driver in their frozen car, driven by their tap log.
// A crew seat (ai set) is the sim's AI at that level instead, planned from the seed: no taps needed.
export const liveSetup = (
  seed: string, settings: RoomSettings, racers: readonly RacerSetup[], logs: readonly InputLog[],
): RaceSetup => ({
  seed,
  finishM: settings.finishM,
  racers: racers.map((r, i) => {
    const car = roster.find((c) => c.id === r.carId);
    if (!car) throw new Error(`Unknown car ${r.carId}`);
    if (r.ai) return { kind: "ai", driver: createAiDriver(car, r.ai), difficulty: r.ai };
    return { kind: "human", driver: createHumanDriver(car, settings.difficulty, r.condition), inputs: logs[i] ?? [] };
  }),
});

// Race time (s) at a server moment: 0 at the green light, −3 when the countdown starts.
export const raceTimeAt = (startAt: number, now: number): number => (now - startAt) / 1000 - COUNTDOWN_SECONDS;

// When a tap counts. On time (within the late window): when it was made. Too late: when the server
// got it. From the future: now. A launch that ends up after the green is dropped (no launch = bogged).
// Reverted from the lag-only rule: moving a tap back by any network jitter past the measured lag
// pushed shifts past redline, so the server's race came out up to seconds slower than the phone's.
export const acceptTap = (input: RaceInput, nowS: number): RaceInput | null => {
  const t = input.t < nowS - LATE_TAP_S || input.t > nowS + FUTURE_TAP_S ? nowS : input.t;
  if (input.type === "launch" && t >= 0) return null;
  return { t, type: input.type };
};

// The race as it stands at `nowS`, decided or not: for a forfeit, when a driver quits mid-race.
// Times are null for anyone not home yet; the room picks the winner (whoever's still here).
export const standingsAt = (setup: RaceSetup, nowS: number): RaceOutcome => {
  const run = startRace(setup);
  advanceRace(run, Math.min(nowS, MAX_RACE_S));
  const { racers, winner } = raceResult(run);
  return {
    winner,
    timesS: racers.map((r) => r.finishTimeS),
    marginM: 0,
    wear: racers.map((r) => raceWear(r.final.wear, setup.finishM)),
  };
};

// Is the race decided as of `nowS`? The sim only runs up to `nowS − LATE_TAP_S`, because a tap from
// before that can still arrive. Decided when both are home, or one is and the other had 3 s more,
// or the 60 s limit passed. Null: not yet.
export const judge = (setup: RaceSetup, nowS: number): RaceOutcome | null => {
  const horizon = Math.min(nowS - LATE_TAP_S, MAX_RACE_S);
  const run = startRace(setup);
  advanceRace(run, horizon);
  const { racers, winner } = raceResult(run);
  const times = racers.map((r) => r.finishTimeS);
  const first = Math.min(...times.map((t) => t ?? Infinity));
  const allHome = times.every((t) => t !== null);
  if (!allHome && horizon < MAX_RACE_S && !(Number.isFinite(first) && horizon >= first + SETTLE_AFTER_S)) return null;

  // Margin in meters: where the others were at the moment the winner crossed (replay up to that moment).
  let marginM = 0;
  if (Number.isFinite(first)) {
    const atLine = startRace(setup);
    advanceRace(atLine, first);
    const behind = atLine.racers.filter((_, i) => i !== winner).map((r) => r.state.distanceM);
    marginM = Math.max(0, setup.finishM - Math.max(...behind));
  }

  return {
    winner,
    timesS: times,
    marginM,
    wear: racers.map((r) => raceWear(r.final.wear, setup.finishM)), // the per-race toll plus how they drove
  };
};