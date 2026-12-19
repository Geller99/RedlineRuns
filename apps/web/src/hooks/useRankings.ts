import { useEffect } from "react";
import { create } from "zustand";
import { RANKING_DISTANCES, type RankingDistance, type Rankings } from "@redline/shared";
import { fetchRankings } from "../live/api";

// RANKINGS: QUICKEST TODAY at the distance picked (¼ mile first). "Updated live" = reloaded every 15 s
// while the tab is open and the page is visible. All three distances are loaded when the tab opens and kept, so switching
// between ⅛, ¼ and ½ mile shows the list at once (no empty flash), then quietly refreshes it.

const RANKINGS_POLL_MS = 15_000;

type RankingsState = {
  readonly distance: RankingDistance;
  readonly byDistance: Partial<Record<RankingDistance, Rankings>>; // the last list loaded for each distance
  readonly rankings: Rankings | null; // the picked distance's list; null only before its first load
  readonly failed: boolean;
  readonly setDistance: (distance: RankingDistance) => void;
  readonly load: (distance?: RankingDistance) => Promise<void>;
};

export const useRankings = create<RankingsState>()((set, get) => ({
  distance: "quarter",
  byDistance: {},
  rankings: null,
  failed: false,

  // Switch at once to what we already have for that distance, and refresh it in the background.
  setDistance: (distance) => {
    if (distance === get().distance) return;
    set({ distance, rankings: get().byDistance[distance] ?? null, failed: false });
    void get().load(distance);
  },

  // Loads one distance (the picked one by default) and keeps it. Only the picked one is shown.
  load: async (distance = get().distance) => {
    const res = await fetchRankings(distance);
    if (!res.ok) {
      if (get().distance === distance) set({ failed: true });
      return;
    }
    const byDistance = { ...get().byDistance, [distance]: res.value };
    set(get().distance === distance ? { byDistance, rankings: res.value, failed: false } : { byDistance });
  },
}));

// Called by the RANKINGS tab: every distance now, then the picked one every 15 s until the tab closes.
// While the browser tab is hidden it doesn't ask; it catches up the moment the page is back.
export const useRankingsPolling = (): void => {
  useEffect(() => {
    const { load } = useRankings.getState();
    for (const d of RANKING_DISTANCES) void load(d.key);
    const tick = () => !document.hidden && void useRankings.getState().load();
    const id = setInterval(tick, RANKINGS_POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
};
