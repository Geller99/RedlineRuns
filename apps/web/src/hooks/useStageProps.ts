import { replayLead, type RaceInput } from "@redline/shared";
import { bestPill, replayPill } from "../game/bestText";
import type { Verdict } from "../game/effects";
import { mmss, verdictFor } from "../game/liveText";
import { serverNow } from "../live/clock";
import { remoteFeed, type Remote } from "../live/remote";
import type { RaceSummary } from "../game/summary";
import { guestNameOk, useBest } from "./useBest";
import { useAccount } from "./useAccount";
import { useLiveHeartbeat } from "./useLiveHeartbeat";
import { useLiveMode } from "./useLiveMode";
import { useLiveRoom } from "./useLiveRoom";
import { useLiveStage } from "./useLiveStage";
import { useReplay } from "./useReplay";
import { usePhoneLayout } from "./usePhoneLayout";
import { useTicker } from "./useTicker";
import type { RaceSession } from "./useRaceSession";

const noop = () => {};

// Everything the race canvas gets, offline or live. Keeps the choice out of App (App is layout only).
// Live: the race comes from the server's start, your taps go to the server, the opponent's come back,
// and the offline session (bank, series, garage) stays out of it.
export type StageProps = {
  readonly racing: boolean;
  readonly canvas: {
    readonly setup: RaceSession["setup"];
    readonly playerIndex: number;
    readonly started: boolean;
    readonly lineCue: string;
    readonly tag: string;
    readonly liveGarage: boolean;
    readonly onStartRequest: () => void;
    readonly onFinish: (summary: RaceSummary) => void;
    readonly onResetRequest: () => void;
    readonly abortSignal: number;
    readonly onAbort: (summary: RaceSummary) => void;
    readonly startAtMs: number | null;
    readonly remote: Remote | null;
    readonly onInput?: (input: RaceInput) => void;
    readonly verdict?: Verdict | null;
    readonly record?: boolean;
    readonly ghost?: boolean;
    readonly labels?: readonly string[];
    readonly spectate?: boolean;
    readonly trackside?: boolean;
  };
  readonly pill: string | null; // the pill over the track: "BEAT MY RUN · HAVOC 6.412" or "▶ REPLAY · VIPER VS GHOST"
};

// The cue at the top of the track with LIVE on and no race running, like the prototype.
const liveCue = (phase: string | undefined, secondsLeft: number, phone: boolean): string => {
  if (phase === "lobby") return `RACE STARTS IN ${Math.ceil(secondsLeft)}${phone ? "" : " · OR AS SOON AS YOU'RE BOTH READY"}`;
  if (phase === "waiting") return "WAITING FOR A DRIVER";
  return "PICK A MODE · PRACTICE IS OFFLINE ONLY";
};

export const useStageProps = (session: RaceSession): StageProps => {
  const live = useLiveMode((s) => s.live);
  const stage = useLiveStage();
  const send = useLiveRoom((s) => s.send);
  const liveRacing = useLiveRoom((s) => s.room?.phase === "racing");
  const room = useLiveRoom((s) => s.room);
  const clock = useLiveRoom((s) => s.clock);
  const result = useLiveRoom((s) => s.result);
  const seat = useLiveRoom((s) => s.resultSeat);
  const rival = useLiveRoom((s) => s.rivalName);
  const phone = usePhoneLayout();
  useLiveHeartbeat(); // 10 beats a second while a live race runs
  useTicker(room?.phase === "lobby" || room?.phase === "result"); // the cue counts down with the lobby or closing timer
  const best = useBest();
  const replay = useReplay((s) => s.replay);
  const replaySetup = useReplay((s) => s.setup);
  const signedIn = useAccount((s) => s.status === "signedIn");
  const secondsLeft = room?.startsAt == null ? 10 : Math.max(0, (room.startsAt - serverNow(clock)) / 1000);
  const closesIn = room?.expiresAt == null ? null : room.expiresAt - serverNow(clock);

  // A live race always wins the track. Then a feed replay, then a best race, then your own offline race.
  if (!stage && replay && replaySetup) {
    return {
      racing: false, // nobody's driving: the drawer stays up (FeedEvent)
      pill: replayPill(replay),
      canvas: {
        setup: replaySetup,
        playerIndex: replayLead(replay), // the camera follows the winner; your own car isn't in it
        started: true, // it plays as soon as it loads
        lineCue: "▶ WATCH TO SEE IT AGAIN",
        tag: "", // the pill says it
        liveGarage: false,
        onStartRequest: useReplay.getState().watch,
        onFinish: noop,
        onResetRequest: noop,
        abortSignal: 0,
        onAbort: noop,
        startAtMs: null,
        remote: null,
        record: true, // filmed, so SAVE VIDEO is ready when it ends
        labels: replay.drivers.map((d) => d.driver.name.toUpperCase()),
        spectate: true,
        trackside: false,
      },
    };
  }

  if (!stage && best.setup && best.best) {
    const ready = signedIn || guestNameOk(best.guestName); // a guest needs a name before the line takes a tap
    return {
      racing: best.status === "racing",
      pill: bestPill(best.best),
      canvas: {
        setup: best.setup,
        playerIndex: 0,
        started: best.status === "racing" || best.status === "result",
        lineCue: ready ? "TAP TRACK TO RACE THE GHOST" : "ENTER YOUR NAME TO RACE",
        tag: "", // the pill says it
        liveGarage: false, // no wear: the garage tiles stay still
        onStartRequest: () => {
          if (ready) useBest.getState().race(); // at the line, or RACE AGAIN after the finish
        },
        onFinish: (summary) => void useBest.getState().finish(summary.taps, summary.report),
        onResetRequest: noop, // R does nothing: ← on the box leaves
        abortSignal: 0,
        onAbort: noop,
        startAtMs: null,
        remote: null,
        record: true, // SHARE VIDEO
        ghost: true,
        labels: ["YOU", best.best.ownerName.toUpperCase()],
        trackside: false,
      },
    };
  }

  if (stage) {
    return {
      pill: null,
      racing: liveRacing,
      canvas: {
        setup: stage.setup,
        playerIndex: stage.playerIndex,
        started: true,
        // After the result, the cue counts the room down for both drivers.
        lineCue: !result ? "WAITING FOR THE RESULT" : closesIn === null ? "RACE OVER" : `RACE OVER · ROOM CLOSES IN ${mmss(closesIn)}`,
        tag: stage.tag,
        liveGarage: true, // the garage panel shows your live car (RightPanel swaps it in) ticking down as you drive
        onStartRequest: noop,
        // The server's referee decides the result; this phone keeps its own run for accuracy and RACE REPORT.
        onFinish: (summary) => useLiveRoom.getState().setOwnReport(summary.report),
        onResetRequest: noop, // ↻ / R can't abandon a live race: the LIVE pill does that
        abortSignal: 0,
        onAbort: noop,
        startAtMs: stage.startAtMs,
        remote: remoteFeed,
        onInput: (input) => send({ type: "tap", input }),
        verdict: result ? verdictFor(result, seat, rival) : null, // the referee's word, not this phone's sim
        record: true, // film it for SHARE VIDEO
      },
    };
  }

  return {
    pill: null,
    racing: session.phase === "racing",
    canvas: {
      setup: session.setup,
      playerIndex: 0,
      // Only while your offline race is really running. Coming back from a Beat My Run, a replay or a live room,
      // the track gets this setup again: if a finished race ("done") counted as started, a fresh race would run
      // in the background with nobody driving. And with LIVE on, practice never runs.
      started: !live && session.phase === "racing",
      // LIVE on but no race yet: the offline car stays parked at the line.
      lineCue: live ? liveCue(room?.phase, secondsLeft, phone) : session.lineCue,
      tag: live ? "LIVE · PRIVATE MATCH" : session.tag,
      liveGarage: session.daily === null, // the daily races another car: the garage panel stays still
      onStartRequest: live ? noop : session.start,
      onFinish: session.finish,
      onResetRequest: session.requestReset,
      abortSignal: session.abortSignal,
      onAbort: session.abort,
      startAtMs: null,
      remote: null,
    },
  };
};