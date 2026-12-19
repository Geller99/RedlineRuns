-- Fewer rows read (D1 bills every row a query looks at). Three running totals kept as races and money are saved,
-- so the hot reads look up a few rows instead of re-adding history. Measured on a day of simulated traffic:
-- FEED 1.6M → 536 rows a load, RANKINGS 27.6k → 495, the crew job 18k → 600 a run.

-- 1) Each driver's CR balance on their user row. The ledger stays the full history; this trigger adds every new CR row
--    to the total, so a balance is one row instead of a sum over every money row they ever had.
ALTER TABLE users ADD COLUMN cr_balance INTEGER NOT NULL DEFAULT 0;
UPDATE users SET cr_balance = COALESCE((SELECT SUM(amount) FROM ledger l WHERE l.user_id = users.id AND l.currency = 'CR'), 0);
CREATE TRIGGER ledger_cr_balance AFTER INSERT ON ledger WHEN NEW.currency = 'CR'
BEGIN
  UPDATE users SET cr_balance = cr_balance + NEW.amount WHERE id = NEW.user_id;
END;

-- 2) Each driver's best time per distance per UTC day (day = that day's midnight in ms, mkey = metres × 1000).
--    RANKINGS reads its top 10 straight off day_best_time; the FEED's "record" check reads the day's best from it.
CREATE TABLE day_best (
  day INTEGER NOT NULL,
  mkey INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  best_s REAL NOT NULL,
  PRIMARY KEY (day, mkey, user_id)
);
CREATE INDEX day_best_time ON day_best (day, mkey, best_s);
-- Filled from the last two days so today's RANKINGS carry on as they were.
INSERT INTO day_best (day, mkey, user_id, best_s)
SELECT (r.ended_at / 86400000) * 86400000, CAST(ROUND(r.finish_m * 1000) AS INTEGER), e.user_id, MIN(e.time_s)
FROM races r JOIN race_entries e ON e.race_id = r.id
WHERE r.ended_at >= (CAST(strftime('%s', 'now') AS INTEGER) - 172800) * 1000 AND e.time_s IS NOT NULL AND e.user_id IS NOT NULL
GROUP BY 1, 2, 3;

-- 3) The day's best time at that distance just before each race, saved with the race (the FEED's record check).
--    Races already saved get 0: they never show as a record.
ALTER TABLE races ADD COLUMN best_before REAL;
UPDATE races SET best_before = 0;

-- 4) A driver's races newest first by save order, so "last 20 races" stops after 20 rows.
CREATE INDEX race_entries_by_user ON race_entries (user_id);
