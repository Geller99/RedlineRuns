import { activeRoster } from "../cars/active";
import type { Tier } from "../cars/types";
import type { Currency } from "../accounts/api";
import { potFor } from "../live/money";
import type { RacerSetup } from "../live/protocol";
import { judge, liveSetup } from "../live/referee";
import type { Change, RaceRecord } from "../live/room";
import type { Rank } from "../ranks/ranks";
import type { Difficulty } from "../sim/difficulty";
import { FRESH_CONDITION } from "../sim/drivers";
import { COUNTDOWN_SECONDS } from "../sim/inputs";
import { MAX_RACE_S } from "../sim/race";
import { createRng } from "../sim/rng";
import { LIVE_DISTANCES_M } from "../live/settings";
import { OPEN_STAKES, openSettings, type OpenStake } from "./queues";

// The house crews: about 200 drivers who step in when no human turns up in 14 s, and race each other
// in cheap batches so the strip never sleeps. No "AI" label anywhere, just their crew's emblem beside the name.
// Each driver is a seeded AI racer in the sim, so phones, the server and replays all drive it the same way.
// Crew drivers never race in private matches or for real money.

// Eight crews of 25. These keys are the drivers' ids ("crew_" + key in lower case) from the first roster:
// the database rows and their race history hang off them, so they never change. The names people see
// are in CREW_HANDLES, in the same order.
const CREW_KEYS = {
  ONE_CHANCE: [
    "VIPER", "GHOST", "MIDNIGHT", "NOMAD", "RAVEN", "BANDIT", "COBRA", "DIESEL", "ECHO", "FURY", "GRIT", "HALO",
    "JINX", "KARMA", "LYNX", "MAKO", "NOVA", "ONYX", "PHANTOM", "QUASAR", "RIOT", "SABLE", "TORQUE", "UMBRA",
    "VANDAL"
  ],
  DEADLINE: [
    "WRAITH", "XENON", "YETI", "ZERO", "BLITZ", "CHROME", "DRIFT", "EMBER", "FLINT", "GAUGE", "JOLT", "KNOX", "MOJO",
    "NITRO", "PISTON", "QUIRK", "RUST", "SPARK", "TURBO", "VOLT", "WARP", "SHADE", "STATIC", "SIREN", "SLICK"
  ],
  REDEYE: [
    "SMOKE", "SNAKE", "SPECTRE", "STORM", "STRIKER", "SURGE", "TALON", "TANGO", "THORN", "THUNDER", "TITAN", "TOXIC",
    "TRACER", "TRIGGER", "VAPOR", "VENOM", "VERTIGO", "VORTEX", "WOLF", "ZEALOT", "ZODIAC", "ACID", "AXLE", "BOLT",
    "BRAKE"
  ],
  BURNING_RUBBER: [
    "CAMBER", "CARBON", "CLUTCH", "CRANK", "DAMPER", "FENDER", "GASKET", "GEARHEAD", "HEADER", "INTAKE", "KICKER",
    "LUGNUT", "MANIFOLD", "NEEDLE", "OCTANE", "PEDAL", "PITBOSS", "RADIAL", "ROTOR", "SHIFTER", "SPOILER", "STROKE",
    "TACH", "THROTTLE", "VALVE"
  ],
  MONEY_MOB: [
    "WHEELIE", "APEX", "BLAZE", "CINDER", "DUSK", "FLARE", "GLOW", "HAZE", "INFERNO", "LANTERN", "NEON", "NIGHTOWL",
    "ORBIT", "PRISM", "QUAKE", "RUMBLE", "SCORCH", "TEMPEST", "TWILIGHT", "ULTRAVIO", "ALLEY", "ASPHALT", "BRIDGE",
    "CANAL", "DOCKS"
  ],
  MONEY_SHIFTERS: [
    "FREEWAY", "GRID", "HARBOR", "JUNCTION", "KERB", "LOWLINE", "METRO", "OVERPASS", "PARKADE", "QUARRY", "RAMP",
    "SKYLINE", "TUNNEL", "UPTOWN", "VIADUCT", "WHARF", "YARD", "BADGER", "BISON", "CONDOR", "COYOTE", "DINGO",
    "FALCON", "FERRET", "GECKO"
  ],
  BEARS: [
    "HORNET", "HYENA", "IBEX", "JACKAL", "KESTREL", "MAMBA", "MANTIS", "MARLIN", "OCELOT", "OSPREY", "PANTHER",
    "PUMA", "SCORPION", "SHRIKE", "SPARROW", "STINGRAY", "TIGER", "WASP", "WEASEL", "ARGO", "BENTO", "CAIRO",
    "DELTA", "ENIGMA", "FIESTA"
  ],
  RC3: [
    "GAMBIT", "HUSTLE", "INDIGO", "JUNO", "KILO", "LIMA", "MAMBO", "NEXUS", "OMEGA", "PAPA", "QUEBEC", "ROMEO",
    "SIERRA", "UNIFORM", "VICTOR", "WHISKEY", "ZULU", "BOOMBOX", "CASSETTE", "DYNAMO", "FREQ", "GROOVE", "HYPE",
    "KNOCK", "LOOP"
  ],
} as const;

// What people see: handles like anyone would pick. Mostly plain names, some with numbers or lower case,
// hardly any underscores (a list full of them reads as generated).
const CREW_HANDLES: Readonly<Record<keyof typeof CREW_KEYS, readonly string[]>> = {
  ONE_CHANCE: [
    "Marcus", "Dre", "jaylen23", "Tasha", "kev44", "Rico", "NinaV", "bigmo", "Tyrell", "Ava", "DeShawn", "luism",
    "KJ3", "brooke9", "Omari", "Carter88", "Elijah", "Jazz", "MateoG", "tre5", "Kenji", "Rosa21", "Darnell", "VicT",
    "zay",
  ],
  DEADLINE: [
    "Priya", "Jordan3", "Malik", "sofiab", "Trey88", "camr", "Leon", "Imani", "dmitri", "Bri22", "Andre", "Jules",
    "Kofi", "Marisol", "ty1", "Gabe45", "Sasha", "jrod", "NadiaM", "Quinn", "Hector9", "lex99", "Amara", "WesT",
    "reggie",
  ],
  REDEYE: [
    "Tomas", "kayla", "jb77", "Zion", "Ivan", "Monique", "Deon5", "hana", "Rafael", "beck23", "Tariq", "Lena", "Cole",
    "Yusuf8", "miajay", "Darius", "domt", "Keisha", "Paulo", "Rook3", "Aaliyah", "Nico44", "trav", "Ingrid", "Booker",
  ],
  BURNING_RUBBER: [
    "Jamal", "ellie", "Chuy", "Marco9", "ShayD", "wes1987", "Kiara", "Javi", "Ozzie", "Tanya", "Rashad", "mikeyg",
    "Zara1", "Bennie", "Luca77", "Jade", "Raul", "NateO", "Sienna", "Emeka", "cruz5", "Dani", "Lamar2", "Ines",
    "Gus88",
  ],
  MONEY_MOB: [
    "kwame", "Riley7", "tiob", "Selena", "AndyK", "Marcy", "jojo23", "Haruto", "Bianca", "Rell", "Fatima", "BigLou",
    "Ezra", "Tasia", "Pablo", "Kyrie", "mona", "RJ44", "Soren", "Keke", "Diego", "Shonda", "Felix3", "Ayo", "Vince55",
  ],
  MONEY_SHIFTERS: [
    "Corey", "Lupe", "Hassan", "deedee", "Kai88", "Renata", "Smitty", "Ola7", "Brandon", "Ximena", "JaeK", "Petra",
    "Ronnie5", "Imran", "tiff", "Hugo", "MoAli", "Gianna", "Bo22", "Chidi", "Lacey", "Arturo", "Zeke1", "Noor",
    "Kaden",
  ],
  BEARS: [
    "Ramon", "Kelsey", "Tunde", "Vlad23", "Ari", "Destiny", "Rocco", "juju9", "Samir", "Effie", "Marcel", "Cece",
    "Hank77", "Yara", "Omar_T", "Lexi", "Bruno5", "Ngozi", "Ace44", "Talia", "Mikael", "Gio", "Kat12", "Ezekiel",
    "Dot",
  ],
  RC3: [
    "slyj", "Rina", "Freddy8", "Ama", "Teo", "Shaq", "viv99", "Joaquin", "Lola", "Dex", "Kemi22", "Ruben", "Cass",
    "Jalen", "Mika", "Tonio", "Sade7", "Wade", "Ifeoma", "lil_tay", "Stefan", "Coco88", "Rome", "Tamika", "Jett2",
  ],
};

export type CrewTag = keyof typeof CREW_KEYS;

// What each crew is called (the tag is what's saved: users.crew).
export const CREW_NAMES: Readonly<Record<CrewTag, string>> = {
  ONE_CHANCE: "One Chance",
  DEADLINE: "Deadline",
  REDEYE: "Red Eye",
  BURNING_RUBBER: "Burning Rubber",
  MONEY_MOB: "Money Mob",
  MONEY_SHIFTERS: "Money Shifters",
  BEARS: "Bears",
  RC3: "RC3",
};

// The Money Shifters are the house's best: always at the top of the scale, driving at "legend".
// They only turn up for WANTED drivers (see pickCrew), and they almost never lose.
export const BOSS_CREW: CrewTag = "MONEY_SHIFTERS";

export type CrewDriver = {
  readonly id: string;
  readonly name: string;
  readonly crew: CrewTag;
  readonly base: number; // skill level 0 (street) … 3 (underground), before the drift
  readonly swing: number; // how far the drift moves it, either way
  readonly periodDays: number; // one full drift up and back down
  readonly phase: number; // where in that drift they start (0 … 1)
  readonly mood: CrewMood; // how they take a rematch
};

// How a crew driver takes a rematch, so they don't all act like the same bot:
// once: offers one rematch, then moves on. quiet: never asks, but takes yours.
// decline: never asks and turns yours down. flake: offers, then leaves if you don't jump on it.
export type CrewMood = "once" | "quiet" | "decline" | "flake";

const moodOf = (u: number): CrewMood => (u < 0.35 ? "once" : u < 0.6 ? "quiet" : u < 0.8 ? "decline" : "flake");

// FNV-1a: a stable number from a string, scaled to 0 … 1. Every crew "personality" comes from its name.
const unit = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

export const CREW: readonly CrewDriver[] = (Object.keys(CREW_KEYS) as CrewTag[]).flatMap((crew) =>
  CREW_KEYS[crew].map((key, i) => {
    const id = `crew_${key.toLowerCase()}`;
    return {
      id,
      name: CREW_HANDLES[crew][i] ?? key,
      crew,
      // Strong by default: most sit at sport to underground, a few drift down to street on a cold week.
      base: crew === BOSS_CREW ? 3.4 : 0.5 + unit(`${key}:base`) * 2.3, // 0.5 … 2.8: every level has its drivers
      swing: crew === BOSS_CREW ? 0 : 0.25 + unit(`${key}:swing`) * 0.5, // the boss crew never has a cold week
      periodDays: 9 + Math.floor(unit(`${key}:period`) * 22),
      phase: unit(`${key}:phase`),
      mood: moodOf(unit(`${id}:mood`)),
    };
  }),
);

export const isCrewId = (id: string): boolean => id.startsWith("crew_");
export const crewById = (id: string): CrewDriver | undefined => CREW.find((d) => d.id === id);

// ── Skill ──

export const AI_LEVELS: readonly Difficulty[] = ["street", "sport", "elite", "underground"];
const DAY_MS = 86_400_000;

// Skill today: the base plus a slow wave, so a driver gets hot for a week or two, then cools off.
export const crewSkill = (d: CrewDriver, now: number): number =>
  d.base + d.swing * Math.sin(2 * Math.PI * (now / DAY_MS / d.periodDays + d.phase));

// The sim's AI level they drive at right now. The boss crew is always at legend.
export const crewLevel = (d: CrewDriver, now: number): Difficulty =>
  d.crew === BOSS_CREW ? "legend" : AI_LEVELS[Math.min(3, Math.max(0, Math.round(crewSkill(d, now))))] ?? "sport";

// Their favourite car in a tier: always the same one.
export const crewCar = (d: CrewDriver, tier: Tier): string => {
  const cars = activeRoster.filter((c) => c.tier === tier).map((c) => c.id).sort();
  return cars[Math.floor(unit(`${d.id}:${tier}`) * cars.length)] ?? cars[0] ?? "";
};

// Where each rank's opponent should sit on the skill scale (0 street … 3 underground): a rookie meets street and
// sport drivers, KINGPIN mostly sport and elite, WANTED elite with some underground. Good drivers, but beatable:
// a clean run wins. The Money Shifters sit above all of it and only meet WANTED when nobody nearer is free.
const RANK_TARGET: Readonly<Record<Rank, number>> = { ROOKIE: 0.8, HOTSHOT: 1.2, KINGPIN: 1.6, OUTLAW: 2.0, WANTED: 2.4 };
const NEAR = 0.6;

// A crew driver for you from the free ones: near your rank if any are, otherwise anyone. roll: 0 … 1.
export const pickCrew = (pool: readonly CrewDriver[], rank: Rank, now: number, roll: number): CrewDriver | null => {
  const open = rank === "WANTED" ? pool : pool.filter((d) => d.crew !== BOSS_CREW); // the boss crew only meets WANTED
  const near = open.filter((d) => Math.abs(crewSkill(d, now) - RANK_TARGET[rank]) <= NEAR);
  const from = near.length > 0 ? near : open;
  return from[Math.min(from.length - 1, Math.floor(roll * from.length))] ?? null;
};

// ── After a race ──

const between = (seed: string, minMs: number, maxMs: number): number => minMs + Math.floor(unit(seed) * (maxMs - minMs));

// What a crew driver does when a race ends: offer a rematch at offerAt, leave at leaveAt (null: they don't).
// races: how many they've run in this room, this one included. Broke: they just go.
export type CrewPlan = { readonly offerAt: number | null; readonly leaveAt: number | null };
export const crewAfterRace = (mood: CrewMood, races: number, canPay: boolean, seed: string, now: number): CrewPlan => {
  if (!canPay) return { offerAt: null, leaveAt: now + between(`${seed}:broke`, 3000, 7000) };
  switch (mood) {
    case "once":
      return races <= 1
        ? { offerAt: now + between(`${seed}:offer`, 2000, 6000), leaveAt: null }
        : { offerAt: null, leaveAt: now + between(`${seed}:leave`, 4000, 10_000) };
    case "flake": {
      const offerAt = now + between(`${seed}:offer`, 1500, 4500);
      return { offerAt, leaveAt: offerAt + between(`${seed}:leave`, 5000, 9000) };
    }
    case "quiet":
    case "decline":
      return { offerAt: null, leaveAt: null }; // they wait for you; the room's 90 s still apply
  }
};

// You asked for a rematch first. Taking it: offerAt; turning it down: leaveAt. A plan already set stands.
export const crewOnAsk = (mood: CrewMood, plan: CrewPlan, seed: string, now: number): CrewPlan => {
  if (plan.leaveAt !== null) return plan.offerAt === null ? plan : { ...plan, offerAt: Math.min(plan.offerAt, now + between(`${seed}:take`, 800, 2200)) };
  if (mood === "decline") return { offerAt: null, leaveAt: now + between(`${seed}:no`, 1500, 4000) };
  return { offerAt: now + between(`${seed}:take`, 800, 2200), leaveAt: null }; // a beat, like a person reading it
};

// How long a crew driver takes to tap READY in the lobby: 1.5 … 4 s, like a person who came to race.
export const crewReadyDelayMs = (seed: string): number => 1500 + Math.floor(unit(`${seed}:ready`) * 2500);

// ── Crew-vs-crew batches (the cron, every 5 minutes) ──

export const CREW_TOPUP = 100; // a broke crew driver gets this, once a day
export const CREW_BROKE_BELOW = Math.min(...OPEN_STAKES); // can't afford the cheapest open race
const CREW_CURRENCY: Currency = "CR";

// Races per 5-minute batch: 2 when the strip is quiet (mid-morning UTC), up to 8 at the US evening peak.
export const crewRacesFor = (now: number): number => {
  const hour = new Date(now).getUTCHours();
  const busy = (1 + Math.cos((2 * Math.PI * (hour - 2)) / 24)) / 2; // 1 at 02:00 UTC, 0 at 14:00 UTC
  return 2 + Math.round(6 * busy);
};

// finishM: crews race every live distance (⅛, ¼ and ½ mile), so each RANKINGS distance has a field.
export type CrewMatch = { readonly a: CrewDriver; readonly b: CrewDriver; readonly tier: Tier; readonly stake: OpenStake; readonly finishM: number };

const TIERS: readonly Tier[] = ["street", "sport", "elite", "kami"]; // crews hold every rank: Kami is open to them

// Pairs for one batch, from drivers who can afford the cheapest stake. Each driver races once per batch.
// 100 CR only when both can afford it (and a coin says so). Seeded: the same seed gives the same pairs.
export const crewMatches = (
  pool: readonly { readonly driver: CrewDriver; readonly credits: number }[], count: number, seed: string,
): CrewMatch[] => {
  const rng = createRng(seed);
  const left = pool.filter((p) => p.credits >= CREW_BROKE_BELOW);
  const take = () => left.splice(Math.floor(rng() * left.length), 1)[0];
  const out: CrewMatch[] = [];
  while (out.length < count && left.length >= 2) {
    const a = take();
    const b = take();
    if (!a || !b) break;
    const rich = a.credits >= 100 && b.credits >= 100;
    const tier = TIERS[Math.floor(rng() * TIERS.length)] ?? "sport";
    const stake = rich && rng() < 0.5 ? 100 : 50;
    const finishM = LIVE_DISTANCES_M[Math.floor(rng() * LIVE_DISTANCES_M.length)] ?? 402.336;
    out.push({ a: a.driver, b: b.driver, tier, stake, finishM });
  }
  return out;
};

// One crew-vs-crew race, run start to finish right here, as the rows a live race saves:
// the race with both entries, the two stakes, and the pot (or both stakes back if nobody finished).
export const crewRace = (m: CrewMatch, id: string, startAt: number): { readonly record: RaceRecord; readonly changes: Change[] } => {
  const settings = { ...openSettings(m.tier, m.stake), finishM: m.finishM };
  const drivers = [m.a, m.b];
  const racers: RacerSetup[] = drivers.map((d) => ({ carId: crewCar(d, m.tier), condition: FRESH_CONDITION, ai: crewLevel(d, startAt) }));
  const outcome = judge(liveSetup(id, settings, racers, [[], []]), MAX_RACE_S + 1); // past the limit: always decided
  if (!outcome) throw new Error("A finished crew race always has an outcome");
  const finish = Math.min(...outcome.timesS.map((t) => t ?? MAX_RACE_S));
  const record: RaceRecord = {
    id, roomCode: "CREW", round: 1, seed: id, settings, currency: CREW_CURRENCY,
    startAt, endedAt: startAt + Math.round((COUNTDOWN_SECONDS + finish) * 1000),
    winner: outcome.winner, forfeit: false, marginM: outcome.marginM,
    entries: drivers.map((d, seat) => ({
      playerId: d.id,
      carId: racers[seat]?.carId ?? "",
      condition: FRESH_CONDITION,
      timeS: outcome.timesS[seat] ?? null,
      won: outcome.winner === seat,
      taps: [],
      ai: racers[seat]?.ai ?? null,
      vsCrew: true,
    })),
  };
  const counts = outcome.winner !== null;
  const changes: Change[] = drivers.flatMap((d, seat): Change[] => {
    const paid = !counts ? m.stake : outcome.winner === seat ? potFor(m.stake) : 0;
    return [
      { playerId: d.id, credits: -m.stake, reason: "stake", ref: id },
      ...(paid > 0 ? [{ playerId: d.id, credits: paid, reason: counts ? "pot" : "refund", ref: id } satisfies Change] : []),
    ];
  });
  return { record, changes };
};
