import type { CrewMood } from "../open/crew";
import { describe, expect, it } from "vitest";
import { roster } from "../cars/roster";
import { OPEN_JOIN_MS } from "../open/queues";
import { LIVE_REFILL_CREDITS, crewLossRefund, potFor } from "./money";
import type { ClientMessage } from "./protocol";
import { LOBBY_MS, QUIT_MS, START_LEAD_MS, WAITING_MS, createRoom, nextAlarm, stepRoom, type Joining, type Room, type RoomEvent, type Step } from "./room";

// Sport-tier room, 100 CR stake. Havoc creates it, Jay joins.
const SETTINGS = { finishM: 402.336, difficulty: "sport", tier: "sport", stake: 100, open: false } as const;
const havoc: Joining = { playerId: "havoc", name: "Havoc", carId: "corvette-z06", credits: 1000, garage: {}, rankRaces: [] };
const jay: Joining = { playerId: "jay", name: "Jay", carId: "mustang-gt", credits: 1000, garage: {}, rankRaces: [] };

// Runs events in order at the given times; returns the last step.
const run = (room: Room, ...events: [RoomEvent, number][]): Step => {
  let step: Step = { room, out: [], changes: [], records: [] };
  for (const [event, now] of events) {
    if (!step.room) throw new Error("room closed early");
    step = stepRoom(step.room, event, now);
  }
  return step;
};
const join = (j: Joining): RoomEvent => ({ kind: "join", joining: j });
const say = (playerId: string, msg: ClientMessage): RoomEvent => ({ kind: "message", playerId, msg });
const room = () => createRoom("48217", SETTINGS, 0);
const lobby = () => run(room(), [join(havoc), 0], [join(jay), 1000]).room!;
const racing = () => run(lobby(), [say("havoc", { type: "ready" }), 2000], [say("jay", { type: "ready" }), 3000]).room!;
const types = (step: Step, to: string) => step.out.filter((o) => o.to === to).map((o) => o.msg.type);

describe("joining", () => {
  it("second player starts the 10 s lobby timer", () => {
    const r = lobby();
    expect(r.phase).toBe("lobby");
    expect(r.startsAt).toBe(1000 + LOBBY_MS);
  });

  it("turns away a third player, a wrong-tier car, and anyone who can't afford the stake", () => {
    expect(types(stepRoom(lobby(), join({ ...jay, playerId: "kim" }), 0), "kim")).toEqual(["error"]);
    const wrongTier = stepRoom(room(), join({ ...havoc, carId: "civic-type-r" }), 0);
    expect(wrongTier.out[0]?.msg).toEqual({ type: "error", code: "wrong_tier" });
    const poor = stepRoom(room(), join({ ...havoc, credits: 60 }), 0);
    expect(poor.out[0]?.msg).toEqual({ type: "error", code: "cant_afford" });
  });

  it("refills a broke player on the way in", () => {
    const step = stepRoom(room(), join({ ...havoc, credits: 10 }), 0);
    expect(step.room?.players[0]?.credits).toBe(LIVE_REFILL_CREDITS);
    expect(step.changes).toEqual([{ playerId: "havoc", credits: LIVE_REFILL_CREDITS - 10, reason: "refill", ref: "48217" }]);
  });

  it("a rejoin keeps the same seat", () => {
    const r = run(lobby(), [say("jay", { type: "ping", sentAt: 1 }), 1500], [join(jay), 1600]).room!;
    expect(r.players.map((p) => p.playerId)).toEqual(["havoc", "jay"]);
  });
});

describe("starting", () => {
  it("both ready: takes the stakes and sends the start", () => {
    const step = run(lobby(), [say("havoc", { type: "ready" }), 2000], [say("jay", { type: "ready" }), 3000]);
    expect(step.room?.phase).toBe("racing");
    expect(step.room?.players.map((p) => p.credits)).toEqual([900, 900]);
    const raceId = `48217-${3000 + START_LEAD_MS}`;
    expect(step.room?.race?.id).toBe(raceId);
    expect(step.changes).toEqual([
      { playerId: "havoc", credits: -100, reason: "stake", ref: raceId },
      { playerId: "jay", credits: -100, reason: "stake", ref: raceId },
    ]);
    const start = step.out.find((o) => o.to === "jay")?.msg;
    expect(start).toMatchObject({ type: "start", startAt: 3000 + START_LEAD_MS });
  });

  it("the timer starts the race even if nobody readied", () => {
    const step = stepRoom(lobby(), { kind: "tick" }, 1000 + LOBBY_MS);
    expect(step.room?.phase).toBe("racing");
  });

  it("changing car un-readies you; wrong-tier cars are refused", () => {
    const r = run(lobby(), [say("havoc", { type: "ready" }), 2000], [say("havoc", { type: "car", carId: "supra-mk4" }), 2500]).room!;
    expect(r.players[0]).toMatchObject({ carId: "supra-mk4", ready: false });
    expect(stepRoom(r, say("havoc", { type: "car", carId: "civic-type-r" }), 2600).out[0]?.msg).toEqual({ type: "error", code: "wrong_tier" });
  });
});

describe("leaving", () => {
  it("the joiner leaving the lobby pays the host half their stake; the host keeps the room", () => {
    const step = stepRoom(lobby(), say("jay", { type: "leave" }), 2000);
    expect(step.room?.phase).toBe("waiting");
    expect(step.room?.players.map((p) => [p.playerId, p.credits])).toEqual([["havoc", 1050]]);
    expect(step.changes).toEqual([
      { playerId: "jay", credits: -50, reason: "penalty", ref: "48217" },
      { playerId: "havoc", credits: 50, reason: "penalty", ref: "48217" },
    ]);
    expect(step.out.find((o) => o.msg.type === "notice")).toEqual({
      to: "havoc", msg: { type: "notice", notice: { kind: "left", name: "Jay", paid: 50, roomClosed: false } },
    });
  });

  it("the host leaving closes the room and sends the joiner back", () => {
    const step = stepRoom(lobby(), say("havoc", { type: "leave" }), 2000);
    expect(step.room).toBeNull();
    expect(step.out.map((o) => [o.to, o.msg])).toEqual([
      ["jay", { type: "notice", notice: { kind: "left", name: "Havoc", paid: 50, roomClosed: true } }],
      ["jay", { type: "closed", reason: "host_left" }],
    ]);
  });

  it("the host's room holds while they're away sharing the link, until its 90 s are up", () => {
    const r = stepRoom(run(room(), [join(havoc), 0]).room!, { kind: "disconnect", playerId: "havoc" }, 1000).room!;
    expect(r.players[0]?.goneSince).toBe(1000);
    expect(nextAlarm(r)).toBe(WAITING_MS);
    const back = stepRoom(r, join(havoc), 30_000).room!; // back from WhatsApp: same room
    expect(back.players[0]?.goneSince).toBeNull();
    expect(stepRoom(r, { kind: "tick" }, WAITING_MS).room).toBeNull(); // never came back: the room's 90 s are up
  });

  it("still gone when the lobby timer ends: that counts as leaving", () => {
    const r = stepRoom(lobby(), { kind: "disconnect", playerId: "jay" }, 2000).room!;
    const step = stepRoom(r, { kind: "tick" }, 1000 + LOBBY_MS);
    expect(step.room?.phase).toBe("waiting");
    expect(step.changes).toEqual([
      { playerId: "jay", credits: -50, reason: "penalty", ref: "48217" },
      { playerId: "havoc", credits: 50, reason: "penalty", ref: "48217" },
    ]);
  });

  it("quitting mid-race (socket closed) forfeits on the spot: the other driver takes the pot", () => {
    const step = stepRoom(racing(), { kind: "disconnect", playerId: "jay" }, 9000);
    expect(step.out.find((o) => o.to === "havoc")?.msg).toMatchObject({ type: "result", result: { winner: 0, forfeit: true, paid: potFor(100) } });
    expect(step.changes.find((c) => c.playerId === "jay")?.credits).toBe(0); // the stake's gone, nothing back
    expect(step.room?.phase).toBe("waiting"); // Jay's out; Havoc (the host) keeps the room
  });

  it("a room nobody joins closes after 90 s", () => {
    const r = run(room(), [join(havoc), 0]).room!;
    expect(stepRoom(r, { kind: "tick" }, WAITING_MS).room).toBeNull();
  });

  it("a driver who drops after the race leaves at once: the room waits 90 s for someone new", () => {
    const wear = [{ engine: 1, tires: 1 }, { engine: 1, tires: 1 }];
    const done = stepRoom(racing(), { kind: "raceOver", outcome: { winner: 1, timesS: [8, 7.5], marginM: 9, wear } }, 15000).room!;
    const step = stepRoom(done, { kind: "disconnect", playerId: "jay" }, 16000);
    expect(step.room?.phase).toBe("waiting");
    expect(step.room?.players.length).toBe(1);
    expect(step.room?.expiresAt).toBe(16000 + WAITING_MS);
    expect(step.out[0]?.msg).toMatchObject({ type: "notice", notice: { kind: "left", name: "Jay", roomClosed: false } });
    expect(stepRoom(step.room!, { kind: "tick" }, 16000 + WAITING_MS).room).toBeNull(); // nobody came: closed
  });

  it("LEAVE mid-race is the same: forfeit on the spot", () => {
    const step = stepRoom(racing(), say("jay", { type: "leave" }), 9000);
    expect(step.out.find((o) => o.to === "havoc")?.msg).toMatchObject({ type: "result", result: { winner: 0, forfeit: true } });
  });

  it("3 s without a heartbeat mid-race: you've quit", () => {
    const r = racing(); // countdown starts at 3000 + START_LEAD_MS
    const beating = stepRoom(r, say("havoc", { type: "beat", t: 1 }), 6000).room!; // Havoc's phone keeps beating
    expect(nextAlarm(beating)).toBe(3000 + START_LEAD_MS + QUIT_MS); // Jay's quit line comes first
    const step = stepRoom(beating, { kind: "tick" }, 3000 + START_LEAD_MS + QUIT_MS);
    expect(step.out.find((o) => o.to === "havoc")?.msg).toMatchObject({ type: "result", result: { winner: 0, forfeit: true } });
  });

  it("both quit at once: nobody wins, both stakes go back", () => {
    const step = stepRoom(racing(), { kind: "tick" }, 3000 + START_LEAD_MS + QUIT_MS);
    expect(step.changes.filter((c) => c.credits === 100).length).toBe(2);
    expect(step.room).toBeNull(); // both gone: the room's over
  });
});

describe("racing and settling", () => {
  it("relays taps to the opponent only, and only while racing", () => {
    // The countdown starts at 3000 + START_LEAD_MS; the green is 3 s later. This tap is made 1.2 s after the green.
    const green = 3000 + START_LEAD_MS + 3000;
    const tap = say("havoc", { type: "tap", input: { t: 1.2, type: "shift" } });
    const step = stepRoom(racing(), tap, green + 1200);
    expect(step.out).toEqual([{ to: "jay", msg: { type: "oppTap", input: { t: 1.2, type: "shift" } } }]);
    expect(step.room?.race?.logs[0]).toEqual([{ t: 1.2, type: "shift" }]); // kept for the referee
    expect(stepRoom(lobby(), tap, 5000).out[0]?.msg).toEqual({ type: "error", code: "not_now" });
  });

  it("the referee settles the race from the heartbeats once it's decided", () => {
    const green = 3000 + START_LEAD_MS + 3000;
    const beat = say("jay", { type: "beat", t: 0 });
    expect(stepRoom(racing(), beat, green + 4000).room?.phase).toBe("racing"); // nobody's home at 4 s
    const done = stepRoom(racing(), beat, green + 70_000); // nobody tapped at all: the 60 s limit decides
    expect(done.room?.phase).toBe("result");
    expect(done.out.some((o) => o.msg.type === "result")).toBe(true);
  });

  it("pays the winner the pot and applies wear to both cars", () => {
    const wear = [{ engine: 2, tires: 6 }, { engine: 1.7, tires: 5 }];
    const step = stepRoom(racing(), { kind: "raceOver", outcome: { winner: 0, timesS: [7.4, 7.7], marginM: 3.4, wear } }, 15000);
    expect(step.room?.phase).toBe("result");
    expect(step.room?.players.map((p) => p.credits)).toEqual([900 + potFor(100), 900]);
    expect(step.room?.players[0]?.garage["corvette-z06"]).toEqual({ engineHealth: 98, tireHealth: 94 });
    expect(step.changes[0]).toEqual({ playerId: "havoc", credits: 190, reason: "pot", ref: step.room?.race?.id, wear: { carId: "corvette-z06", wear: wear[0] } });
    expect(step.out.find((o) => o.to === "jay")?.msg).toMatchObject({ type: "result", result: { winner: 0, paid: 0, credits: 900 } });
  });

  it("refunds both stakes if nobody finishes", () => {
    const none = { engine: 0, tires: 0 };
    const step = stepRoom(racing(), { kind: "raceOver", outcome: { winner: null, timesS: [null, null], marginM: 0, wear: [none, none] } }, 70000);
    expect(step.room?.players.map((p) => p.credits)).toEqual([1000, 1000]);
  });

  it("rematch: one offer shows on the other's card; both in starts the next race at once", () => {
    const none = { engine: 0, tires: 0 };
    const done = stepRoom(racing(), { kind: "raceOver", outcome: { winner: 1, timesS: [8, 7], marginM: 2, wear: [none, none] } }, 15000).room!;
    const offered = stepRoom(done, say("havoc", { type: "rematch" }), 16000);
    const jaysView = offered.out.find((o) => o.to === "jay" && o.msg.type === "room")?.msg;
    expect(jaysView).toMatchObject({ room: { phase: "result", players: [{ name: "Havoc", rematch: true }, { name: "Jay", rematch: false }] } });
    const step = stepRoom(offered.room!, say("jay", { type: "rematch" }), 17000);
    expect(step.room?.phase).toBe("racing"); // no lobby: straight to the countdown
    expect(step.room?.round).toBe(2);
    expect(step.out.filter((o) => o.msg.type === "start").length).toBe(2);
  });

  it("a result nobody rematches closes the room for both after 90 s", () => {
    const none = { engine: 0, tires: 0 };
    const done = stepRoom(racing(), { kind: "raceOver", outcome: { winner: 1, timesS: [8, 7], marginM: 2, wear: [none, none] } }, 15000).room!;
    expect(done.expiresAt).toBe(15000 + WAITING_MS);
    expect(stepRoom(done, { kind: "tick" }, 15000 + WAITING_MS - 1).room?.phase).toBe("result");
    const closed = stepRoom(done, { kind: "tick" }, 15000 + WAITING_MS);
    expect(closed.room).toBeNull();
    expect(closed.out.map((o) => o.msg)).toEqual([{ type: "closed", reason: "no_rematch" }, { type: "closed", reason: "no_rematch" }]);
  });

  it("declining a rematch is leaving: the guest goes, the host keeps the room and can invite someone new", () => {
    const none = { engine: 0, tires: 0 };
    const done = stepRoom(racing(), { kind: "raceOver", outcome: { winner: 1, timesS: [8, 7], marginM: 2, wear: [none, none] } }, 15000).room!;
    const offered = stepRoom(done, say("havoc", { type: "rematch" }), 16000).room!;
    const step = stepRoom(offered, say("jay", { type: "leave" }), 17000);
    expect(step.room?.phase).toBe("waiting");
    expect(step.room?.players.map((p) => p.playerId)).toEqual(["havoc"]);
    expect(step.room?.expiresAt).toBe(17000 + WAITING_MS);
  });
});

describe("the pit lane", () => {
  // A finished race: Havoc won, both cars took a little wear (Havoc's tires are at 94%).
  const wear = [{ engine: 2, tires: 6 }, { engine: 1, tires: 5 }];
  const result = () => stepRoom(racing(), { kind: "raceOver", outcome: { winner: 0, timesS: [7.4, 7.7], marginM: 3, wear } }, 15000).room!;
  const tierOf = (carId: string | undefined) => roster.find((c) => c.id === carId)?.tier;

  it("someone joining tells the host who it is", () => {
    const step = stepRoom(run(room(), [join(havoc), 0]).room!, join(jay), 1000);
    expect(step.out.find((o) => o.to === "havoc" && o.msg.type === "notice")?.msg).toEqual({ type: "notice", notice: { kind: "joined", name: "Jay" } });
  });

  it("a repair is paid from the live wallet, saved as a negative delta, and clears both rematch offers", () => {
    const offered = stepRoom(result(), say("jay", { type: "rematch" }), 16000).room!;
    const step = stepRoom(offered, say("havoc", { type: "repair", service: "newTires" }), 17000);
    const me = step.room?.players[0];
    expect(me?.garage["corvette-z06"]?.tireHealth).toBe(100);
    expect(me?.credits).toBe(900 + potFor(100) - 3); // 6% of tires at 0.5 CR a percent
    expect(step.changes).toEqual([{ playerId: "havoc", credits: -3, reason: "repair", ref: "48217", wear: { carId: "corvette-z06", wear: { engine: 0, tires: -6 } } }]);
    expect(step.room?.players.every((p) => !p.rematch)).toBe(true);
    expect(step.out.find((o) => o.to === "jay" && o.msg.type === "notice")?.msg).toMatchObject({ notice: { kind: "pitted", name: "Havoc", byYou: false } });
  });

  it("one car change per pit stop; the next race unlocks it", () => {
    const switched = stepRoom(result(), say("jay", { type: "car", carId: "supra-mk4" }), 16000);
    expect(switched.room?.players[1]).toMatchObject({ carId: "supra-mk4", carLocked: true });
    expect(switched.out.find((o) => o.to === "havoc" && o.msg.type === "notice")?.msg).toMatchObject({ notice: { kind: "switched", name: "Jay", carId: "supra-mk4", tier: null } });
    expect(stepRoom(switched.room!, say("jay", { type: "car", carId: "mustang-gt" }), 16500).out[0]?.msg).toEqual({ type: "error", code: "car_locked" });
    const next = run(switched.room!, [say("havoc", { type: "rematch" }), 17000], [say("jay", { type: "rematch" }), 17500]).room!;
    expect(next.phase).toBe("racing");
    expect(next.players.every((p) => !p.carLocked)).toBe(true);
  });

  it("only the host can change the tier", () => {
    expect(stepRoom(result(), say("jay", { type: "car", carId: "audi-r8" }), 16000).out[0]?.msg).toEqual({ type: "error", code: "wrong_tier" });
  });

  it("the host's elite car moves the room to elite and takes the guest's car with it", () => {
    const step = stepRoom(result(), say("havoc", { type: "car", carId: "audi-r8" }), 16000);
    expect(step.room?.settings.tier).toBe("elite");
    const jaysCar = step.room?.players[1]?.carId;
    expect(tierOf(jaysCar)).toBe("elite");
    expect(step.room?.players[1]?.carLocked).toBe(false); // the move wasn't Jay's pick: he still gets one
    expect(step.out.find((o) => o.to === "jay" && o.msg.type === "notice")?.msg).toEqual({
      type: "notice", notice: { kind: "switched", name: "Havoc", byYou: false, carId: "audi-r8", tier: "elite", yourCarId: jaysCar },
    });
    // Both can rematch straight away in the new tier.
    const next = run(step.room!, [say("havoc", { type: "rematch" }), 17000], [say("jay", { type: "rematch" }), 17500]).room!;
    expect(next.phase).toBe("racing");
  });

  it("the guest leaving unlocks the host's car: a new opponent is a fresh pit stop", () => {
    const locked = stepRoom(result(), say("havoc", { type: "car", carId: "supra-mk4" }), 16000).room!;
    const step = stepRoom(locked, say("jay", { type: "leave" }), 17000);
    expect(step.room?.phase).toBe("waiting");
    expect(step.room?.players[0]?.carLocked).toBe(false);
  });

  it("no pit work mid-race", () => {
    expect(stepRoom(racing(), say("havoc", { type: "repair", service: "newTires" }), 9000).out[0]?.msg).toEqual({ type: "error", code: "not_now" });
    expect(stepRoom(racing(), say("havoc", { type: "car", carId: "supra-mk4" }), 9000).out[0]?.msg).toEqual({ type: "error", code: "not_now" });
  });
});
describe("V2: lag, ranks and the race record", () => {
  const none = { engine: 0, tires: 0 };
  const green = 3000 + START_LEAD_MS + 3000;
  const win = (r: Room, now = 15000) => stepRoom(r, { kind: "raceOver", outcome: { winner: 0, timesS: [7.4, 7.7], marginM: 3, wear: [none, none] } }, now);

  it("probes a driver's ping when they join and again at every start", () => {
    expect(stepRoom(room(), join(havoc), 500).out.find((o) => o.msg.type === "probe")).toEqual({ to: "havoc", msg: { type: "probe", at: 500 } });
    const start = run(lobby(), [say("havoc", { type: "ready" }), 2000], [say("jay", { type: "ready" }), 3000]);
    expect(start.out.filter((o) => o.msg.type === "probe").map((o) => o.to)).toEqual(["havoc", "jay"]);
  });

  it("an echo adds a round trip timed on the server's clock; a made-up one is ignored", () => {
    const r = stepRoom(lobby(), say("jay", { type: "echo", at: 1000 }), 1120).room!;
    expect(r.players[1]?.lagMs).toEqual([120]);
    expect(stepRoom(r, say("jay", { type: "echo", at: 9000 }), 1200).room?.players[1]?.lagMs).toEqual([120]); // from the future
  });

  it("a tap up to 0.5 s late counts when it was made, whatever the ping", () => {
    // Jay's phone: 200 ms round trips → 100 ms one way. His tap claims 400 ms ago: still inside the late window.
    const r = run(racing(), [say("jay", { type: "echo", at: 7000 }), 7200]).room!;
    const step = stepRoom(r, say("jay", { type: "tap", input: { t: 1.0, type: "shift" } }), green + 1400);
    expect(step.room?.race?.logs[1]?.[0]?.t).toBeCloseTo(1.0);
  });

  it("sends each driver their rank before and after; the loser's bar moves down", () => {
    const step = win(racing());
    const havocs = step.out.find((o) => o.to === "havoc" && o.msg.type === "result")?.msg;
    const jays = step.out.find((o) => o.to === "jay" && o.msg.type === "result")?.msg;
    expect(havocs).toMatchObject({ result: { rank: { before: { rank: "ROOKIE", races: 0 }, after: { rank: "ROOKIE", races: 1, score: 1 } } } });
    expect(jays).toMatchObject({ result: { rank: { after: { races: 1, score: -1 } } } });
    expect(step.room?.players[0]?.rankRaces).toEqual([{ won: true, vsCrew: false }]);
  });

  it("only the last 20 races count", () => {
    const placed = { ...havoc, rankRaces: Array.from({ length: 19 }, () => ({ won: true, vsCrew: false })) };
    const r = run(room(), [join(placed), 0], [join(jay), 1000], [say("havoc", { type: "ready" }), 2000], [say("jay", { type: "ready" }), 3000]).room!;
    const msg = win(r).out.find((o) => o.to === "havoc" && o.msg.type === "result")?.msg;
    expect(msg).toMatchObject({ result: { rank: { before: { rank: "OUTLAW", races: 19 }, after: { rank: "WANTED", races: 20, score: 20 } } } });
  });

  it("a race nobody won doesn't count for rank", () => {
    const step = stepRoom(racing(), { kind: "raceOver", outcome: { winner: null, timesS: [null, null], marginM: 0, wear: [none, none] } }, 70000);
    expect(step.room?.players.map((p) => p.rankRaces.length)).toEqual([0, 0]);
    expect(step.changes.filter((c) => c.reason === "refund").map((c) => c.credits)).toEqual([100, 100]);
  });

  it("saves the finished race with its seed and every accepted tap", () => {
    const tapped = stepRoom(racing(), say("havoc", { type: "tap", input: { t: 1.2, type: "shift" } }), green + 1200).room!;
    const step = win(tapped);
    expect(step.records).toHaveLength(1);
    expect(step.records[0]).toMatchObject({
      id: tapped.race?.id, roomCode: "48217", round: 1, seed: "48217-1", currency: "CR", winner: 0, forfeit: false, endedAt: 15000,
      entries: [
        { playerId: "havoc", carId: "corvette-z06", timeS: 7.4, won: true, taps: [{ t: 1.2, type: "shift" }] },
        { playerId: "jay", carId: "mustang-gt", timeS: 7.7, won: false, taps: [] },
      ],
    });
  });

  it("a broke loser is refilled with a row of its own", () => {
    const poor = { ...jay, credits: 100 }; // the stake leaves 0
    const r = run(room(), [join(havoc), 0], [join(poor), 1000], [say("havoc", { type: "ready" }), 2000], [say("jay", { type: "ready" }), 3000]).room!;
    const step = win(r);
    expect(step.changes.filter((c) => c.playerId === "jay").map((c) => [c.reason, c.credits])).toEqual([["pot", 0], ["refill", LIVE_REFILL_CREDITS]]);
  });
});

describe("P7: open rooms and crew seats", () => {
  // An open sport room at 50 CR. The Matchmaker seats Viper (crew) first, then Havoc joins.
  const OPEN = { ...SETTINGS, stake: 50, open: true } as const;
  const crewAs = (mood: CrewMood): Joining => ({
    playerId: "crew_viper", name: "Rico", carId: "mustang-gt", credits: 1000, garage: {}, rankRaces: [],
    crew: { tag: "ONE_CHANCE", level: "elite", readyAt: null, mood, races: 0, offerAt: null, leaveAt: null },
  });
  const viper = crewAs("once");
  const openRoom = () => createRoom("50001", OPEN, 0);
  const crewLobby = (who: Joining = viper) => run(openRoom(), [join(who), 0], [join(havoc), 1000]).room!;
  const crewReadyAt = (r: Room) => r.players.find((p) => p.crew)?.crew?.readyAt ?? 0;
  const crewRacing = (who: Joining = viper) => {
    const r = crewLobby(who);
    return run(r, [say("havoc", { type: "ready" }), 1500], [{ kind: "tick" }, crewReadyAt(r)]).room!;
  };

  it("a room nobody joins closes after 20 s, not 90", () => {
    expect(openRoom().expiresAt).toBe(OPEN_JOIN_MS);
  });

  it("the crew driver taps READY on its own 1.5–4 s into the lobby; both ready starts the race", () => {
    const r = crewLobby();
    const at = crewReadyAt(r);
    expect(at).toBeGreaterThanOrEqual(1000 + 1500);
    expect(at).toBeLessThan(1000 + 4000);
    expect(nextAlarm(r)).toBe(at); // sooner than the 10 s lobby timer
    const step = run(r, [say("havoc", { type: "ready" }), 1500], [{ kind: "tick" }, at]);
    expect(step.room?.phase).toBe("racing");
    const start = step.out.find((o) => o.to === "havoc")?.msg;
    expect(start).toMatchObject({ type: "start", racers: [{ carId: "mustang-gt", ai: "elite" }, { carId: "corvette-z06" }] });
  });

  it("the room shows the crew tag; a person has none", () => {
    const room = stepRoom(crewLobby(), say("havoc", { type: "unready" }), 1200).out.find((o) => o.msg.type === "room")?.msg;
    expect(room).toMatchObject({ room: { players: [{ crew: "ONE_CHANCE" }, { crew: null }] } });
  });

  it("a crew seat sends no heartbeats and never quits for it", () => {
    const r = crewRacing();
    const seen = r.players.find((p) => p.playerId === "havoc")!.lastSeen;
    const step = run(r, [say("havoc", { type: "beat", t: 0 }), seen + QUIT_MS - 100], [{ kind: "tick" }, seen + QUIT_MS + 1]);
    expect(step.room?.phase).toBe("racing");
  });

  it("losing to a crew driver costs half the stake and moves the rank bar half as far", () => {
    const r = crewRacing();
    const step = stepRoom(r, { kind: "raceOver", outcome: { winner: 0, timesS: [6.4, 6.9], marginM: 12, wear: [{ engine: 1, tires: 1 }, { engine: 1, tires: 1 }] } }, 20_000);
    const raceId = r.race!.id;
    const paidTo = (id: string) => step.changes.find((c) => c.playerId === id && c.reason !== "refill");
    expect(paidTo("havoc")).toEqual({ playerId: "havoc", credits: crewLossRefund(50), reason: "refund", ref: raceId, wear: { carId: "corvette-z06", wear: { engine: 1, tires: 1 } } });
    expect(paidTo("crew_viper")).toEqual({ playerId: "crew_viper", credits: potFor(50), reason: "pot", ref: raceId }); // no wear on a crew car
    const havocNow = step.room!.players.find((p) => p.playerId === "havoc")!;
    expect(havocNow.rankRaces.at(-1)).toEqual({ won: false, vsCrew: true });
    expect(havocNow.credits).toBe(1000 - 50 + crewLossRefund(50));
    expect(step.out.filter((o) => o.to === "crew_viper")).toEqual([]); // nobody to send it to
    expect(step.room!.players.find((p) => p.crew)?.rematch).toBe(false); // no instant offer: a person reads the result first
    expect(step.records[0]?.entries.map((e) => [e.ai, e.vsCrew])).toEqual([["elite", false], [null, true]]);
  });

  const OVER = { kind: "raceOver", outcome: { winner: 1, timesS: [6.9, 6.4], marginM: 12, wear: [{ engine: 1, tires: 1 }, { engine: 1, tires: 1 }] } } as const;
  const crewOf = (r: Room) => r.players.find((p) => p.crew)!;

  it("beating a crew driver pays the whole pot", () => {
    const done = stepRoom(crewRacing(), OVER, 20_000);
    expect(done.room!.players.find((p) => p.playerId === "havoc")!.credits).toBe(1000 - 50 + potFor(50));
  });

  it("'once': offers one rematch a few seconds in, then walks after the next race", () => {
    const done = stepRoom(crewRacing(), OVER, 20_000).room!;
    const offerAt = crewOf(done).crew!.offerAt!;
    expect(offerAt).toBeGreaterThanOrEqual(22_000);
    expect(nextAlarm(done)).toBe(offerAt);
    const offered = stepRoom(done, { kind: "tick" }, offerAt).room!;
    expect(crewOf(offered).rematch).toBe(true);
    const again = stepRoom(offered, say("havoc", { type: "rematch" }), offerAt + 500).room!;
    expect(again.phase).toBe("racing");
    const second = stepRoom(again, OVER, offerAt + 20_000).room!;
    expect(crewOf(second).crew!.offerAt).toBeNull();
    const walk = stepRoom(second, { kind: "tick" }, crewOf(second).crew!.leaveAt!);
    expect(walk.room).toBeNull();
    expect(types(walk, "havoc")).toEqual(["notice", "closed"]);
  });

  it("'quiet': never asks, but takes yours after a beat", () => {
    const done = stepRoom(crewRacing(crewAs("quiet")), OVER, 20_000).room!;
    expect(crewOf(done).crew).toMatchObject({ offerAt: null, leaveAt: null });
    const asked = stepRoom(done, say("havoc", { type: "rematch" }), 30_000).room!;
    const takeAt = crewOf(asked).crew!.offerAt!;
    expect(takeAt).toBeGreaterThan(30_000);
    expect(stepRoom(asked, { kind: "tick" }, takeAt).room?.phase).toBe("racing");
  });

  it("'decline': turns your rematch down and leaves", () => {
    const done = stepRoom(crewRacing(crewAs("decline")), OVER, 20_000).room!;
    const asked = stepRoom(done, say("havoc", { type: "rematch" }), 30_000).room!;
    const crew = crewOf(asked).crew!;
    expect(crew.offerAt).toBeNull();
    expect(stepRoom(asked, { kind: "tick" }, crew.leaveAt!).room).toBeNull();
  });

  it("'flake': offers, then leaves if you don't take it", () => {
    const done = stepRoom(crewRacing(crewAs("flake")), OVER, 20_000).room!;
    const { offerAt, leaveAt } = crewOf(done).crew!;
    expect(leaveAt!).toBeGreaterThan(offerAt!);
    const offered = stepRoom(done, { kind: "tick" }, offerAt!).room!;
    expect(crewOf(offered).rematch).toBe(true);
    expect(nextAlarm(offered)).toBe(leaveAt);
    expect(stepRoom(offered, { kind: "tick" }, leaveAt!).room).toBeNull();
  });

  it("anyone leaving an open room closes it for both: no waiting for a new driver", () => {
    const humans = run(createRoom("50002", OPEN, 0), [join(havoc), 0], [join(jay), 1000]).room!;
    const step = stepRoom(humans, say("jay", { type: "leave" }), 2000);
    expect(step.room).toBeNull();
    expect(types(step, "havoc")).toEqual(["notice", "closed"]);
    expect(stepRoom(crewLobby(), say("havoc", { type: "leave" }), 2000).room).toBeNull(); // only the crew driver left
  });

  it("an open room never moves tier, even for the host in the pit lane", () => {
    const humans = run(createRoom("50003", OPEN, 0), [join(havoc), 0], [join(jay), 1000]).room!;
    const raced = run(humans, [say("havoc", { type: "ready" }), 1500], [say("jay", { type: "ready" }), 1600]).room!;
    const result = stepRoom(raced, { kind: "raceOver", outcome: { winner: 0, timesS: [6.4, 6.9], marginM: 3, wear: [{ engine: 1, tires: 1 }, { engine: 1, tires: 1 }] } }, 20_000).room!;
    const elite = roster.find((c) => c.tier === "elite")!.id;
    expect(stepRoom(result, say("havoc", { type: "car", carId: elite }), 21_000).out[0]?.msg).toEqual({ type: "error", code: "wrong_tier" });
  });

describe("Kami: cars open with your best rank ever", () => {
  const KAMI = { ...SETTINGS, tier: "kami" } as const;
  const none = { engine: 0, tires: 0 };
  const result = () => stepRoom(racing(), { kind: "raceOver", outcome: { winner: 0, timesS: [7.4, 7.7], marginM: 3, wear: [none, none] } }, 15000).room!;
  const wanted = { ...havoc, carId: "ferrari-enzo", peak: "WANTED" } as const;

  it("a locked Kami car can't join; your best rank opens it", () => {
    const shut = stepRoom(createRoom("60001", KAMI, 0), { kind: "join", joining: { ...havoc, carId: "ferrari-enzo" } }, 0);
    expect(shut.out[0]?.msg).toEqual({ type: "error", code: "rank_locked" });
    const open = stepRoom(createRoom("60001", KAMI, 0), { kind: "join", joining: wanted }, 0);
    expect(open.room?.players[0]?.peak).toBe("WANTED");
  });

  it("an OUTLAW peak opens the OUTLAW cars, not the WANTED ones", () => {
    const outlaw = { ...havoc, carId: "mclaren-720s", peak: "OUTLAW" } as const;
    expect(stepRoom(createRoom("60002", KAMI, 0), { kind: "join", joining: outlaw }, 0).room?.players).toHaveLength(1);
    const r = stepRoom(createRoom("60002", KAMI, 0), { kind: "join", joining: outlaw }, 0).room!;
    expect(stepRoom(r, say("havoc", { type: "car", carId: "ferrari-enzo" }), 100).out[0]?.msg).toEqual({ type: "error", code: "rank_locked" });
  });

  it("the host can't move the room to Kami when the guest has nothing there", () => {
    const step = stepRoom({ ...result(), players: result().players.map((p) => (p.playerId === "havoc" ? { ...p, peak: "WANTED" as const } : p)) },
      say("havoc", { type: "car", carId: "ferrari-enzo" }), 16000);
    expect(step.out[0]?.msg).toEqual({ type: "error", code: "rank_locked" });
  });
});
});
