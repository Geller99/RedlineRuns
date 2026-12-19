import { create } from "zustand";
import {
  roster,
  activeRoster,
  type ClientMessage,
  type CreateRoomRequest,
  type ErrorCode,
  type LiveResult,
  type RacerSetup,
  type RoomInfo,
  type RoomView,
  type ServerMessage,
} from "@redline/shared";
import type { FeedEntry } from "../game/feed";
import type { RaceReport } from "../game/report";
import { CLOSED_ENTRY, LOST_ENTRY, noticeEntry, rematchEntry } from "../game/liveText";
import { bestSample, sampleFrom, type ClockSample } from "../live/clock";
import { connect, readRoomMessage, roomPath, type Connection } from "../live/connection";
import { markHeard, pushOppTap, resetRemote } from "../live/remote";
import { useAccount } from "./useAccount";
import { useBanner } from "./useBanner";
import { useBests } from "./useBestTimes";
import { useLiveGears } from "./useLiveGears";
import { useLivePit } from "./useLivePit";
import { useLiveRace } from "./useLiveRace";
import { useTrackside } from "./useTrackside";

// The live room, as the game sees it: connection status, the latest room from the server,
// the race start and result, the clock offset and your live wallet. Components read it like any hook;
// the race loop reaches it with useLiveRoom.getState().

// ended: turned away at the door (the error says why). Leaving or losing a room goes straight back to idle.
export type LiveStatus = "idle" | "connecting" | "open" | "reconnecting" | "ended";

export type LiveStart = {
  readonly seed: string;
  readonly startAt: number; // server time (ms) the countdown begins
  readonly racers: readonly RacerSetup[];
};

// Everything that can go wrong, as shown to the player: the server's codes plus our own.
export type LiveError = ErrorCode | "network" | "no_room";

// Your record for this car, distance and difficulty, checked against the server's time for you.
export type LiveBest = {
  readonly bestS: number | null;
  readonly newBest: boolean;
};

type LiveRoomState = {
  readonly status: LiveStatus;
  readonly code: string | null;
  readonly room: RoomView | null;
  readonly start: LiveStart | null;
  readonly result: LiveResult | null; // the last race's verdict, until the next start or you leave the room
  readonly resultSeat: number; // your seat in that race (result.winner is a seat)
  readonly rivalName: string; // who you raced, kept for after they've left
  readonly resultStake: number; // what each driver put in
  readonly resultBest: LiveBest; // NEW BEST, or your best so far, on the result screen
  readonly ownReport: RaceReport | null; // your shifts and launch from this phone's run: accuracy and RACE REPORT
  readonly matchView: boolean; // false: the result screen (screen 1) · true: BACK TO MATCH (screen 2)
  readonly error: LiveError | null; // the last thing that went wrong
  readonly clock: ClockSample | null;
  readonly wallet: number | null; // live credits; null until loaded
  readonly loadWallet: () => Promise<void>;
  readonly create: (request: CreateRoomRequest) => Promise<void>;
  readonly joinByCode: (code: string, preferredCarId: string) => Promise<void>;
  readonly join: (code: string, carId: string) => void;
  readonly send: (msg: ClientMessage) => void;
  readonly leave: () => void;
  readonly setOwnReport: (report: RaceReport | null) => void; // the race canvas, when your car crosses the line
  readonly showMatch: () => void; // BACK TO MATCH
};

const NO_BEST: LiveBest = { bestS: null, newBest: false };
const CLEAR = {
  code: null, room: null, start: null, result: null, resultSeat: 0, rivalName: "", resultStake: 0,
  resultBest: NO_BEST, ownReport: null, matchView: false, error: null, clock: null,
} as const;
const PINGS = 5; // clock-sync round trips on every (re)connect
const PING_GAP_MS = 150;

// Your car if it fits the room's tier, otherwise the first car of that tier (A to Z). Changeable in the lobby.
const carForTier = (preferredCarId: string, tier: RoomInfo["settings"]["tier"]): string => {
  const preferred = roster.find((c) => c.id === preferredCarId);
  if (preferred?.tier === tier) return preferred.id;
  const cars = activeRoster.filter((c) => c.tier === tier).sort((a, b) => a.displayName.localeCompare(b.displayName));
  const first = cars.find((c) => !c.unlock) ?? cars[0]; // a car without a rank lock if the tier has one
  return first?.id ?? preferredCarId;
};

// The socket lives outside the store: it's not something to render.
let connection: Connection | null = null;

// Tell the player: banner over the track, and the same line in the trackside feed.
const announce = (entry: FeedEntry): void => {
  useBanner.getState().show(entry);
  useTrackside.getState().post(entry);
};

// Clock sync: a ping the server answers with its time (see clock.ts).
const ping = (conn: Connection): void => conn.send({ type: "ping", sentAt: Date.now() });

export const useLiveRoom = create<LiveRoomState>()((set, get) => {
  // Out of the room for good: drop the socket quietly and go back to the live panel.
  const backToPanel = (): void => {
    const conn = connection;
    connection = null; // first, so this socket's own "ended" is ignored
    conn?.close();
    useLiveRace.getState().clear(); // the garage goes back to your offline car
    useLiveGears.getState().clear();
    useLivePit.getState().hide(); // next room starts on its result, not the pit lane
    set({ ...CLEAR, status: "idle" });
    void get().loadWallet();
  };

  // Records the server's time for you (the referee's, not this phone's) against your best for the car you raced.
  const bestAfter = (timeS: number | null | undefined): LiveBest => {
    const { start, resultSeat, room } = get();
    const carId = start?.racers[room?.you ?? resultSeat]?.carId;
    if (!carId || !room) return NO_BEST;
    const key = { carId, distanceM: room.settings.finishM, difficulty: room.settings.difficulty };
    const bests = useBests.getState();
    const before = bests.bestFor(key);
    if (timeS == null) return { bestS: before, newBest: false };
    const newBest = bests.record(key, timeS);
    return { bestS: newBest ? timeS : before, newBest };
  };

  // Every message from the server lands here.
  const handle = (msg: ServerMessage): void => {
    switch (msg.type) {
      case "room": {
        // The other driver just offered a rematch: tell them it's there to accept.
        const before = get().room;
        const rival = msg.room.players.find((_, i) => i !== msg.room.you);
        const offeredBefore = before?.players.find((_, i) => i !== before.you)?.rematch ?? false;
        if (msg.room.phase === "result" && rival?.rematch && !offeredBefore) announce(rematchEntry(rival.name));
        if (msg.room.phase === "lobby") useLivePit.getState().hide(); // someone new joined: the lobby takes over
        set({ room: msg.room, wallet: msg.room.credits, error: null });
        return;
      }
      case "pong":
        set({ clock: bestSample(get().clock, sampleFrom(msg.sentAt, msg.serverNow, Date.now())) });
        return;
      case "probe":
        connection?.send({ type: "echo", at: msg.at }); // straight back: the server is timing this round trip
        return;
      case "start":
        resetRemote(); // a fresh race: no leftover taps from the last one
        useLivePit.getState().hide(); // out of the pit lane and onto the line
        set({ start: { seed: msg.seed, startAt: msg.startAt, racers: msg.racers }, result: null, ownReport: null, matchView: false });
        return;
      case "result": {
        // Remember who you were and who you raced: the room can change (or close) while the result is up.
        const room = get().room;
        const rival = room?.players.find((_, i) => i !== room.you)?.name ?? "Rival";
        const resultStake = room?.settings.stake ?? 0;
        const seat = room?.you ?? 0;
        // No clear here: the garage keeps this race's wear line and engine temp up, like an offline result.
        // The condition tiles already show the server's numbers; the next race on the line or leaving the room clears it.
        set({ result: msg.result, resultSeat: seat, rivalName: rival, resultStake, resultBest: bestAfter(msg.result.timesS[seat]), matchView: false, wallet: msg.result.credits });
        return;
      }
      case "oppTap":
        pushOppTap(msg.input); // the race loop drains these every frame
        return;
      case "oppBeat":
        markHeard(); // they're still there: their car stays solid
        return;
      case "notice": {
        // "Jay left the room", "Havoc switched to Lexus LFA", "Jay pitted · new tires"...
        const room = get().room;
        const rival = room?.players.find((_, i) => i !== room.you)?.name ?? get().rivalName;
        announce(noticeEntry(msg.notice, rival || "Your rival"));
        return;
      }
      case "closed":
        // host_left was already announced by its notice; the others get their own line
        if (msg.reason !== "host_left") announce(CLOSED_ENTRY[msg.reason]);
        backToPanel();
        return;
      case "error":
        set({ error: msg.code });
        return;
      default: {
        const unhandled: never = msg; // a new server message type won't compile until it's handled here
        return unhandled;
      }
    }
  };

  return {
    status: "idle",
    ...CLEAR,
    wallet: null,

    // Your live credits before you're in a room: the account's CR balance. Signed out: none.
    loadWallet: async () => {
      const me = await useAccount.getState().load();
      set({ wallet: me ? me.balance : null });
    },

    // POST /api/rooms, then join the room we just made.
    create: async (request) => {
      set({ ...CLEAR, status: "connecting" });
      try {
        const res = await fetch("/api/rooms", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request),
        });
        if (!res.ok) throw new Error(`create room: ${res.status}`);
        const { code } = (await res.json()) as { code: string };
        get().join(code, request.carId);
      } catch {
        set({ status: "ended", error: "network" });
      }
    },

    // Look the room up first, so we can bring a car from its tier. Then join.
    joinByCode: async (code, preferredCarId) => {
      set({ ...CLEAR, status: "connecting" });
      try {
        const res = await fetch(`/api/rooms/${code}`);
        if (res.status === 404) return set({ status: "ended", error: "no_room" });
        if (!res.ok) throw new Error(`room info: ${res.status}`);
        const info = (await res.json()) as RoomInfo;
        get().join(code, carForTier(preferredCarId, info.settings.tier));
      } catch {
        set({ status: "ended", error: "network" });
      }
    },

    join: (code, carId) => {
      connection?.close(); // one room at a time
      set({ ...CLEAR, status: "connecting", code });

      const conn: Connection = connect(roomPath(code), {
        onOpen: () => {
          if (connection !== conn) return; // an older socket we've since replaced
          set({ status: "open" });
          // On a reconnect, rejoin with the car you picked in the lobby, not the one you came in with.
          const room = get().room;
          const myCar = room ? room.players[room.you]?.carId : undefined;
          conn.send({ type: "join", carId: myCar ?? carId }); // who you are rides on the session cookie
          for (let i = 0; i < PINGS; i++) setTimeout(() => ping(conn), i * PING_GAP_MS);
        },
        onMessage: (msg) => {
          if (connection === conn) handle(msg);
        },
        onDrop: () => {
          if (connection === conn) set({ status: "reconnecting" });
        },
        onEnd: () => {
          if (connection !== conn) return;
          // Was in a room and the connection gave up: say so and go back to the live panel.
          if (get().room) {
            announce(LOST_ENTRY);
            backToPanel();
            return;
          }
          // Turned away at the door (room full, wrong tier...): keep the error for the dialog to show.
          connection = null;
          set((s) => ({ ...CLEAR, status: "ended", error: s.error ?? "no_room" }));
        },
      }, readRoomMessage);
      connection = conn;
    },

    send: (msg) => connection?.send(msg),

    // Tell the room, then go back to the live panel. Also how a rematch is declined or cancelled.
    // Pit lane: car changes ({ type: "car" }) and repairs ({ type: "repair" }) go through send too.
    leave: () => {
      connection?.send({ type: "leave" });
      backToPanel();
    },

    setOwnReport: (report) => set({ ownReport: report }),

    showMatch: () => set({ matchView: true }),
  };
});

// You're in (or entering) a room: the panel shows the lobby, and LIVE can't be switched off.
export const selectInRoom = (s: LiveRoomState): boolean => s.room !== null || s.status === "connecting";

// Dev only: reach the store from the browser console as `live` (try live.getState()).
if (import.meta.env.DEV) Object.assign(window, { live: useLiveRoom });