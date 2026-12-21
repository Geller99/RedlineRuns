import { create } from "zustand";
import { checkRun, ghostSetup, parseDriverName, type BestRun, type BestRunResult, type InputLog, type RaceSetup, type RunCheck } from "@redline/shared";
import type { RaceReport } from "../game/report";
import { fetchBest, postBestRun } from "../live/api";
import { useAccount } from "./useAccount";
import { useReplay } from "./useReplay";

// Beat My Run from the browser's side. Two jobs:
// 1. Your own link (BestShare): BEAT MY RUN on the RACE tab opens it in place of the tabs.
// 2. Racing someone's best (BestEntry → the ghost race → BestWon/BestLost): from a /bmr/name link, or
//    BEAT JAY'S RUN on a profile or in FOR YOU. Your run goes to the server, which replays it and tells them.
// No money, no wear, no rank: the offline bank and the live garage never hear about these races.

export type BestStatus = "loading" | "missing" | "entry" | "racing" | "result";

type BestState = {
  readonly status: BestStatus | null; // null: not racing anyone's best
  readonly ownerName: string; // whose best (as typed in the link until it loads, then their real name)
  readonly best: BestRun | null;
  readonly carId: string;
  readonly guestName: string; // signed out: the name the owner sees (kept on this device)
  readonly setup: RaceSetup | null; // the race on the track; a new one for each RACE / RACE AGAIN
  readonly check: RunCheck | null; // your last run, as this phone timed it (the server's check replaces it)
  readonly server: BestRunResult | null; // the server's check, and the run's id
  readonly report: RaceReport | null; // your launch and shifts, for accuracy and RACE REPORT
  readonly sharing: string | null; // your own name while BestShare is open
  readonly shareBest: BestRun | null; // your own run, for the card on BestShare
  readonly open: (name: string, carId: string) => Promise<void>;
  readonly close: () => void;
  readonly setCar: (carId: string) => void;
  readonly pit: () => void;
  readonly setGuestName: (name: string) => void;
  readonly race: () => void;
  readonly finish: (taps: InputLog, report: RaceReport | null) => Promise<void>;
  readonly openShare: (name: string) => Promise<void>;
  readonly closeShare: () => void;
};

const NAME_KEY = "redline.guestName";
const savedName = (): string => {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return ""; // storage blocked (private mode): type it each time
  }
};

const CLEAR = { status: null, best: null, setup: null, check: null, server: null, report: null } as const;

export const useBest = create<BestState>()((set, get) => ({
  ...CLEAR,
  ownerName: "",
  carId: "",
  guestName: savedName(),
  sharing: null,
  shareBest: null,

  // Open someone's best: load the run, then the entry screen (name, car, RACE).
  open: async (name, carId) => {
    useReplay.getState().close(); // from FOR YOU: the track is the best race's now
    set({ ...CLEAR, status: "loading", ownerName: name, carId, sharing: null });
    const res = await fetchBest(name);
    if (get().ownerName !== name || get().status !== "loading") return; // closed, or another link opened meanwhile
    // The ghost waits at the line beside your car while you pick.
    set(res.ok ? { status: "entry", best: res.value, ownerName: res.value.ownerName, setup: ghostSetup(res.value, carId) } : { status: "missing" });
  },

  close: () => set({ ...CLEAR }),

  // A new car: back at the line in it (from the result screen too).
  setCar: (carId) => {
    const { best, status } = get();
    if (status === "racing") return;
    set(best ? { carId, setup: ghostSetup(best, carId), status: "entry" } : { carId });
  },

  // CHANGE on the result: back to the entry screen (car picker, RACE) with the ghost waiting at the line.
  pit: () => {
    const { best, carId } = get();
    if (!best) return;
    set({ status: "entry", setup: ghostSetup(best, carId), check: null, server: null, report: null });
  },

  setGuestName: (guestName) => {
    set({ guestName });
    try {
      localStorage.setItem(NAME_KEY, guestName);
    } catch {}
  },

  // RACE / RACE AGAIN: a fresh race against the same ghost. A new setup object restarts the canvas.
  race: () => {
    const { best, carId } = get();
    if (!best || !carId) return;
    set({ status: "racing", setup: ghostSetup(best, carId), check: null, server: null, report: null });
  },

  // The canvas finished: time it here at once (same sim, same answer), then send it for the server's check.
  finish: async (taps, report) => {
    const { best, carId, guestName } = get();
    if (!best) return;
    set({ status: "result", check: checkRun(best, carId, taps), report });
    const signedIn = useAccount.getState().status === "signedIn";
    const res = await postBestRun(best.ownerName, { name: signedIn ? null : (parseDriverName(guestName) ?? null), carId, taps });
    if (res.ok && get().best === best) set({ server: res.value, check: res.value });
  },

  // BEAT MY RUN: your link and your run, in place of the tabs.
  openShare: async (name) => {
    set({ sharing: name, shareBest: null });
    const res = await fetchBest(name);
    if (res.ok && get().sharing === name) set({ shareBest: res.value });
  },

  closeShare: () => set({ sharing: null, shareBest: null }),
}));

// Is a guest name good enough to race with? (Signed in, your account's name is used instead.)
export const guestNameOk = (name: string): boolean => parseDriverName(name) !== null;
