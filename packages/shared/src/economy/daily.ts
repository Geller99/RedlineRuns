import { activeRoster } from "../cars/active";
import type { Difficulty } from "../sim/difficulty";
import { createRng } from "../sim/rng";

// One race a day, the same for everyone: same cars, same seed, same AI.
export const DAILY_DISTANCE_M = 402.336;
export const DAILY_DIFFICULTY: Difficulty = "sport";

export type DailyMatchup = {
  readonly day: string; // "2026-12-16", UTC
  readonly carId: string;
  readonly rivalCarId: string;
  readonly seed: string; // the race seed, so the AI drives the same for every player
};

// UTC, so the day flips at the same moment for everyone.
export const dayKey = (now: Date): string => now.toISOString().slice(0, 10);

// The stock elite cars: boosted versions are rank-locked in live, so they stay out of the daily.
const ELITE = activeRoster.filter((car) => car.tier === "elite" && !car.unlock);

// roll is 0..1 from the seeded RNG.
const pick = <T>(items: readonly T[], roll: number): T => {
  const item = items[Math.floor(roll * items.length)];
  if (item === undefined) throw new Error("pick: empty list");
  return item;
};

export const dailyMatchup = (day: string): DailyMatchup => {
  const seed = `daily-${day}`;
  const rng = createRng(seed);
  const car = pick(ELITE, rng());
  const rival = pick(ELITE.filter((c) => c.id !== car.id), rng());
  return { day, carId: car.id, rivalCarId: rival.id, seed };
};

// V19: the average of every shift score plus the launch score.
export const dailyAccuracy = (shiftScores: readonly number[], launchScore: number): number =>
  (shiftScores.reduce((total, s) => total + s, 0) + launchScore) / (shiftScores.length + 1);

// V19's reward ladder. Only a clean win gets the top prize.
export const dailyReward = (accuracy: number, won: boolean): number =>
  accuracy >= 90 && won ? 150 : accuracy >= 75 ? 100 : accuracy >= 50 ? 50 : 20;