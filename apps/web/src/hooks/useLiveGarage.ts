import { create } from "zustand";
import type { GarageReport, Service } from "@redline/shared";
import { fetchGarage, repairCar } from "../live/api";
import { useLiveRoom } from "./useLiveRoom";

// Your live garage for the desktop right panel, with LIVE on and no room open: every car's condition and your
// live balance, from the server. Fixing from the panel pays from your live wallet, like the pit lane.

type LiveGarageState = {
  readonly report: GarageReport | null; // null until loaded (or the garage couldn't be read)
  readonly busy: boolean; // a request is on its way: the tiles wait
  readonly load: () => Promise<void>;
  readonly fix: (carId: string, service: Service) => Promise<void>;
};

// The header's live wallet follows the garage's balance (a repair spends from it).
const share = (report: GarageReport): void => useLiveRoom.setState({ wallet: report.balance });

export const useLiveGarage = create<LiveGarageState>()((set, get) => ({
  report: null,
  busy: false,

  load: async () => {
    const res = await fetchGarage();
    if (res.ok) set({ report: res.value });
  },

  fix: async (carId, service) => {
    if (get().busy) return; // a double tap: the first repair is already going
    set({ busy: true });
    const res = await repairCar({ carId, services: [service] });
    set({ busy: false });
    if (!res.ok) return;
    set({ report: res.value });
    share(res.value);
  },
}));
