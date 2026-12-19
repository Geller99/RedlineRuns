import {
  DAILY_DIFFICULTY,
  DAILY_DISTANCE_M,
  FRESH_CONDITION,
  createAiDriver,
  createHumanDriver,
  roster,
  activeRoster,
  type CarProfile,
  type Condition,
  type DailyMatchup,
  type Difficulty,
  type Format,
  type RaceSetup,
  type Tier,
} from "@redline/shared";

// What the player picks in the pit. A race is built from this.
export type RaceConfig = {
  readonly carId: string;
  readonly difficulty: Difficulty;
  readonly distanceM: number;
  readonly format: Format;
  readonly entry: number; // credits; only used for paid formats
};

export const DISTANCES = [
  { label: "⅛ mile", meters: 201.168 },
  { label: "¼ mile", meters: 402.336 },
  { label: "½ mile", meters: 804.672 },
] as const;

export const DIFFICULTY_OPTIONS: readonly { readonly value: Difficulty; readonly label: string }[] = [
  { value: "street", label: "Street" },
  { value: "sport", label: "Sport" },
  { value: "elite", label: "Elite" },
  { value: "underground", label: "Underground" },
];

export const FORMAT_LABELS: Record<Format, string> = {
  practice: "Practice",
  bestOf1: "Best of 1",
  bestOf3: "Best of 3",
};

export const TIER_LABELS: Record<Tier, string> = {
  street: "TIER 1 · STREET",
  sport: "TIER 2 · SPORT",
  elite: "TIER 3 · ELITE",
  kami: "TIER 4 · KAMI",
};

const firstCar = roster[0]!; // the roster test guarantees it isn't empty

export const DEFAULT_CONFIG: RaceConfig = {
  carId: firstCar.id,
  difficulty: "sport",
  distanceM: 402.336,
  format: "practice",
  entry: 50,
};

export const carById = (id: string): CarProfile => roster.find((c) => c.id === id) ?? firstCar;

// Like V19: a random car from your tier, never your own.
const pickRival = (car: CarProfile): CarProfile => {
  const pool = activeRoster.filter((c) => c.tier === car.tier && c.id !== car.id);
  return pool[Math.floor(Math.random() * pool.length)] ?? car;
};

// A fresh seed for every race. Not crypto.randomUUID: phones on LAN http aren't a secure context.
const newSeed = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2);

// Both racers on the line. Every kind of race is built through here.
const buildSetup = (
  seed: string, finishM: number, car: CarProfile, rival: CarProfile, difficulty: Difficulty, condition: Condition,
): RaceSetup => ({
  seed,
  finishM,
  racers: [
    { kind: "human", driver: createHumanDriver(car, difficulty, condition), inputs: [] },
    { kind: "ai", driver: createAiDriver(rival, difficulty), difficulty },
  ],
});

// Your car races in the condition your garage says it's in. Pass rivalCarId to keep the same rival.
export const createRace = (config: RaceConfig, condition: Condition, rivalCarId?: string): RaceSetup => {
  const car = carById(config.carId);
  const rival = rivalCarId ? carById(rivalCarId) : pickRival(car);
  return buildSetup(newSeed(), config.distanceM, car, rival, config.difficulty, condition);
};

// Today's cars, today's seed, a fresh car: the same race for everyone.
export const createDailyRace = (matchup: DailyMatchup): RaceSetup =>
  buildSetup(
    matchup.seed, DAILY_DISTANCE_M, carById(matchup.carId), carById(matchup.rivalCarId), DAILY_DIFFICULTY, FRESH_CONDITION,
  );

// The daily as a config, so best times file it under its own car, distance and difficulty.
export const dailyConfig = (matchup: DailyMatchup): RaceConfig => ({
  carId: matchup.carId,
  difficulty: DAILY_DIFFICULTY,
  distanceM: DAILY_DISTANCE_M,
  format: "practice",
  entry: 0,
});

export const rivalIdOf = (setup: RaceSetup): string | undefined => setup.racers[1]?.driver.car.id;