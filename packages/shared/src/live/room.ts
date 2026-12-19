import { activeRoster } from "../cars/active";
import { roster } from "../cars/roster";
import { canDrive, higherRank } from "../cars/unlocks";
import type { Currency } from "../accounts/api";
import type { Tier } from "../cars/types";
import { applyWear, canRace, conditionOf, repair as repairCar, type Garage, type Service, type Wear } from "../economy/garage";
import { crewAfterRace, crewOnAsk, crewReadyDelayMs, type CrewMood } from "../open/crew";
import { OPEN_JOIN_MS } from "../open/queues";
import { RANK_WINDOW, rankStanding, type Rank, type RankRace } from "../ranks/ranks";
import type { Difficulty } from "../sim/difficulty";
import { FRESH_CONDITION, type Condition } from "../sim/drivers";
import { COUNTDOWN_SECONDS, isValidLog, type RaceInput } from "../sim/inputs";
import { MAX_RACE_S } from "../sim/race";
import { crewLossRefund, leavePenaltyFor, potFor, refillIfBroke, type LedgerReason } from "./money";
import { acceptTap, addLagSample, judge, liveSetup, raceTimeAt, standingsAt } from "./referee";
import type { ClientMessage, CloseReason, ErrorCode, RacerSetup, RankChange, RoomNotice, RoomPhase, RoomSettings, RoomView, ServerMessage } from "./protocol";

// The rules of a live room, as pure functions: (room, event, now) → new room + messages to send + money to save.
// No sockets, no database, no clock. The Durable Object does those and calls this, so every rule is testable.

export const LOBBY_MS = 10_000; // ready timer: the race starts when it runs out, or sooner if both are ready
export const START_LEAD_MS = 1_500; // the start message goes out this long before the countdown, so it arrives first
export const WAITING_MS = 90_000; // a room closes after 90 s: one driver and nobody joins, or a result and no rematch (time to pit)
export const QUIT_MS = 3_000; // racing: this long without a heartbeat (they come 10×/s) and you've quit
const ROOM_CURRENCY: Currency = "CR"; // every live room plays for CR, for now

// Who's in the room:
// · Racing: your socket closes, you tap LEAVE, or 3 s without a heartbeat → you quit. You forfeit on the spot.
// · Lobby: gone when the 10 s timer ends → you left (half your stake to the other driver).
// · Result: gone → you left.
// · Waiting: the host's room stays open while they're away (sharing the link), until its 90 s are up.
//
// Open rooms (open matchmaking): anyone leaving closes the room for both, a room nobody joins closes after 20 s,
// and the tier never moves. A crew seat has no socket: it never quits, readies 1.5–4 s into the lobby,
// always offers a rematch it can afford, and its car takes no wear.
//
// The pit lane (waiting or result): repairs any time; one car change per pit stop (carLocked until the next race).
// The host's car from another tier moves the room to that tier, and the guest's car moves with it.
// Any car change or repair clears both rematch offers: nobody races a car they didn't see.

// ── State ──

export type LivePlayer = {
  readonly playerId: string;
  readonly name: string;
  readonly carId: string;
  readonly credits: number; // snapshot loaded at join; the database applies changes as deltas
  readonly garage: Garage; // same
  readonly ready: boolean;
  readonly rematch: boolean;
  readonly carLocked: boolean; // changed car in this pit stop: locked until the next race (or a new opponent)
  readonly goneSince: number | null; // null: connected. Otherwise when their socket closed.
  readonly lastSeen: number; // their last message: racing, 3 s past this means they quit
  readonly rankRaces: readonly RankRace[]; // their last 20 counted races, oldest first: loaded at join, grows after each race
  readonly peak: Rank; // the best rank they've ever reached: it opens Kami cars, and only goes up
  readonly lagMs: readonly number[]; // the server's last few round trips to this phone (probe → echo)
  readonly crew: CrewSeat | null; // a house crew driver, driven by the sim's AI; null for a person
};

// A crew driver's seat: who they ride with, how well they drive today, and when they'll tap READY.
export type CrewSeat = {
  readonly tag: string; // "ONE_CHANCE"
  readonly level: Difficulty; // the AI level this race runs at
  readonly readyAt: number | null; // set when the lobby opens
  readonly mood: CrewMood; // how they take a rematch (see crew.ts)
  readonly races: number; // races run in this room
  readonly offerAt: number | null; // after a race: when they tap REMATCH (or take yours)
  readonly leaveAt: number | null; // after a race: when they walk
};

export type LiveRace = {
  readonly id: string; // room code + start time: unique, even after the code is reused
  readonly seed: string; // humans don't use randomness, but the sim wants one
  readonly startAt: number; // server time (ms) the countdown begins
  readonly playerIds: readonly string[]; // seat order for this race
  readonly racers: readonly RacerSetup[];
  readonly logs: readonly (readonly RaceInput[])[]; // every accepted tap, per seat: the referee replays these
};

export type Room = {
  readonly code: string;
  readonly settings: RoomSettings;
  readonly phase: RoomPhase;
  readonly hostId: string | null; // the room's first player. If the host leaves, the room closes.
  readonly players: readonly LivePlayer[];
  readonly startsAt: number | null; // lobby deadline
  readonly expiresAt: number | null; // closing time: waiting for a driver, or a result waiting on a rematch
  readonly round: number; // races run in this room
  readonly race: LiveRace | null;
};

// ── Events in, effects out ──

// What the Durable Object loads from the database before letting someone in.
export type Joining = {
  readonly playerId: string;
  readonly name: string;
  readonly carId: string;
  readonly credits: number;
  readonly garage: Garage;
  readonly rankRaces: readonly RankRace[]; // their last 20 counted live races, oldest first
  readonly peak?: Rank; // their best rank ever from the database (missing: ROOKIE); their rank now counts too
  readonly crew?: CrewSeat | null; // set by the Matchmaker when it seats a crew driver
};

// The referee's verdict, by seat in race.playerIds.
export type RaceOutcome = {
  readonly winner: number | null;
  readonly timesS: readonly (number | null)[];
  readonly marginM: number;
  readonly wear: readonly Wear[];
};

export type RoomEvent =
  | { readonly kind: "join"; readonly joining: Joining }
  | { readonly kind: "message"; readonly playerId: string; readonly msg: ClientMessage }
  | { readonly kind: "disconnect"; readonly playerId: string } // the socket dropped (not a LEAVE tap)
  | { readonly kind: "tick" } // the room's alarm went off
  | { readonly kind: "raceOver"; readonly outcome: RaceOutcome };

export type Outgoing = { readonly to: string; readonly msg: ServerMessage }; // to: playerId

// Money and wear for the database, as changes (+90 CR, −2% engine), never totals.
// Deltas stay correct even if something else (the repair shop) changed the row meanwhile.
// A repair is wear below zero: −30 tires puts 30% back.
// credits 0 with wear: only the car changed (no ledger row). reason and ref become the ledger row's.
export type Change = {
  readonly playerId: string;
  readonly credits: number;
  readonly reason: LedgerReason;
  readonly ref: string; // what caused it: the race id (stake, pot, refund) or the room code
  readonly wear?: { readonly carId: string; readonly wear: Wear };
};

// One driver in a finished race, as it's saved.
export type RaceEntry = {
  readonly playerId: string;
  readonly carId: string;
  readonly condition: Condition; // the car at the start
  readonly timeS: number | null; // null: didn't finish (or forfeited)
  readonly won: boolean;
  readonly taps: readonly RaceInput[]; // every accepted tap: with the seed, enough to replay the race exactly
  readonly ai: Difficulty | null; // a crew seat: the AI level it drove at (replays need it); null for a person
  readonly vsCrew: boolean; // the other car was a crew driver (moves the rank bar half as far on a loss)
};

// A finished race, saved in the same batch as the money it moved.
export type RaceRecord = {
  readonly id: string;
  readonly roomCode: string;
  readonly round: number;
  readonly seed: string;
  readonly settings: RoomSettings;
  readonly currency: Currency;
  readonly startAt: number; // server ms the countdown began
  readonly endedAt: number;
  readonly winner: number | null; // seat; null: nobody won, stakes went back (doesn't count for rank)
  readonly forfeit: boolean;
  readonly marginM: number;
  readonly entries: readonly RaceEntry[]; // by seat
};

export type Step = {
  readonly room: Room | null; // null: the room is over, delete it
  readonly out: readonly Outgoing[];
  readonly changes: readonly Change[];
  readonly records: readonly RaceRecord[]; // races finished in this step (0 or 1)
};

// ── Helpers ──

const carById = (id: string) => roster.find((car) => car.id === id);
const conditionNow = (p: LivePlayer) => conditionOf(p.garage, p.carId);
const isHere = (p: LivePlayer): boolean => p.goneSince === null;
const isPerson = (p: LivePlayer): boolean => p.crew === null;

// Compile-time proof a switch covered every case: if a case is missing, `value` isn't `never` and TS errors.
const assertNever = (value: never): never => {
  throw new Error(`Unhandled: ${JSON.stringify(value)}`);
};

export const createRoom = (code: string, settings: RoomSettings, now: number): Room => ({
  code, settings, phase: "waiting", hostId: null, players: [], startsAt: null,
  expiresAt: now + (settings.open ? OPEN_JOIN_MS : WAITING_MS), round: 0, race: null,
});

// The room as one player sees it.
const viewFor = (room: Room, me: LivePlayer, you: number): RoomView => ({
  code: room.code,
  settings: room.settings,
  phase: room.phase,
  players: room.players.map((p) => ({
    name: p.name, carId: p.carId, condition: conditionNow(p), ready: p.ready, connected: isHere(p), rematch: p.rematch, carLocked: p.carLocked,
    crew: p.crew?.tag ?? null,
  })),
  you,
  credits: me.credits,
  pot: potFor(room.settings.stake),
  startsAt: room.startsAt,
  expiresAt: room.expiresAt,
});

// A fresh room view for everyone still connected (a crew seat has no screen to send it to).
const roomUpdates = (room: Room): Outgoing[] =>
  room.players.flatMap((p, i) => (isHere(p) && isPerson(p) ? [{ to: p.playerId, msg: { type: "room", room: viewFor(room, p, i) } }] : []));

// The room changed: send it, plus anything extra.
const changed = (room: Room, extra: readonly Outgoing[] = [], changes: readonly Change[] = []): Step =>
  ({ room, out: [...extra, ...roomUpdates(room)], changes, records: [] });

const fail = (room: Room, to: string, code: ErrorCode): Step =>
  ({ room, out: [{ to, msg: { type: "error", code } }], changes: [], records: [] });

const nothing = (room: Room): Step => ({ room, out: [], changes: [], records: [] });

// Just these messages, the room unchanged (relays, pongs, probes).
const only = (room: Room, out: readonly Outgoing[]): Step => ({ room, out, changes: [], records: [] });

// Two steps in a row as one: the second step's room, everyone's messages, changes and records.
const merge = (a: Step, b: Step): Step => ({
  room: b.room, out: [...a.out, ...b.out], changes: [...a.changes, ...b.changes], records: [...a.records, ...b.records],
});

// The server timing a phone's ping: it echoes `at` straight back (see referee.ts).
const probe = (to: string, now: number): Outgoing => ({ to, msg: { type: "probe", at: now } });

const update = (room: Room, playerId: string, patch: Partial<LivePlayer>): Room => ({
  ...room,
  players: room.players.map((p) => (p.playerId === playerId ? { ...p, ...patch } : p)),
});

const closedTo = (players: readonly LivePlayer[], reason: CloseReason): Outgoing[] =>
  players.filter(isHere).map((p) => ({ to: p.playerId, msg: { type: "closed", reason } }));

// Back to waiting for a friend, with whoever's left. The room closes in 90 s unless someone joins.
// A new opponent means a fresh pit stop: the car unlocks.
const waitingAgain = (room: Room, players: readonly LivePlayer[], now: number): Room => ({
  ...room, phase: "waiting", startsAt: null, expiresAt: now + WAITING_MS,
  players: players.map((p) => ({ ...p, ready: false, rematch: false, carLocked: false })),
});

// Everyone un-ready, every rematch offer withdrawn: something about the matchup changed.
// A crew driver's offer stands: it's happy to race whatever you bring.
const clearOffers = (players: readonly LivePlayer[]): LivePlayer[] => players.map((p) => ({ ...p, ready: false, rematch: p.crew !== null && p.rematch }));

// A crew driver hears your rematch: takes it after a beat, or turns it down and walks (crew.ts decides which).
const crewHearsAsk = (room: Room, now: number): Room => ({
  ...room,
  players: room.players.map((p) => {
    if (!p.crew || p.rematch) return p;
    const plan = crewOnAsk(p.crew.mood, p.crew, `${room.code}-${room.round}-${p.playerId}`, now);
    return { ...p, crew: { ...p.crew, offerAt: plan.offerAt, leaveAt: plan.leaveAt } };
  }),
});

// The tier moved: a car from it for this player. The first one A to Z they've unlocked and that isn't broken.
// Empty: nothing in that tier is open to them yet.
const firstCarOf = (tier: Tier, garage: Garage, peak: Rank): string => {
  const cars = activeRoster.filter((c) => c.tier === tier && canDrive(c, peak)).sort((a, b) => a.displayName.localeCompare(b.displayName));
  return (cars.find((c) => canRace(conditionOf(garage, c.id))) ?? cars[0])?.id ?? "";
};

// A notice for everyone still connected, built per player (byYou, yourCarId differ).
const noticeAll = (players: readonly LivePlayer[], build: (p: LivePlayer) => RoomNotice): Outgoing[] =>
  players.filter(isHere).map((p) => ({ to: p.playerId, msg: { type: "notice", notice: build(p) } }));

// A car this player may race here: exists, right tier, unlocked, not broken. Null when it's fine.
const carProblem = (room: Room, carId: string, garage: Garage, peak: Rank): ErrorCode | null => {
  const car = carById(carId);
  if (!car) return "bad_message";
  if (car.tier !== room.settings.tier) return "wrong_tier";
  if (!canDrive(car, peak)) return "rank_locked";
  return canRace(conditionOf(garage, carId)) ? null : "car_broken";
};

// ── The race ──

// Takes both stakes and sends the start. Runs when both are ready, when the lobby timer runs out,
// or straight from the result when both tap REMATCH (same cars, no lobby).
const startRace = (room: Room, now: number): Step => {
  const { stake } = room.settings;
  const round = room.round + 1;
  // lastSeen from the countdown's start: heartbeats begin as soon as each phone gets the start message
  // A race ends the pit stop: everyone's car unlocks for the next one.
  const players = room.players.map((p) => ({ ...p, credits: p.credits - stake, ready: false, rematch: false, carLocked: false, lastSeen: now + START_LEAD_MS }));
  const startAt = now + START_LEAD_MS;
  const race: LiveRace = {
    id: `${room.code}-${startAt}`,
    seed: `${room.code}-${round}`,
    startAt,
    playerIds: players.map((p) => p.playerId),
    // A crew seat races a fresh car, driven by the AI at today's level.
    racers: players.map((p) => (p.crew ? { carId: p.carId, condition: FRESH_CONDITION, ai: p.crew.level } : { carId: p.carId, condition: conditionNow(p) })),
    logs: players.map(() => []),
  };
  const next: Room = { ...room, phase: "racing", players, startsAt: null, expiresAt: null, round, race };
  // The start, plus a fresh ping check: the network right before a race is the one that counts.
  const starts = players.filter(isHere).flatMap((p): Outgoing[] => [
    { to: p.playerId, msg: { type: "start", seed: race.seed, startAt: race.startAt, racers: race.racers } },
    probe(p.playerId, now),
  ]);
  return changed(next, starts, players.map((p) => ({ playerId: p.playerId, credits: -stake, reason: "stake", ref: race.id })));
};

// A driver who's gone when the race is decided (left, or dropped and never came back) forfeits:
// no finish time, no pay. The one still here wins the pot. Both gone: nobody wins, stakes go back.
const withForfeits = (room: Room, race: LiveRace, outcome: RaceOutcome): RaceOutcome & { readonly forfeit: boolean } => {
  const here = race.playerIds.map((id) => room.players.some((p) => p.playerId === id && isHere(p)));
  if (here.every(Boolean)) return { ...outcome, forfeit: false };
  const present = here.flatMap((h, seat) => (h ? [seat] : []));
  const winner = present.length === 1 ? (present[0] ?? null) : null;
  return {
    ...outcome,
    winner,
    timesS: outcome.timesS.map((t, seat) => (here[seat] ? t : null)),
    marginM: winner !== null && winner === outcome.winner ? outcome.marginM : 0, // a forfeit win has no margin
    forfeit: true,
  };
};

// The referee's verdict: pay the pot (or refund a no-finish), apply wear, refill anyone broke.
// Anyone gone by now forfeits, then leaves right away: no seat held after a race.
// The result then stands for 90 s: a rematch from both starts the next race, otherwise the room closes.
const settle = (room: Room, raw: RaceOutcome, now: number): Step => {
  const { race } = room;
  if (room.phase !== "racing" || !race) return nothing(room);
  const outcome = withForfeits(room, race, raw);
  const { stake } = room.settings;
  const out: Outgoing[] = [];
  const changes: Change[] = [];

  const counts = outcome.winner !== null; // nobody won: stakes back, and it doesn't count for rank
  // Seat by seat: was the other car a crew driver?
  const vsCrew = race.playerIds.map((_, seat) =>
    room.players.some((p) => p.crew !== null && race.playerIds.indexOf(p.playerId) !== seat && race.playerIds.includes(p.playerId)));
  const players = room.players.map((p) => {
    const seat = race.playerIds.indexOf(p.playerId);
    const racer = race.racers[seat];
    const wear = outcome.wear[seat];
    if (!racer || !wear) return p; // not in this race (can't happen, but TS asks)
    const won = outcome.winner === seat;
    const lostToCrew = counts && !won && isPerson(p) && (vsCrew[seat] ?? false);
    // The pot to the winner, stakes back if nobody won, and half back for a person beaten by a crew driver.
    const paid = !counts ? stake : won ? potFor(stake) : lostToCrew ? crewLossRefund(stake) : 0;
    const credits = refillIfBroke(p.credits + paid);
    // The race's money and wear (a crew car takes none), then a refill as its own row if they went broke.
    const reason: LedgerReason = counts && !lostToCrew ? "pot" : "refund";
    changes.push({ playerId: p.playerId, credits: paid, reason, ref: race.id, ...(isPerson(p) && { wear: { carId: racer.carId, wear } }) });
    if (credits !== p.credits + paid) changes.push({ playerId: p.playerId, credits: credits - p.credits - paid, reason: "refill", ref: room.code });
    // Rank: this race joins their last 20. A loss to a crew driver moves the bar half as far.
    const rankRaces = counts ? [...p.rankRaces, { won, vsCrew: vsCrew[seat] ?? false }].slice(-RANK_WINDOW) : p.rankRaces;
    const rank: RankChange = { before: rankStanding(p.rankRaces), after: rankStanding(rankRaces) };
    if (isHere(p) && isPerson(p)) {
      const result = { winner: outcome.winner, timesS: outcome.timesS, marginM: outcome.marginM, forfeit: outcome.forfeit, paid, credits, rank };
      out.push({ to: p.playerId, msg: { type: "result", result } });
    }
    if (p.crew) {
      // Each crew driver plays the result its own way: offers once, never asks, turns you down, or flakes.
      const races = p.crew.races + 1;
      const plan = crewAfterRace(p.crew.mood, races, credits >= stake, `${room.code}-${room.round}-${p.playerId}`, now);
      return { ...p, credits, rankRaces, rematch: false, crew: { ...p.crew, races, ...plan } };
    }
    // A new best rank is theirs for good (Kami cars open with it).
    return { ...p, credits, rankRaces, peak: higherRank(p.peak, rank.after.rank), garage: applyWear(p.garage, racer.carId, wear) };
  });

  // Saved with the money: the seed and every accepted tap are enough to replay this race exactly.
  const record: RaceRecord = {
    id: race.id, roomCode: room.code, round: room.round, seed: race.seed, settings: room.settings, currency: ROOM_CURRENCY,
    startAt: race.startAt, endedAt: now, winner: outcome.winner, forfeit: outcome.forfeit, marginM: outcome.marginM,
    entries: race.playerIds.map((playerId, seat) => ({
      playerId,
      carId: race.racers[seat]?.carId ?? "",
      condition: race.racers[seat]?.condition ?? { engineHealth: 100, tireHealth: 100 },
      timeS: outcome.timesS[seat] ?? null,
      won: outcome.winner === seat,
      taps: race.logs[seat] ?? [],
      ai: race.racers[seat]?.ai ?? null,
      vsCrew: vsCrew[seat] ?? false,
    })),
  };

  const settled = { ...changed({ ...room, phase: "result", expiresAt: now + WAITING_MS, players }, out, changes), records: [record] };
  const gone = players.filter((p) => !isHere(p));
  return gone.length > 0 && settled.room ? merge(settled, leaveAll(settled.room, gone, now)) : settled;
};

// ── Leaving ──

// Someone is out of the room for good. Tell whoever's left. If it was the host, the room closes;
// otherwise the host keeps it and waits for a new driver with the same code.
const afterLeave = (room: Room, leaver: LivePlayer, others: readonly LivePlayer[], paid: number, now: number, changes: readonly Change[]): Step => {
  if (others.length === 0 || others.every((p) => !isPerson(p))) return { room: null, out: [], changes, records: [] };
  const roomClosed = leaver.playerId === room.hostId || room.settings.open; // an open room never waits for a new driver
  const notices: Outgoing[] = others.filter(isHere).map((p) =>
    ({ to: p.playerId, msg: { type: "notice", notice: { kind: "left", name: leaver.name, paid, roomClosed } } }));
  if (roomClosed) return { room: null, out: [...notices, ...closedTo(others, "host_left")], changes, records: [] };
  return changed(waitingAgain(room, others, now), notices, changes);
};

// Quitting mid-race (LEAVE, socket closed, or 3 s silent): the race is settled right now, as it stands.
// Whoever quit forfeits; whoever's still here takes the pot. Both gone: stakes go back.
const quit = (room: Room, quitters: readonly string[], now: number): Step => {
  const { race } = room;
  if (room.phase !== "racing" || !race) return nothing(room);
  const marked = quitters.reduce((r, id) => update(r, id, { goneSince: now }), room);
  const standings = standingsAt(liveSetup(race.seed, room.settings, race.racers, race.logs), raceTimeAt(race.startAt, now));
  return settle(marked, standings, now);
};

// Out for good: a LEAVE tap, or someone gone when it counts.
// Before the start (the lobby) it costs half your stake, paid to the other player. Mid-race you forfeit.
const leave = (room: Room, playerId: string, now: number): Step => {
  const me = room.players.find((p) => p.playerId === playerId);
  if (!me) return nothing(room);
  if (room.phase === "racing") return quit(room, [playerId], now);

  const others = room.players.filter((p) => p.playerId !== playerId);
  if (room.phase !== "lobby") return afterLeave(room, me, others, 0, now, []);

  const penalty = leavePenaltyFor(room.settings.stake);
  const paidOthers = others.map((p) => ({ ...p, credits: p.credits + penalty }));
  const changes: Change[] = [
    { playerId, credits: -penalty, reason: "penalty", ref: room.code },
    ...others.map((p): Change => ({ playerId: p.playerId, credits: penalty, reason: "penalty", ref: room.code })),
  ];
  return afterLeave(room, me, paidOthers, penalty, now, changes);
};

// Everyone in `leavers` leaves, one after another.
const leaveAll = (room: Room, leavers: readonly LivePlayer[], now: number): Step =>
  leavers.reduce<Step>((step, p) => (step.room ? merge(step, leave(step.room, p.playerId, now)) : step), nothing(room));

// The socket closed. Racing: you quit. Result: you left. Lobby: un-readied, and if you're still gone when the
// 10 s timer ends you've left. Waiting (the host alone): the room holds until its 90 s are up.
const disconnect = (room: Room, playerId: string, now: number): Step => {
  const me = room.players.find((p) => p.playerId === playerId);
  if (!me || !isHere(me)) return nothing(room);
  if (room.phase === "racing") return quit(room, [playerId], now);
  if (room.phase === "result") return leave(room, playerId, now);
  return changed(update(room, playerId, { goneSince: now, ready: false }));
};

// ── The pit lane ──

// A new car. Lobby: same tier, as often as you like. Pit lane (waiting or result): once per pit stop,
// and the host's car from another tier moves the room there, taking the guest's car with it.
const switchCar = (room: Room, me: LivePlayer, carId: string): Step => {
  if (room.phase === "racing") return fail(room, me.playerId, "not_now");
  const car = carById(carId);
  if (!car) return fail(room, me.playerId, "bad_message");
  const pit = room.phase !== "lobby";
  if (pit && me.carLocked) return fail(room, me.playerId, "car_locked");
  const newTier = car.tier !== room.settings.tier ? car.tier : null;
  // Only the host, only in the pit, and never in an open room (its queue was for one tier).
  if (newTier && (!pit || me.playerId !== room.hostId || room.settings.open)) return fail(room, me.playerId, "wrong_tier");
  if (!canDrive(car, me.peak)) return fail(room, me.playerId, "rank_locked");
  if (!canRace(conditionOf(me.garage, carId))) return fail(room, me.playerId, "car_broken");
  // Moving to Kami takes everyone: the other driver needs a car there they've unlocked.
  if (newTier && room.players.some((p) => p.playerId !== me.playerId && firstCarOf(newTier, p.garage, p.peak) === "")) {
    return fail(room, me.playerId, "rank_locked");
  }

  const settings = newTier ? { ...room.settings, tier: newTier } : room.settings;
  const moved = new Map<string, string>(); // playerId → the car the tier change put them in
  const players = clearOffers(room.players).map((p) => {
    if (p.playerId === me.playerId) return { ...p, carId, carLocked: pit };
    if (!newTier || carById(p.carId)?.tier === newTier) return p;
    const theirs = firstCarOf(newTier, p.garage, p.peak);
    moved.set(p.playerId, theirs);
    return { ...p, carId: theirs }; // not their pick: they still get their one change
  });
  const notices = noticeAll(players, (p) => ({
    kind: "switched", name: me.name, byYou: p.playerId === me.playerId, carId, tier: newTier, yourCarId: moved.get(p.playerId) ?? null,
  }));
  return changed({ ...room, settings, players }, notices);
};

// A repair from the pit lane, re-priced here (never trust a price from the game). Paid from the live wallet.
const repairMine = (room: Room, me: LivePlayer, service: Service): Step => {
  if (room.phase === "racing") return fail(room, me.playerId, "not_now");
  const done = repairCar(me.credits, me.garage, me.carId, service);
  if (!done) return fail(room, me.playerId, "cant_afford");
  const before = conditionNow(me);
  const after = conditionOf(done.garage, me.carId);
  const wear: Wear = { engine: before.engineHealth - after.engineHealth, tires: before.tireHealth - after.tireHealth }; // below zero: a fix
  const players = clearOffers(room.players).map((p) => (p.playerId === me.playerId ? { ...p, credits: done.credits, garage: done.garage } : p));
  const change: Change = { playerId: me.playerId, credits: done.credits - me.credits, reason: "repair", ref: room.code, wear: { carId: me.carId, wear } };
  const notices = noticeAll(players, (p) => ({ kind: "pitted", name: me.name, byYou: p.playerId === me.playerId, service }));
  return changed({ ...room, players }, notices, [change]);
};

// ── Taps and the referee ──

// A tap mid-race: timed by the referee's rules, kept in the log, sent on to the opponent exactly as accepted.
const onTap = (room: Room, playerId: string, input: RaceInput, now: number): Step => {
  const { race } = room;
  if (room.phase !== "racing" || !race) return fail(room, playerId, "not_now");
  const seat = race.playerIds.indexOf(playerId);
  const log = race.logs[seat];
  const accepted = acceptTap(input, raceTimeAt(race.startAt, now)); // counts when made, up to 0.5 s late
  if (!log || !accepted || !isValidLog([...log, accepted])) return nothing(room); // out of order or a second launch: dropped
  const logs = race.logs.map((l, i) => (i === seat ? [...l, accepted] : l));
  const next: Room = { ...room, race: { ...race, logs } };
  const other = room.players.find((p) => p.playerId !== playerId);
  const relay: Outgoing[] = other ? [{ to: other.playerId, msg: { type: "oppTap", input: accepted } }] : [];
  return merge(only(next, relay), refereeCheck(next, now));
};

// Asks the referee if the race is decided yet; if so, settles it.
const refereeCheck = (room: Room, now: number): Step => {
  const { race } = room;
  if (room.phase !== "racing" || !race) return nothing(room);
  const nowS = raceTimeAt(race.startAt, now);
  if (nowS < 2) return nothing(room); // nobody finishes in under 2 s: skip the replay
  const outcome = judge(liveSetup(race.seed, room.settings, race.racers, race.logs), nowS);
  return outcome ? settle(room, outcome, now) : nothing(room);
};

// ── Events ──

const join = (room: Room, j: Joining, now: number): Step => {
  // Same player again (refresh, reconnect, new tab): same seat, connected again.
  if (room.players.some((p) => p.playerId === j.playerId)) {
    return changed(update(room, j.playerId, { goneSince: null, lastSeen: now }), [probe(j.playerId, now)]);
  }

  if (room.players.length >= 2) return fail(room, j.playerId, "room_full");
  const peak = higherRank(j.peak ?? "ROOKIE", rankStanding(j.rankRaces).rank);
  const problem = carProblem(room, j.carId, j.garage, peak);
  if (problem) return fail(room, j.playerId, problem);
  const credits = refillIfBroke(j.credits);
  if (credits < room.settings.stake) return fail(room, j.playerId, "cant_afford");

  const player: LivePlayer = { ...j, peak, crew: j.crew ?? null, credits, ready: false, rematch: false, carLocked: false, goneSince: null, lastSeen: now, lagMs: [] };
  const full = room.players.length + 1 === 2;
  // The lobby opens: a crew driver picks its moment to tap READY.
  const readyAt = now + crewReadyDelayMs(`${room.code}-${room.round}`);
  const players = [...room.players, player].map((p) => (full && p.crew ? { ...p, crew: { ...p.crew, readyAt } } : p));
  const next: Room = {
    ...room, players,
    hostId: room.hostId ?? j.playerId, // the first one in made the room
    phase: full ? "lobby" : "waiting",
    startsAt: full ? now + LOBBY_MS : null,
    expiresAt: full ? null : room.expiresAt,
  };
  const refill: Change[] = credits !== j.credits ? [{ playerId: j.playerId, credits: credits - j.credits, reason: "refill", ref: room.code }] : [];
  // The one already here (the host, sharing the link) hears who joined.
  const hello: Outgoing[] = room.players.filter(isHere).map((p) => ({ to: p.playerId, msg: { type: "notice", notice: { kind: "joined", name: j.name } } }));
  return changed(next, [...hello, probe(j.playerId, now)], refill);
};

const onMessage = (room: Room, playerId: string, msg: ClientMessage, now: number): Step => {
  if (!room.players.some((p) => p.playerId === playerId)) return fail(room, playerId, "not_found");
  return handleMessage(update(room, playerId, { lastSeen: now }), playerId, msg, now); // any message: still here
};

const handleMessage = (room: Room, playerId: string, msg: ClientMessage, now: number): Step => {
  const me = room.players.find((p) => p.playerId === playerId);
  if (!me) return fail(room, playerId, "not_found");
  const other = room.players.find((p) => p.playerId !== playerId);

  switch (msg.type) {
    case "join":
      return fail(room, playerId, "not_now"); // already in: joins arrive as their own event

    case "car":
      return switchCar(room, me, msg.carId);

    case "repair":
      return repairMine(room, me, msg.service);

    case "ready": {
      if (room.phase !== "lobby") return fail(room, playerId, "not_now");
      const next = update(room, playerId, { ready: true });
      return next.players.every((p) => p.ready) ? startRace(next, now) : changed(next);
    }

    case "unready":
      return room.phase === "lobby" ? changed(update(room, playerId, { ready: false })) : fail(room, playerId, "not_now");

    case "leave":
      return leave(room, playerId, now);

    case "ping":
      return only(room, [{ to: playerId, msg: { type: "pong", sentAt: msg.sentAt, serverNow: now } }]);

    // The answer to a probe: one more round trip timed on the server's clock. A bad one is ignored.
    case "echo": {
      const lagMs = addLagSample(me.lagMs, msg.at, now);
      return nothing(lagMs ? update(room, playerId, { lagMs }) : room);
    }

    case "tap":
      return onTap(room, playerId, msg.input, now);

    case "beat": {
      // Heartbeats outside a race are ignored, not errors: one may arrive just after the finish.
      if (room.phase !== "racing") return nothing(room);
      const relay: Outgoing[] = other ? [{ to: other.playerId, msg: { type: "oppBeat", t: msg.t } }] : [];
      return merge(only(room, relay), refereeCheck(room, now)); // 10×/s: the referee looks again
    }

    // REMATCH: an offer the other driver sees on their result card. When both have offered, the next race
    // starts at once, same cars. (Cancelling an offer, or declining one, is a LEAVE.)
    case "rematch": {
      if (room.phase !== "result") return fail(room, playerId, "not_now");
      if (me.credits < room.settings.stake) return fail(room, playerId, "cant_afford");
      if (!canRace(conditionNow(me))) return fail(room, playerId, "car_broken");
      if (carById(me.carId)?.tier !== room.settings.tier) return fail(room, playerId, "wrong_tier");
      const next = update(room, playerId, { rematch: true });
      if (next.players.length < 2 || !next.players.every((p) => p.rematch)) return changed(me.crew ? next : crewHearsAsk(next, now));
      return startRace(next, now);
    }

    default:
      return assertNever(msg);
  }
};

// The alarm. Racing: anyone 3 s silent has quit; otherwise the referee's safety check.
// Lobby timer ran out: start, unless someone's still gone (then they count as leaving).
// Waiting or result: the room's 90 s are up.
const tick = (room: Room, now: number): Step => {
  if (room.phase === "racing") {
    const silent = room.players.filter((p) => isHere(p) && isPerson(p) && now >= p.lastSeen + QUIT_MS); // a crew seat sends no heartbeats
    return silent.length > 0 ? quit(room, silent.map((p) => p.playerId), now) : refereeCheck(room, now);
  }

  if (room.phase === "lobby") {
    // A crew driver's moment to tap READY: both ready starts the race at once.
    const readying = room.players.some((p) => p.crew && !p.ready && p.crew.readyAt !== null && now >= p.crew.readyAt);
    if (readying && (room.startsAt === null || now < room.startsAt)) {
      const next = { ...room, players: room.players.map((p) => (p.crew && p.crew.readyAt !== null && now >= p.crew.readyAt ? { ...p, ready: true } : p)) };
      return next.players.every((p) => p.ready) ? startRace(next, now) : changed(next);
    }
    if (room.startsAt === null || now < room.startsAt) return nothing(room);
    const gone = room.players.filter((p) => !isHere(p));
    return gone.length === 0 ? startRace(room, now) : leaveAll(room, gone, now);
  }

  if (room.phase === "waiting" && room.expiresAt !== null && now >= room.expiresAt) {
    return { room: null, out: closedTo(room.players, "expired"), changes: [], records: [] };
  }
  if (room.phase === "result") {
    // A crew driver's moment: walk out, or tap REMATCH (starting the race if you already did).
    const walking = room.players.find((p) => p.crew && p.crew.leaveAt !== null && now >= p.crew.leaveAt);
    const offering = room.players.find((p) => p.crew && !p.rematch && p.crew.offerAt !== null && now >= p.crew.offerAt);
    if (offering && (!walking || (offering.crew?.offerAt ?? 0) <= (walking.crew?.leaveAt ?? 0))) {
      const next = update(room, offering.playerId, { rematch: true, crew: offering.crew && { ...offering.crew, offerAt: null } });
      return next.players.every((p) => p.rematch) ? startRace(next, now) : changed(next);
    }
    if (walking) return leave(room, walking.playerId, now);
  }
  // A result nobody rematched in 90 s: the room closes for both.
  if (room.phase === "result" && room.expiresAt !== null && now >= room.expiresAt) {
    return { room: null, out: closedTo(room.players, "no_rematch"), changes: [], records: [] };
  }
  return nothing(room);
};

// The one entry point.
export const stepRoom = (room: Room, event: RoomEvent, now: number): Step => {
  switch (event.kind) {
    case "join":
      return join(room, event.joining, now);
    case "message":
      return onMessage(room, event.playerId, event.msg, now);
    case "disconnect":
      return disconnect(room, event.playerId, now);
    case "tick":
      return tick(room, now);
    case "raceOver":
      return settle(room, event.outcome, now);
    default:
      return assertNever(event);
  }
};

// When the Durable Object should next wake this room up (null: no alarm needed).
export const nextAlarm = (room: Room): number | null => {
  // Racing: each driver's 3 s quit line (every heartbeat pushes it back), and the 60 s limit as a backstop.
  if (room.phase === "racing" && room.race) {
    const quitLines = room.players.filter((p) => isHere(p) && isPerson(p)).map((p) => p.lastSeen + QUIT_MS);
    return Math.min(...quitLines, room.race.startAt + (COUNTDOWN_SECONDS + MAX_RACE_S + 1) * 1000);
  }
  if (room.phase === "lobby") {
    // The lobby timer, or sooner: a crew driver about to tap READY. Gone players are settled when it runs out.
    const crewReady = room.players.flatMap((p) => (p.crew && !p.ready && p.crew.readyAt !== null ? [p.crew.readyAt] : []));
    return room.startsAt === null ? null : Math.min(room.startsAt, ...crewReady);
  }
  if (room.phase === "result") {
    // The room's 90 s, or sooner: a crew driver about to offer or walk.
    const crewMoves = room.players.flatMap((p) => (p.crew ? [p.crew.offerAt, p.crew.leaveAt].filter((t): t is number => t !== null) : []));
    return room.expiresAt === null ? (crewMoves.length ? Math.min(...crewMoves) : null) : Math.min(room.expiresAt, ...crewMoves);
  }
  return room.expiresAt; // waiting: the room's 90 s
};