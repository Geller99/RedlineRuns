import {
  BROKE_LOOKBACK,
  ONLINE_STALE_MS,
  RACES_NOW_MS,
  STRIP_LIMIT,
  lossesInARow,
  mergeStrip,
  raceEvent,
  utcDayStart,
  type BrokeEvent,
  type Feed,
  type FeedDriver,
  type StripRace,
} from "@redline/shared";
import { memo } from "../cache";

// What the FEED tab reads: who's online, how many races just ran, and ON THE STRIP (races, today's records,
// drivers who went broke). FOR YOU isn't here: it's live on the hub socket.

const BROKE_LINES = 5; // at most this many "went broke" lines: each one costs a small query
const GONE = "Ex-driver"; // a deleted account's side of an old race

// ── Online: one row per driver with the game open (PlayerHub keeps it fresh) ──

export const markOnline = async (db: D1Database, userId: string, now: number): Promise<void> => {
  await db
    .prepare("INSERT INTO online (user_id, seen_at) VALUES (?1, ?2) ON CONFLICT (user_id) DO UPDATE SET seen_at = excluded.seen_at")
    .bind(userId, now)
    .run();
};

export const markOffline = async (db: D1Database, userId: string): Promise<void> => {
  await db.prepare("DELETE FROM online WHERE user_id = ?1").bind(userId).run();
};

const countOnline = async (db: D1Database, now: number): Promise<number> =>
  (await db.prepare("SELECT COUNT(*) AS n FROM online WHERE seen_at > ?1").bind(now - ONLINE_STALE_MS).first<{ n: number }>())?.n ?? 0;

// "412 RACES ON THE STRIP RIGHT NOW": live races that finished in the last 10 minutes.
const countRacesNow = async (db: D1Database, now: number): Promise<number> =>
  (await db.prepare("SELECT COUNT(*) AS n FROM races WHERE ended_at > ?1").bind(now - RACES_NOW_MS).first<{ n: number }>())?.n ?? 0;

// ── ON THE STRIP ──

type RaceRow = {
  readonly id: string;
  readonly ended_at: number;
  readonly finish_m: number;
  readonly w_id: string | null;
  readonly w_name: string | null;
  readonly w_crew: string | null;
  readonly w_time: number | null;
  readonly l_id: string | null;
  readonly l_name: string | null;
  readonly l_crew: string | null;
  readonly l_time: number | null;
  readonly best_before: number | null;
};

const driver = (id: string | null, name: string | null, crew: string | null): FeedDriver => ({ id: name ? id : null, name: name ?? GONE, crew });

// The newest races somebody won, each with the quickest time set earlier today at its distance
// (best_before, saved with the race), so the rules can tell which ones set a record.
// The 10 newest races are picked first on the races_ended index, then joined: about 40 rows a load.
const loadStripRaces = async (db: D1Database): Promise<StripRace[]> => {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.ended_at, r.finish_m,
         w.user_id AS w_id, wu.name AS w_name, wu.crew AS w_crew, w.time_s AS w_time,
         l.user_id AS l_id, lu.name AS l_name, lu.crew AS l_crew, l.time_s AS l_time, r.best_before
       FROM (SELECT id, ended_at, finish_m, winner_seat, best_before FROM races
             WHERE winner_seat IS NOT NULL ORDER BY ended_at DESC LIMIT ?1) r
       JOIN race_entries w ON w.race_id = r.id AND w.seat = r.winner_seat
       JOIN race_entries l ON l.race_id = r.id AND l.seat <> r.winner_seat
       LEFT JOIN users wu ON wu.id = w.user_id
       LEFT JOIN users lu ON lu.id = l.user_id
       ORDER BY r.ended_at DESC`,
    )
    .bind(STRIP_LIMIT)
    .all<RaceRow>();
  return results.map((r) => ({
    id: r.id,
    endedAt: r.ended_at,
    finishM: r.finish_m,
    winner: driver(r.w_id, r.w_name, r.w_crew),
    loser: driver(r.l_id, r.l_name, r.l_crew),
    winnerS: r.w_time,
    loserS: r.l_time,
    bestBeforeS: r.best_before,
  }));
};

// "Midnight just went broke": each refill row is a driver the server had to top back up.
// "Lost 6 in a row" counts the losses they'd run up by then.
const loadBroke = async (db: D1Database): Promise<BrokeEvent[]> => {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.user_id, u.name, u.crew, l.created_at FROM ledger l JOIN users u ON u.id = l.user_id
       WHERE l.reason = 'refill' AND u.name IS NOT NULL ORDER BY l.created_at DESC LIMIT ?1`,
    )
    .bind(BROKE_LINES)
    .all<{ id: number; user_id: string; name: string; crew: string | null; created_at: number }>();
  return Promise.all(
    results.map(async (row) => {
      const { results: recent } = await db
        .prepare(
          `SELECT e.won FROM race_entries e JOIN races r ON r.id = e.race_id
           WHERE e.user_id = ?1 AND r.winner_seat IS NOT NULL AND r.ended_at <= ?2
           ORDER BY e.rowid DESC LIMIT ?3`, // newest first by save order: stops after a few rows (see loadRankRaces)
        )
        .bind(row.user_id, row.created_at, BROKE_LOOKBACK)
        .all<{ won: number }>();
      return {
        kind: "broke" as const,
        id: `broke-${row.id}`,
        at: row.created_at,
        driver: driver(row.user_id, row.name, row.crew),
        lostInARow: lossesInARow(recent.map((r) => r.won === 1)),
      };
    }),
  );
};

// The whole FEED tab (minus FOR YOU), in one go. It's the same for everyone, so one load is shared by every
// viewer for 10 s (the tab refreshes every 20 s anyway).
const feedCache = memo<Feed>(10_000);

export const loadFeed = (db: D1Database, now: number): Promise<Feed> =>
  feedCache("feed", now, async () => {
    const dayStart = utcDayStart(now);
    const [online, racesNow, races, broke] = await Promise.all([countOnline(db, now), countRacesNow(db, now), loadStripRaces(db), loadBroke(db)]);
    return { online, racesNow, strip: mergeStrip(races.map((r) => raceEvent(r, dayStart)), broke) };
  });
