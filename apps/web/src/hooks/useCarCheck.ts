import { create } from "zustand";
import { needsCarCheck, garageCar, type GarageReport, type Service } from "@redline/shared";
import { fetchGarage, repairCar } from "../live/api";
import { useLiveGarage } from "./useLiveGarage";
import { useLiveRoom } from "./useLiveRoom";

// The car check before going live: only when your car's engine or tires are under 75%.
// Reads your live garage from the server, and fixes from there (paid from your live wallet).

type CarCheckState = {
  readonly carId: string | null; // the car being checked; null: the check isn't showing
  readonly pit: boolean; // opened from the wrench (any time, DONE to leave) rather than before going live
  readonly report: GarageReport | null;
  readonly busy: boolean; // a garage request is on its way: buttons wait
  // Before going live: true if the car check opened (the car is worn), false to go straight on.
  readonly check: (carId: string) => Promise<boolean>;
  // One part, or FIX BOTH as one request. True when it went through.
  readonly fix: (services: readonly Service[]) => Promise<boolean>;
  readonly close: () => void;
  // The wrench: the same tiles for this car whatever its condition. False if the garage couldn't be read.
  readonly openPit: (carId: string) => Promise<boolean>;
};

// The header's live wallet follows the garage's balance (a repair spends from it), and so does the desktop
// right panel's garage.
const syncWallet = (report: GarageReport): void => {
  useLiveRoom.setState({ wallet: report.balance });
  useLiveGarage.setState({ report });
};

export const useCarCheck = create<CarCheckState>()((set, get) => ({
  carId: null,
  pit: false,
  report: null,
  busy: false,

  check: async (carId) => {
    if (get().busy) return true; // a double tap: the first one is already checking
    set({ busy: true });
    const res = await fetchGarage();
    set({ busy: false });
    // Couldn't read the garage: don't hold the player up. The room still turns away a broken car.
    if (!res.ok) return false;
    syncWallet(res.value);
    if (!needsCarCheck(garageCar(res.value, carId))) return false;
    set({ carId, report: res.value, pit: false });
    return true;
  },

  fix: async (services) => {
    const { carId, busy } = get();
    if (!carId || busy) return false;
    set({ busy: true });
    const res = await repairCar({ carId, services });
    if (!res.ok) {
      set({ busy: false });
      return false;
    }
    syncWallet(res.value);
    set({ busy: false, report: res.value });
    return true;
  },

  close: () => set({ carId: null, report: null, pit: false }),

  openPit: async (carId) => {
    if (get().busy) return false;
    set({ busy: true });
    const res = await fetchGarage();
    set({ busy: false });
    if (!res.ok) return false;
    syncWallet(res.value);
    set({ carId, report: res.value, pit: true });
    return true;
  },
}));
