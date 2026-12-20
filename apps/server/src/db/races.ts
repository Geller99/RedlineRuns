import {
  RANKINGS_LIMIT,
  RANK_WINDOW,
  placeRows,
  rankStanding,
  rankingMeters,
  utcDayStart,
  type RaceRecord,
  type RankRace,
  type RankingDistance,
  type RankingRow,
  type Rankings,
  type RankStanding,
} from "@redline/shared";
import { memo } from "../cache";

// Saved live races. Every race is kept with its seed and tap logs: enough to replay it exactly.
// Ranks, profiles, the feed and RANKINGS are all read from these rows.

// A distance as the day_best key: metres × 1000, whole (402.336 m → 402336), so it matches exactly.
const meterKey = (meters: number): number => Math.round(meters * 1000);

// A finished race as rows, prepared but not run: the room puts them in the same batch as the money
// the race moved, so the race and its ledger rows are saved together or not at all.
// The batch runs in order, so best_before is read from day_best before this race's own times go in.
export const raceRows = (db: D1Database, r: RaceRecord): D1PreparedStatement[] => {
  const day = utcDayStart(r.endedAt);
  const mkey = meterKey(r.settings.finishM);
  return [
    db
      .prepare(
        `INSERT INTO races (id, room_code, round, seed, finish_m, difficulty, tier, stake, currency, winner_seat, forfeit, margin_m, started_at, ended_at, best_before)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
           (SELECT MIN(best_s) FROM day_best WHERE day = ?15 AND mkey = ?16))`, // best_before: the day's best before this race (the FEED's record check)
      )
      .bind(
        r.id, r.roomCode, r.round, r.seed, r.settings.finishM, r.settings.difficulty, r.settings.tier, r.settings.stake, r.currency,
        r.winner, r.forfeit ? 1 : 0, r.marginM, r.startAt, r.endedAt, day, mkey,
      ),
    ...r.entries.map((e, seat) =>
      db
        .prepare(
          `INSERT INTO race_entries (race_id, seat, user_id, car_id, engine, tires, time_s, won, vs_crew, ai, taps)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
        )
        .bind(
          r.id, seat, e.playerId, e.carId, e.condition.engineHealth, e.condition.tireHealth, e.timeS, e.won ? 1 : 0,
          e.vsCrew ? 1 : 0, e.ai, JSON.stringify(e.taps),
        ),
    ),
    // Each finisher's best today at this distance (RANKINGS reads these): kept if quicker than what's there.
    ...r.entries.flatMap((e) =>
      e.timeS === null
        ? []
        : [
            db
              .prepare(
                `INSERT INTO day_best (day, mkey, user_id, best_s) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (day, mkey, user_id) DO UPDATE SET best_s = MIN(best_s, excluded.best_s)`,
              )
              .bind(day, mkey, e.playerId, e.timeS),
          ],
    ),
  ];
};

type RankRow = { readonly won: number; readonly vs_crew: number };

// An admin account (users.admin = 1) is max level: its rank reads as 20 straight wins, so WANTED everywhere.
const ADMIN_RACES: readonly RankRace[] = Array.from({ length: RANK_WINDOW }, () => ({ won: true, vsCrew: false }));

// A driver's last 20 counted races (somebody won), oldest first: what rankStanding takes.
// Newest first by save order (rowid) on the race_entries_by_user index, so it stops after about 20 rows
// however many races the driver has run. Races are saved as they end, so save order is finish order.
export const loadRankRaces = async (db: D1Database, userId: string): Promise<RankRace[]> => {
  const admin = await db.prepare("SELECT admin FROM users WHERE id = ?1").bind(userId).first<{ admin: number }>();
  if (admin?.admin === 1) return [...ADMIN_RACES];
  const { results } = await db
    .prepare(
      `SELECT e.won, e.vs_crew FROM race_entries e JOIN races r ON r.id = e.race_id
       WHERE e.user_id = ?1 AND r.winner_seat IS NOT NULL
       ORDER BY e.rowid DESC LIMIT ?2`,
    )
    .bind(userId, RANK_WINDOW)
    .all<RankRow>();
  return results.reverse().map((row) => ({ won: row.won === 1, vsCrew: row.vs_crew === 1 })); // newest first → oldest first
};

// ── RANKINGS: QUICKEST TODAY ──

// Read from day_best: every driver's best live time today (since midnight UTC) at one distance, kept as races are saved.
// The top 10 is shared by every viewer for 10 s; the rank badges beside the names for 5 min (ranks move slowly).
// Unnamed and deleted accounts don't show.
const topCache = memo<readonly RankingRow[]>(10_000);
const badgeCache = memo<RankStanding["rank"]>(5 * 60_000);
const badge = (db: D1Database, userId: string, now: number) =>
  badgeCache(userId, now, async () => rankStanding(await loadRankRaces(db, userId)).rank);

export const loadRankings = async (db: D1Database, distance: RankingDistance, youId: string, now: number): Promise<Rankings> => {
  const day = utcDayStart(now);
  const mkey = meterKey(rankingMeters(distance));
  const [rows, yours] = await Promise.all([
    topCache(`${day}:${distance}`, now, async () => {
      const { results } = await db
        .prepare(
          `SELECT d.user_id AS id, u.name AS name, u.crew AS crew, d.best_s AS best FROM day_best d JOIN users u ON u.id = d.user_id
           WHERE d.day = ?1 AND d.mkey = ?2 AND u.name IS NOT NULL ORDER BY d.best_s ASC, d.user_id LIMIT ?3`,
        )
        .bind(day, mkey, RANKINGS_LIMIT)
        .all<{ id: string; name: string; crew: string | null; best: number }>();
      const ranks = await Promise.all(results.map((r) => badge(db, r.id, now)));
      return placeRows(results.map((r, i) => ({ driver: { id: r.id, name: r.name, crew: r.crew, rank: ranks[i] }, timeS: r.best }))); // crew drivers rank like anyone
    }),
    db
      .prepare(
        `SELECT u.name AS name, d.best_s AS best FROM day_best d JOIN users u ON u.id = d.user_id
         WHERE d.day = ?1 AND d.mkey = ?2 AND d.user_id = ?3`,
      )
      .bind(day, mkey, youId)
      .first<{ name: string | null; best: number }>(),
  ]);

  // Your place: one more than the drivers quicker than you (only needed when you're past the list).
  let you: RankingRow | null = null;
  if (yours?.name) {
    const listed = rows.find((r) => r.driver.id === youId);
    const quicker = listed
      ? listed.place - 1
      : ((await db
          .prepare(
            `SELECT COUNT(*) AS n FROM day_best d JOIN users u ON u.id = d.user_id
             WHERE d.day = ?1 AND d.mkey = ?2 AND d.best_s < ?3 AND u.name IS NOT NULL`,
          )
          .bind(day, mkey, yours.best)
          .first<{ n: number }>())?.n ?? 0);
    const rank = listed?.driver.rank ?? rankStanding(await loadRankRaces(db, youId)).rank; // your own badge: always fresh
    you = { place: quicker + 1, driver: { id: youId, name: yours.name, crew: null, rank }, timeS: yours.best };
  }
  return { distance, rows, you };
};
