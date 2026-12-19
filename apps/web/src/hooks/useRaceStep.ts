import { create } from "zustand";

// RACE on the RACE tab opens an entry step in the same spot (the drawer on a phone, the left panel on
// desktop), in place of the tabs, like the car check: RANKED picks 50 or 100 CR, PRIVATE picks the rules
// and any entry up to your credits. ← BACK returns to the tabs.
export type RaceStep = "ranked" | "private";

type RaceStepState = {
  readonly step: RaceStep | null; // null: the tabs are showing
  readonly privateStake: number; // PRIVATE's slider: what the room you create costs each driver
  readonly open: (step: RaceStep) => void;
  readonly back: () => void;
  readonly setPrivateStake: (stake: number) => void;
};

export const useRaceStep = create<RaceStepState>()((set) => ({
  step: null,
  privateStake: 50,
  open: (step) => set({ step }),
  back: () => set({ step: null }),
  setPrivateStake: (privateStake) => set({ privateStake }),
}));
