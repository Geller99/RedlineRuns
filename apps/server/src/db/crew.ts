import { CREW, CREW_BROKE_BELOW, CREW_TOPUP, LIVE_START_CREDITS, crewById, nameKey, utcDayStart, type CrewDriver } from "@redline/shared";

// The house crews in the database: about 200 users with a crew tag. Seeded from the shared crew list,
// topped up when they go broke, and read by the Matchmaker (who's free to race) and the cron.

// Seeds every crew driver who isn't there yet, each with the 1,000 CR every driver starts with.
// INSERT OR IGNORE: a name a person already owns is skipped, so that crew driver simply never races.
// Cheap when they're all in: one count.
export const ensureCrew = async (db: D1Database, now: number): Promise<void> => {
  const have = (await db.prepare("SELECT COUNT(*) AS n FROM users WHERE crew IS NOT NULL").first<{ n: number }>())?.n ?? 0;
  if (have >= CREW.length) return;
  await db.batch([
    ...CREW.map((d) =>
      db
        .prepare("INSERT OR IGNORE INTO users (id, name, name_key, created_at, crew, peak_rank) VALUES (?1, ?2, ?3, ?4, ?5, 'WANTED')")
        .bind(d.id, d.name, nameKey(d.name), now, d.crew),
    ),
    // The start money, once per crew driver who has none yet.
    db
      .prepare(
        `INSERT INTO ledger (user_id, currency, amount, reason, ref, created_at)
         SELECT u.id, 'CR', ?1, 'signup', NULL, ?2 FROM users u
         WHERE u.crew IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.user_id = u.id AND l.reason = 'signup')`,
      )
      .bind(LIVE_START_CREDITS, now),
  ]);
};

export type CrewWallet = { readonly driver: CrewDriver; readonly credits: number };

// Every crew driver in the database with their CR balance (the running total on their user row: one row each).
export const loadCrewWallets = async (db: D1Database): Promise<CrewWallet[]> => {
  const { results } = await db
    .prepare("SELECT id, cr_balance AS credits FROM users WHERE crew IS NOT NULL")
    .all<{ id: string; credits: number }>();
  return results.flatMap((r) => {
    const driver = crewById(r.id);
    return driver ? [{ driver, credits: r.credits }] : [];
  });
};

// Broke crew drivers (can't afford the cheapest open race) get +100 CR, once per UTC day.
// Reads the balance column, so only broke drivers get the "refilled today?" check.
// The refill row is what "X just went broke" on the strip reads, so it's the same reason as a person's.
export const topUpCrew = async (db: D1Database, now: number): Promise<void> => {
  await db
    .prepare(
      `INSERT INTO ledger (user_id, currency, amount, reason, ref, created_at)
       SELECT u.id, 'CR', ?1, 'refill', 'crew', ?2 FROM users u
       WHERE u.crew IS NOT NULL
         AND u.cr_balance < ?3
         AND NOT EXISTS (SELECT 1 FROM ledger WHERE user_id = u.id AND reason = 'refill' AND created_at >= ?4)`,
    )
    .bind(CREW_TOPUP, now, CREW_BROKE_BELOW, utcDayStart(now))
    .run();
};
