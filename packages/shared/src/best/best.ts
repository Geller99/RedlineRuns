import { roster } from "../cars/roster";
import { parseDriverName } from "../accounts/names";
import { RANKS, type Rank } from "../ranks/ranks";
import { DIFFICULTIES, type Difficulty, isPlayerDifficulty } from "../sim/difficulty";
import { createAiDriver } from "../sim/ai";
import { FRESH_CONDITION, createHumanDriver, type Condition } from "../sim/drivers";
import { isValidLog, type InputLog, type RaceInput } from "../sim/inputs";
import { simulateRace, type RaceSetup } from "../sim/race";

// Beat My Run: a share link (/bmr/havoc) that races anyone against your quickest live ¼ mile run.
// Your run comes back as a ghost: your saved taps in your car, replayed by the same sim.
// No money, no wear, no rank. Guests need no account. The server replays every run before it counts,
// and the owner hears how each one went (FOR YOU). Pure rules here; the server and the phone call them.

export const BEST_DISTANCE_M = 402.336; // ¼ mile: the only distance a best link races, like BEST ¼ on the card
export const BEST_SIGNUP_BONUS = 250; // a guest who signs up after a run starts with 1,250 CR instead of 1,000
export const BONUS_WINDOW_MS = 60 * 60_000; // ...if they sign up within an hour of that run
export const BEST_TAPS_MAX = 64; // a ¼ mile takes a launch and a handful of shifts: more than this is junk
export const BEST_RUNS_PER_HOUR = 60; // tries against one driver's link, from everyone: keeps FOR YOU and the table sane
export const NOTICE_LIMIT = 10; // FOR YOU keeps the newest 10 tries
export const NOTICE_KEEP_MS = 7 * 24 * 60 * 60_000; // ...for a week

// The link: lower case, so it reads the same whatever case the name was picked in.
export const bestPath = (name: string): string => `/bmr/${name.toLowerCase()}`;
export const BEST_LINK_PATTERN = /^\/bmr\/([A-Za-z0-9_]{3,8})\/?$/;

// ── What GET /api/best/:name answers: the run to beat ──

export type BestRun = {
  readonly ownerId: string;
  readonly ownerName: string;
  readonly rank: Rank;
  readonly carId: string;
  readonly condition: Condition; // the car's condition when the run was made: the ghost drives it as it was
  readonly difficulty: Difficulty; // the run's difficulty: your run uses it too, so both are judged alike
  readonly finishM: number;
  readonly timeS: number;
  readonly taps: InputLog; // empty for a crew driver: the house AI drives in the sim, it never taps
  readonly at: number; // when the run was made (ms)
  // A crew driver's run: the ghost is the house AI at this level (in their car and condition), not a tap replay.
  // Its plan is seeded by the run, so every try faces the same drive, and timeS is that drive's own time.
  readonly ai?: Difficulty;
};

// ── The race ──

const carOf = (carId: string) => roster.find((c) => c.id === carId);

// You in lane 0 (fresh car: a best race wears nothing), their run in lane 1. `taps`: your log, empty while you
// race (the canvas adds them live), or the whole log when the server checks it. Throws on an unknown car.
export const ghostSetup = (best: BestRun, carId: string, taps: InputLog = []): RaceSetup => {
  const you = carOf(carId);
  const them = carOf(best.carId);
  if (!you || !them) throw new Error("Unknown car");
  return {
    seed: `best-${best.ownerId}-${best.at}`, // humans draw nothing from the seed; it only has to be stable
    finishM: best.finishM,
    racers: [
      { kind: "human", driver: createHumanDriver(you, best.difficulty, FRESH_CONDITION), inputs: taps },
      best.ai
        ? { kind: "ai", driver: createAiDriver(them, best.ai), difficulty: best.ai } // a crew driver: their AI drives
        : { kind: "human", driver: createHumanDriver(them, best.difficulty, best.condition), inputs: best.taps },
    ],
  };
};

// A crew driver's run: the time their AI ghost actually drives (the time to beat). Null: it didn't finish.
export const aiGhostTimeS = (best: BestRun): number | null =>
  best.ai ? simulateRace(ghostSetup(best, best.carId)).racers[1]?.finishTimeS ?? null : null;

export type RunCheck = {
  readonly timeS: number | null; // null: didn't finish inside the limit
  readonly beat: boolean;
  readonly marginS: number | null; // their best minus yours: + you were quicker, − slower. Null: no time
};

// The server's check (and the phone's, for the result screen): replay your taps against the ghost.
export const checkRun = (best: BestRun, carId: string, taps: InputLog): RunCheck => {
  const timeS = simulateRace(ghostSetup(best, carId, taps)).racers[0]?.finishTimeS ?? null;
  if (timeS === null) return { timeS, beat: false, marginS: null };
  return { timeS, beat: timeS < best.timeS, marginS: best.timeS - timeS };
};

// How clean their run was: every shift's score and the launch's, averaged (0–100), replayed from their taps.
// The same measure as the result screen's accuracy. Null: the run can't be replayed (an unknown car).
export const runAccuracy = (best: BestRun): number | null => {
  try {
    const final = simulateRace(ghostSetup(best, best.carId)).racers[1]?.final;
    if (!final) return null;
    const scores = final.shifts.map((s) => s.score);
    const launch = final.launchResult?.score ?? 0;
    return Math.round((scores.reduce((t, s) => t + s, 0) + launch) / (scores.length + 1));
  } catch {
    return null;
  }
};

// ── POST /api/best/:name/runs: a finished try ──

export type BestRunRequest = {
  readonly name: string | null; // a guest's name; ignored when you're signed in (your account's name is used)
  readonly carId: string;
  readonly taps: InputLog;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isTime = (v: unknown): v is number => isNum(v) && v >= 0;
const INPUT_TYPES = new Set(["launch", "shift", "nos", "downshift"]);

// A tap log from outside: each tap rebuilt, then the sim's own rules (one launch, in order...).
export const parseTaps = (v: unknown): InputLog | null => {
  if (!Array.isArray(v) || v.length > BEST_TAPS_MAX) return null;
  const taps: RaceInput[] = [];
  for (const tap of v) {
    if (!isRecord(tap) || !isNum(tap.t) || typeof tap.type !== "string" || !INPUT_TYPES.has(tap.type)) return null;
    taps.push({ t: tap.t, type: tap.type as RaceInput["type"] });
  }
  return isValidLog(taps) ? taps : null;
};

export const parseBestRunRequest = (body: unknown): BestRunRequest | null => {
  if (!isRecord(body) || typeof body.carId !== "string" || !carOf(body.carId)) return null;
  const taps = parseTaps(body.taps);
  const name = body.name === null || body.name === undefined ? null : parseDriverName(body.name);
  if (!taps || (body.name != null && name === null)) return null; // a name that breaks the rules is refused, not dropped
  return { name, carId: body.carId, taps };
};

// What the server answers: its own check of your run, and the id the sign-up bonus asks for.
export type BestRunResult = RunCheck & { readonly id: string };

export const parseBestRunResult = (v: unknown): BestRunResult | null => {
  if (!isRecord(v) || typeof v.id !== "string" || typeof v.beat !== "boolean") return null;
  const timeS = v.timeS === null ? null : isTime(v.timeS) ? v.timeS : undefined;
  const marginS = v.marginS === null ? null : isNum(v.marginS) ? v.marginS : undefined;
  if (timeS === undefined || marginS === undefined) return null;
  return { id: v.id, timeS, beat: v.beat, marginS };
};

const isRank = (v: unknown): v is Rank => typeof v === "string" && (RANKS as readonly string[]).includes(v);
const isDifficulty = isPlayerDifficulty; // players never pick the house level

const parseCondition = (v: unknown): Condition | null => {
  if (!isRecord(v) || !isTime(v.engineHealth) || !isTime(v.tireHealth)) return null;
  return { engineHealth: v.engineHealth, tireHealth: v.tireHealth };
};

export const parseBestRun = (v: unknown): BestRun | null => {
  if (!isRecord(v)) return null;
  const { ownerId, ownerName, rank, carId, difficulty, finishM, timeS, at } = v;
  const ai = typeof v.ai === "string" && v.ai in DIFFICULTIES ? (v.ai as Difficulty) : undefined; // the house level too
  const condition = parseCondition(v.condition);
  const taps = parseTaps(v.taps);
  if (typeof ownerId !== "string" || typeof ownerName !== "string" || !isRank(rank)) return null;
  if (typeof carId !== "string" || !carOf(carId) || !isDifficulty(difficulty) || !condition || !taps) return null;
  if (!isNum(finishM) || finishM <= 0 || !isTime(timeS) || !isTime(at)) return null;
  return { ownerId, ownerName, rank, carId, condition, difficulty, finishM, timeS, taps, at, ...(ai && { ai }) };
};

// ── FOR YOU: "Kay beat your run" ──

export type BestNotice = {
  readonly id: string; // the run's id: ▶ REPLAY opens it
  readonly fromId: string | null; // null: a guest (no profile, no best of their own to race)
  readonly fromName: string;
  readonly carId: string;
  readonly timeS: number | null;
  readonly marginS: number | null;
  readonly beat: boolean;
  readonly at: number;
};

// The tries still worth showing: a week at most, newest first, the newest 10.
export const liveNotices = (notices: readonly BestNotice[], now: number): readonly BestNotice[] =>
  notices.filter((n) => now - n.at < NOTICE_KEEP_MS).slice(0, NOTICE_LIMIT);

export const addNotice = (notices: readonly BestNotice[], notice: BestNotice, now: number): readonly BestNotice[] =>
  liveNotices([notice, ...notices.filter((n) => n.id !== notice.id)], now);

// The FEED badge counts beats you haven't seen yet (misses never count).
export const unseenBeats = (notices: readonly BestNotice[], seenAt: number): number =>
  notices.filter((n) => n.beat && n.at > seenAt).length;

export const parseBestNotice = (v: unknown): BestNotice | null => {
  if (!isRecord(v) || typeof v.id !== "string" || typeof v.fromName !== "string" || typeof v.carId !== "string") return null;
  const fromId = v.fromId === null || typeof v.fromId === "string" ? v.fromId : undefined;
  const timeS = v.timeS === null ? null : isTime(v.timeS) ? v.timeS : undefined;
  const marginS = v.marginS === null ? null : isNum(v.marginS) ? v.marginS : undefined;
  if (fromId === undefined || timeS === undefined || marginS === undefined || typeof v.beat !== "boolean" || !isTime(v.at)) return null;
  return { id: v.id, fromId, fromName: v.fromName, carId: v.carId, timeS, marginS, beat: v.beat, at: v.at };
};
