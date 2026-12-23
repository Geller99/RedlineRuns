import { Hono } from "hono";
import { BEST_RUNS_PER_HOUR, checkRun, parseBestRunRequest, parseDriverName } from "@redline/shared";
import type { AppEnv } from "../env";
import { readSession } from "../auth/session";
import { countRecentTries, loadBest, saveTry } from "../db/best";
import { loadName } from "../db/users";

// Beat My Run, mounted at /api/best. Open to everyone: a guest needs no account to race a link.
// The browser races the ghost and sends its taps; the server replays them itself and only that counts.

export const bestRoutes = new Hono<AppEnv>();

// GET /api/best/:name → BestRun: their quickest live ¼ mile, taps and all (the ghost). 404 no_best: none yet.
bestRoutes.get("/:name", async (c) => {
  const name = parseDriverName(c.req.param("name"));
  const loaded = name ? await loadBest(c.env.DB, name) : null;
  return loaded ? c.json(loaded.best) : c.json({ error: "no_best" }, 404);
});

// POST /api/best/:name/runs { name, carId, taps } → 201 BestRunResult.
// Signed in: your account's name is used, whatever the body says. Signed out: the guest name is required.
// The owner's FOR YOU hears about every try but their own. 429 busy: too many tries at this link this hour.
bestRoutes.post("/:name/runs", async (c) => {
  const db = c.env.DB;
  const ownerName = parseDriverName(c.req.param("name"));
  const req = parseBestRunRequest(await c.req.json().catch(() => null));
  if (!ownerName || !req) return c.json({ error: "bad_request" }, 400);

  const userId = await readSession(c);
  const name = userId ? await loadName(db, userId) : req.name;
  if (!name) return c.json({ error: "bad_request" }, 400); // a guest without a name, or an account still picking one

  // Every car is open in Beat My Run, Kami included, guests too: no money, no wear, no rank, so the fair race is
  // any car against the run. Rank locks are for live races only.
  const loaded = await loadBest(db, ownerName);
  if (!loaded) return c.json({ error: "no_best" }, 404);
  const now = Date.now();
  if ((await countRecentTries(db, loaded.best.ownerId, now)) >= BEST_RUNS_PER_HOUR) return c.json({ error: "busy" }, 429);

  const check = checkRun(loaded.best, req.carId, req.taps); // the server's own replay: the only result that counts
  const notice = await saveTry(db, { loaded, userId, name, carId: req.carId, taps: req.taps, check }, now);
  const { ownerId } = loaded.best;
  if (userId !== ownerId) await c.env.PLAYERS.get(c.env.PLAYERS.idFromName(ownerId)).bestNotice(ownerId, notice);
  return c.json({ id: notice.id, ...check }, 201);
});
