import {
  BEST_DISTANCE_M,
  BEST_SIGNUP_BONUS,
  BONUS_WINDOW_MS,
  nameKey,
  parseTaps,
  rankStanding,
  type BestNotice,
  type BestRun,
  type InputLog,
  type RunCheck,
  DIFFICULTIES,
  aiGhostTimeS,
  type Difficulty,
} from "@redline/shared";
import { newUserId } from "../auth/crypto";
import { ledgerRow } from "./ledger";
import { loadRankRaces } from "./races";

// Beat My Run: the run to beat (read from saved live races) and every try at it (best_runs).

type BestRow = {
  readonly race_id: string;
  readonly seat: number;
  readonly user_id: string;
  readonly name: string;
  readonly car_id: string;
  readonly engine: number;
  readonly tires: number;
  readonly time_s: number;
  readonly taps: string;
  readonly ai: string | null; // a crew driver's AI level for that race; null for a person
  readonly difficulty: string;
  readonly finish_m: number;
  readonly ended_at: number;
};

// A driver's run to beat, with the saved race it came from. Null: no such driver, or no live ¼ mile time yet.
export type LoadedBest = { readonly best: BestRun; readonly raceId: string; readonly seat: number };

// Their quickest finished live ¼ mile (the oldest of equal times: the first to set it). Found by name, any case.
export const loadBest = async (db: D1Database, name: string): Promise<LoadedBest | null> => {
  const row = await db
    .prepare(
      `SELECT e.race_id, e.seat, e.user_id, u.name, e.car_id, e.engine, e.tires, e.time_s, e.taps, e.ai, r.difficulty, r.finish_m, r.ended_at
       FROM users u JOIN race_entries e ON e.user_id = u.id JOIN races r ON r.id = e.race_id
       WHERE u.name_key = ?1 AND ABS(r.finish_m - ?2) < 0.01 AND e.time_s IS NOT NULL
       ORDER BY e.time_s ASC, r.ended_at ASC LIMIT 1`,
    )
    .bind(nameKey(name), BEST_DISTANCE_M)
    .first<BestRow>();
  const taps = row ? parseTaps(JSON.parse(row.taps)) : null;
  if (!row || !taps) return null;
  const { rank } = rankStanding(await loadRankRaces(db, row.user_id));
  const best: BestRun = {
    ownerId: row.user_id, ownerName: row.name, rank, carId: row.car_id,
    condition: { engineHealth: row.engine, tireHealth: row.tires },
    difficulty: row.difficulty as BestRun["difficulty"], // a saved race only ever has a real difficulty
    finishM: row.finish_m, timeS: row.time_s, taps, at: row.ended_at,
    ...(row.ai && row.ai in DIFFICULTIES && { ai: row.ai as Difficulty }), // a crew driver: their AI is the ghost
  };
  // A crew driver never tapped, so the ghost is their AI, and the time to beat is the time that ghost drives.
  const aiTime = aiGhostTimeS(best);
  return { raceId: row.race_id, seat: row.seat, best: aiTime === null ? best : { ...best, timeS: aiTime } };
};

// Tries at one driver's link in the last hour, from everyone: the rate limit.
export const countRecentTries = async (db: D1Database, ownerId: string, now: number): Promise<number> =>
  (await db.prepare("SELECT COUNT(*) AS n FROM best_runs WHERE owner_id = ?1 AND created_at > ?2").bind(ownerId, now - 3_600_000).first<{ n: number }>())?.n ?? 0;

export type NewTry = {
  readonly loaded: LoadedBest;
  readonly userId: string | null; // null: a guest
  readonly name: string;
  readonly carId: string;
  readonly taps: InputLog;
  readonly check: RunCheck;
};

// Saves a checked try. Returns the notice the owner's FOR YOU gets.
export const saveTry = async (db: D1Database, t: NewTry, now: number): Promise<BestNotice> => {
  const id = `b-${newUserId()}`;
  await db
    .prepare(
      `INSERT INTO best_runs (id, owner_id, race_id, seat, user_id, name, car_id, time_s, best_s, beat, taps, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
    )
    .bind(id, t.loaded.best.ownerId, t.loaded.raceId, t.loaded.seat, t.userId, t.name, t.carId, t.check.timeS, t.loaded.best.timeS, t.check.beat ? 1 : 0, JSON.stringify(t.taps), now)
    .run();
  return { id, fromId: t.userId, fromName: t.name, carId: t.carId, timeS: t.check.timeS, marginS: t.check.marginS, beat: t.check.beat, at: now };
};

// The sign-up bonus: a guest run from the last hour, not claimed yet, goes to this new account.
// The UPDATE's WHERE makes it once-only even if two requests race; the ledger row follows only if it won.
export const claimBonus = async (db: D1Database, runId: string, userId: string, now: number): Promise<boolean> => {
  const res = await db
    .prepare("UPDATE best_runs SET bonus_user_id = ?1 WHERE id = ?2 AND user_id IS NULL AND bonus_user_id IS NULL AND created_at > ?3")
    .bind(userId, runId, now - BONUS_WINDOW_MS)
    .run();
  if (res.meta.changes !== 1) return false;
  await ledgerRow(db, { userId, currency: "CR", amount: BEST_SIGNUP_BONUS, reason: "bonus", ref: runId }, now).run();
  return true;
};
