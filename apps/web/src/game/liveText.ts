import { potFor, roster, type CloseReason, type OpenStake, type Tier, type LiveResult, type RoomNotice, type RoomSettings, type Service } from "@redline/shared";
import type { LiveError } from "../hooks/useLiveRoom";
import type { Verdict } from "./effects";
import type { FeedEntry } from "./feed";
import { DIFFICULTY_OPTIONS, DISTANCES } from "./races";

// Words for live rooms.

const distanceLabel = (meters: number): string => DISTANCES.find((d) => d.meters === meters)?.label ?? `${Math.round(meters)} m`;
const difficultyLabel = (value: string): string => DIFFICULTY_OPTIONS.find((d) => d.value === value)?.label ?? value;
export const TIER_NAMES = { street: "Street", sport: "Sport", elite: "Elite", kami: "Kami" } as const;

// "¼ mile · Sport · Sport cars · 100 CR each" · an open room leaves the difficulty out: "¼ mile · Sport cars · 50 CR each"
export const termsLine = (s: RoomSettings): string =>
  s.open
    ? `${distanceLabel(s.finishM)} · ${TIER_NAMES[s.tier]} cars · ${s.stake} CR each`
    : `${distanceLabel(s.finishM)} · ${difficultyLabel(s.difficulty)} · ${TIER_NAMES[s.tier]} cars · ${s.stake} CR each`;

// OPEN MATCH on the RACE tab: "¼ mile · Sport cars · pot 95" (open races are always ¼ mile)
export const openRulesLine = (tier: Tier, stake: OpenStake): string => `¼ mile · ${TIER_NAMES[tier]} cars · pot ${potFor(stake)}`;

// RANKED's entry step: "¼ mile · Sport cars · a crew driver if nobody's on"
export const rankedLine = (tier: Tier): string => `¼ mile · ${TIER_NAMES[tier]} cars · a crew driver if nobody's on`;

// The search box's head: "OPEN MATCH · SPORT · 50 CR"
export const openSearchHead = (tier: Tier, stake: OpenStake): string => `OPEN MATCH · ${TIER_NAMES[tier].toUpperCase()} · ${stake} CR`;

// FIND RACE didn't go through.
export const matchErrorText = (error: "cant_afford" | "network"): string =>
  error === "cant_afford" ? "Not enough live credits for this stake" : "Couldn't reach the server. Try again.";

// "¼ mile · Sport · 100 CR": the creator's picks, on CREATE ROOM
export const picksLine = (finishM: number, difficulty: string, stake: number): string =>
  `${distanceLabel(finishM)} · ${difficultyLabel(difficulty)} · ${stake} CR`;

// "¼ mile · Sport · 100 CR each · pot 190": the live sheet's line above RACE A FRIEND
export const rulesLine = (finishM: number, difficulty: string, stake: number): string =>
  `${picksLine(finishM, difficulty, stake)} each · pot ${potFor(stake)}`;

export const carName = (carId: string): string => roster.find((c) => c.id === carId)?.displayName ?? carId;

export const liveErrorText = (error: LiveError): string => {
  switch (error) {
    case "no_room":
    case "not_found":
      return "No room with that code. Check the digits with your friend.";
    case "room_full":
      return "That room already has two drivers.";
    case "wrong_tier":
      return "That car isn't in this room's tier.";
    case "cant_afford":
      return "Not enough live credits for this room's stake.";
    case "car_broken":
      return "That car needs repairs before it can race.";
    case "car_locked":
      return "One car change per pit stop. Race to change again.";
    case "rank_locked":
      return "That Kami car opens at a higher rank. Climb and it's yours for good.";
    case "network":
      return "Couldn't reach the server. Check your connection.";
    case "bad_message":
    case "not_now":
      return "Something went out of sync. Try again.";
  }
};

// ── Notices: shown in the banner over the track and kept in the trackside feed ──

// What each pit job is called once it's done.
const SERVICE_DONE: Record<Service, string> = {
  rebuild: "engine rebuilt",
  patch: "engine patched",
  newTires: "new tires",
  usedTires: "used tires",
};

// One line per thing that happened in the room. rival: the other driver's name, for your own changes.
export const noticeEntry = (notice: RoomNotice, rival: string): FeedEntry => {
  switch (notice.kind) {
    case "left":
      return {
        title: `${notice.name} left the room${notice.paid > 0 ? ` · +${notice.paid} CR` : ""}`,
        detail: notice.roomClosed ? "Room closed · back to the live panel" : "Share the link or leave · room closes in 1:30",
        tone: "warn",
      };
    case "joined":
      return { title: `${notice.name} joined the room`, detail: "Race starts when you're both ready", tone: "good" };
    case "switched": {
      const tier = notice.tier ? `Room is now ${TIER_NAMES[notice.tier].toLowerCase()}` : null;
      if (notice.byYou) {
        return { title: `You switched to ${carName(notice.carId)}`, detail: tier ? `${tier} · ${rival} was told` : `${rival} was told`, tone: "rival" };
      }
      const moved = notice.yourCarId ? ` · you're in the ${carName(notice.yourCarId)}` : "";
      return { title: `${notice.name} switched to ${carName(notice.carId)}`, detail: tier ? `${tier}${moved}` : "Rematch offers reset", tone: "rival" };
    }
    case "pitted":
      return notice.byYou
        ? { title: `Pit stop · ${SERVICE_DONE[notice.service]}`, detail: "Paid from your live wallet" }
        : { title: `${notice.name} pitted · ${SERVICE_DONE[notice.service]}`, detail: "Rematch offers reset", tone: "rival" };
  }
};

export const CLOSED_ENTRY: Record<Exclude<CloseReason, "host_left">, FeedEntry> = {
  expired: { title: "Room closed", detail: "Nobody joined in time", tone: "warn" },
  no_rematch: { title: "Room closed", detail: "No rematch in time · back to the live panel", tone: "warn" },
  replaced: { title: "Opened in another tab", detail: "This tab left the room", tone: "warn" },
};

export const LOST_ENTRY: FeedEntry = { title: "Lost connection to the room", detail: "Back to the live panel", tone: "bad" };

// "Kohl wants a rematch": banner and trackside line when the other driver offers one.
export const rematchEntry = (name: string): FeedEntry => ({ title: `${name} wants a rematch`, detail: "Accept or decline on BACK TO MATCH", tone: "good" });

// "PIT LANE · 1,190 CR" and friends: credits with a thousands comma.
export const credits = (n: number): string => `${n.toLocaleString("en-US")} CR`;

// A countdown as m:ss ("0:58", "9:41"). Rounds up, so it reads 0:01 until the very end.
export const mmss = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// ── A live result in words (screen 1, styled like the offline results sheet) ──

export type LiveResultText = {
  readonly title: string; // VICTORY · DEFEAT · NO FINISH
  readonly tone: "win" | "loss"; // result-head colours
  readonly time: string; // "6.412s", or "DNF"
  readonly margin: string; // "0.043s AHEAD OF JAY"
  readonly money: string; // "+190 CR" · "−100 CR" · "±0 CR"
  readonly moneyTone: "gain" | "loss"; // result-money colours
  readonly moneyLine: string; // "YOU TAKE THE POT" · "JAY TAKES THE POT" · "STAKES RETURNED"
};

// Everything here comes from the server's result: its times, not this phone's.
export const liveResultText = (result: LiveResult, seat: number, rival: string, stake: number): LiveResultText => {
  const name = rival.toUpperCase();
  const mine = result.timesS[seat] ?? null;
  const theirs = result.timesS.find((_, i) => i !== seat) ?? null;
  const time = mine === null ? "DNF" : `${mine.toFixed(3)}s`;
  if (result.winner === null) {
    return { title: "NO FINISH", tone: "loss", time, margin: "NOBODY FINISHED", money: "±0 CR", moneyTone: "gain", moneyLine: "STAKES RETURNED" };
  }
  const won = result.winner === seat;
  const margin = result.forfeit
    ? won ? `${name} LEFT · WIN BY FORFEIT` : "YOU LEFT · FORFEIT"
    : mine === null ? "YOU DID NOT FINISH"
    : theirs === null ? `${name} DID NOT FINISH`
    : `${Math.abs(mine - theirs).toFixed(3)}s ${won ? "AHEAD OF" : "BEHIND"} ${name}`;
  return {
    title: won ? "VICTORY" : "DEFEAT",
    tone: won ? "win" : "loss",
    time,
    margin,
    money: won ? `+${result.paid} CR` : `−${stake - result.paid} CR`, // a loss to a crew driver gives half back
    moneyTone: won ? "gain" : "loss",
    moneyLine: won ? "YOU TAKE THE POT" : `${name} TAKES THE POT`,
  };
};

// The car check's "...worn from your last 4 races": races since its last repair. None counted yet: nothing.
export const wornSince = (races: number): string =>
  races === 0 ? "" : ` from your last ${races === 1 ? "race" : `${races} races`}`;

// The referee's verdict over the track: "VICTORY" / "WON BY 3.4 m · 7.452s".
export const verdictFor = (result: LiveResult, seat: number, rival: string): Verdict => {
  if (result.winner === null) return { title: "NO FINISH", detail: "STAKES RETURNED", won: false };
  const won = result.winner === seat;
  const mine = result.timesS[seat];
  const detail = result.forfeit
    ? `${rival.toUpperCase()} LEFT · WIN BY FORFEIT`
    : `${won ? "WON" : "LOST"} BY ${result.marginM.toFixed(1)} m${mine == null ? "" : ` · ${mine.toFixed(3)}s`}`;
  return { title: won ? "VICTORY" : "DEFEAT", detail, won };
};