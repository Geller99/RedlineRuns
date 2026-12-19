import { describe, expect, it } from "vitest";
import {
  BEST_LINK_PATTERN,
  BEST_TAPS_MAX,
  NOTICE_KEEP_MS,
  NOTICE_LIMIT,
  addNotice,
  bestPath,
  aiGhostTimeS,
  checkRun,
  runAccuracy,
  ghostSetup,
  liveNotices,
  parseBestNotice,
  parseBestRun,
  parseBestRunRequest,
  parseBestRunResult,
  parseTaps,
  unseenBeats,
  type BestNotice,
  type BestRun,
} from "./best";
import { MAX_RACE_S, simulateRace } from "../sim/race";

const GOOD = [
  { t: -0.2, type: "launch" },
  { t: 1.2, type: "shift" },
  { t: 2.4, type: "shift" },
  { t: 3.6, type: "shift" },
  { t: 4.8, type: "shift" },
] as const;
const SLOW = [{ t: -0.2, type: "launch" }] as const; // never shifts: home, but late

// Havoc's best: the good log, timed by the sim itself (so it's exactly what the ghost will do).
const ghost = (): BestRun => {
  const base: BestRun = {
    ownerId: "havoc", ownerName: "Havoc", rank: "KINGPIN", carId: "corvette-z06",
    condition: { engineHealth: 94, tireHealth: 88 }, difficulty: "sport", finishM: 402.336, timeS: 0, taps: GOOD, at: 1797481902104,
  };
  const timeS = simulateRace(ghostSetup(base, "corvette-z06", GOOD)).racers[1]?.finishTimeS ?? 0;
  return { ...base, timeS };
};

describe("the ghost race", () => {
  it("puts you in lane 0 in a fresh car and their run in lane 1, as it was driven", () => {
    const best = ghost();
    const setup = ghostSetup(best, "mustang-gt");
    expect(setup.finishM).toBe(402.336);
    expect(setup.racers[0]).toMatchObject({ kind: "human", inputs: [] });
    expect(setup.racers[0]?.driver).toMatchObject({ engineHealth: 100, tireHealth: 100 });
    expect(setup.racers[1]?.driver).toMatchObject({ engineHealth: 94, tireHealth: 88 });
    expect(setup.racers[1]).toMatchObject({ inputs: GOOD });
  });

  it("refuses a car that isn't in the roster", () => {
    expect(() => ghostSetup(ghost(), "batmobile")).toThrow();
  });

  it("the ghost always runs the time it was saved with, whoever races it", () => {
    const best = ghost();
    const vsMustang = simulateRace(ghostSetup(best, "mustang-gt", SLOW)).racers[1]?.finishTimeS;
    expect(vsMustang).toBe(best.timeS);
  });
});

describe("the server's check", () => {
  it("the same taps in the same car tie, which isn't a beat", () => {
    const best = ghost();
    expect(checkRun(best, "corvette-z06", GOOD)).toEqual({ timeS: best.timeS, beat: false, marginS: 0 });
  });

  it("a slower run misses by a negative margin; a quicker one beats it", () => {
    const best = ghost();
    const slow = checkRun(best, "corvette-z06", SLOW);
    expect(slow.beat).toBe(false);
    expect(slow.marginS).toBeLessThan(0);
    const quick = checkRun({ ...best, timeS: best.timeS + 0.5 }, "corvette-z06", GOOD); // their best was half a second slower
    expect(quick.beat).toBe(true);
    expect(quick.marginS).toBeCloseTo(0.5, 6);
  });
});

describe("what crosses the boundary", () => {
  it("rebuilds tap logs and keeps the sim's rules", () => {
    expect(parseTaps(GOOD)).toEqual(GOOD);
    expect(parseTaps([{ t: 1, type: "shift" }, { t: 0.5, type: "shift" }])).toBeNull(); // out of order
    expect(parseTaps([{ t: -0.2, type: "launch" }, { t: -0.1, type: "launch" }])).toBeNull(); // two launches
    expect(parseTaps([{ t: 1, type: "wheelie" }])).toBeNull();
    expect(parseTaps(Array.from({ length: BEST_TAPS_MAX + 1 }, (_, i) => ({ t: i, type: "shift" })))).toBeNull();
    expect(parseTaps("taps")).toBeNull();
  });

  it("a try: a known car, good taps, and a guest name that follows the name rules", () => {
    expect(parseBestRunRequest({ name: " Kay ", carId: "mustang-gt", taps: GOOD })).toEqual({ name: "Kay", carId: "mustang-gt", taps: GOOD });
    expect(parseBestRunRequest({ carId: "mustang-gt", taps: GOOD })).toEqual({ name: null, carId: "mustang-gt", taps: GOOD }); // signed in
    expect(parseBestRunRequest({ name: "Big Kay", carId: "mustang-gt", taps: GOOD })).toBeNull();
    expect(parseBestRunRequest({ name: "Kay", carId: "batmobile", taps: GOOD })).toBeNull();
    expect(parseBestRunRequest(null)).toBeNull();
  });

  it("the run to beat and the server's answer", () => {
    const best = ghost();
    expect(parseBestRun(JSON.parse(JSON.stringify(best)))).toEqual(best);
    expect(parseBestRun({ ...best, rank: "LEGEND" })).toBeNull();
    expect(parseBestRun({ ...best, taps: [{ t: 2, type: "launch" }] })).toBeNull();
    expect(parseBestRunResult({ id: "b1", timeS: 6.38, beat: true, marginS: 0.032 })).toEqual({ id: "b1", timeS: 6.38, beat: true, marginS: 0.032 });
    expect(parseBestRunResult({ id: "b1", timeS: null, beat: false, marginS: null })).toMatchObject({ timeS: null });
    expect(parseBestRunResult({ id: "b1", timeS: "fast", beat: true, marginS: 0 })).toBeNull();
  });

  it("the link is the name in lower case", () => {
    expect(bestPath("Havoc")).toBe("/bmr/havoc");
    expect(BEST_LINK_PATTERN.exec("/bmr/havoc")?.[1]).toBe("havoc");
    expect(BEST_LINK_PATTERN.exec("/b/havoc")).toBeNull();
  });
});

describe("FOR YOU tries", () => {
  const notice = (id: string, at: number, beat = true): BestNotice => ({
    id, fromId: beat ? "kay" : null, fromName: "Kay", carId: "mustang-gt", timeS: 6.38, marginS: beat ? 0.03 : -0.04, beat, at,
  });

  it("newest first, the newest 10, a week at most; the same run twice is one line", () => {
    let list: readonly BestNotice[] = [];
    for (let i = 0; i < NOTICE_LIMIT + 3; i++) list = addNotice(list, notice(`b${i}`, 1000 + i), 2000);
    expect(list).toHaveLength(NOTICE_LIMIT);
    expect(list[0]?.id).toBe(`b${NOTICE_LIMIT + 2}`);
    expect(addNotice(list, notice("b12", 1012), 2000)).toHaveLength(NOTICE_LIMIT);
    expect(liveNotices([notice("old", 0)], NOTICE_KEEP_MS)).toEqual([]);
  });

  it("the badge counts beats you haven't seen, never misses", () => {
    const list = [notice("a", 300), notice("b", 200, false), notice("c", 100)];
    expect(unseenBeats(list, 0)).toBe(2);
    expect(unseenBeats(list, 150)).toBe(1);
    expect(unseenBeats(list, 300)).toBe(0);
  });

  it("checks a notice field by field", () => {
    const n = notice("a", 300);
    expect(parseBestNotice(JSON.parse(JSON.stringify(n)))).toEqual(n);
    expect(parseBestNotice({ ...n, beat: "yes" })).toBeNull();
  });
  it("a run's accuracy: its shifts and launch, 0–100, the same every time", () => {
    const best = ghost();
    const a = runAccuracy(best);
    expect(a).not.toBeNull();
    expect(a!).toBeGreaterThanOrEqual(0);
    expect(a!).toBeLessThanOrEqual(100);
    expect(runAccuracy(best)).toBe(a);
    expect(runAccuracy({ ...best, carId: "no-such-car" })).toBeNull();
  });

describe("a crew driver's Beat My Run", () => {
  const crewBest = (): BestRun => ({ ...ghost(), taps: [], ai: "elite" });

  it("the ghost is their AI, so it shifts and finishes, and every try meets the same drive", () => {
    const t = aiGhostTimeS(crewBest());
    expect(t).not.toBeNull();
    expect(t!).toBeLessThan(MAX_RACE_S);
    expect(aiGhostTimeS(crewBest())).toBe(t); // seeded by the run
    expect(ghostSetup(crewBest(), crewBest().carId).racers[1]?.kind).toBe("ai");
  });

  it("a player's run is still a replay of their taps", () => {
    expect(aiGhostTimeS(ghost())).toBeNull();
    expect(ghostSetup(ghost(), ghost().carId).racers[1]?.kind).toBe("human");
  });

  it("the ai level survives the trip to the phone", () => {
    const sent = JSON.parse(JSON.stringify({ ...crewBest(), timeS: 6.5 }));
    expect(parseBestRun(sent)?.ai).toBe("elite");
    expect(parseBestRun({ ...sent, ai: "legend" })?.ai).toBe("legend");
    expect(parseBestRun({ ...sent, ai: "boss" })?.ai).toBeUndefined();
  });
});
});
