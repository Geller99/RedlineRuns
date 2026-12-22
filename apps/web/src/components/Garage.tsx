import { useRef } from "react";
import type { Condition, Wear } from "@redline/shared";
import type { Bank } from "../game/bank/bank";
import { wornCondition } from "../game/liveWear";
import { carById } from "../game/races";
import { useLiveRace } from "../hooks/useLiveRace";
import { useRepairShop } from "../hooks/useRepairShop";
import { GarageCard } from "./GarageCard";
import { RepairDialog } from "./RepairDialog";

type GarageProps = {
  readonly bank: Bank;
  readonly carId: string;
  readonly condition: Condition;
  readonly lastWear: Wear | null;
  readonly heat: number | null;
  readonly busy: boolean; // mid-race: no repairs
};

const sameCondition = (a: Condition, b: Condition): boolean => a.engineHealth === b.engineHealth && a.tireHealth === b.tireHealth;

// Desktop: the condition card plus the shop. While racing, the card shows live wear and temp.
export const Garage = ({ bank, carId, condition, lastWear, heat, busy }: GarageProps) => {
  const shop = useRepairShop(bank, carId);
  const live = useLiveRace((s) => s.wear); // this race's wear so far; null when no race is running
  const liveHeat = useLiveRace((s) => s.heat); // engine temp right now, while racing
  // The condition the race started from. Live, the server takes the race's wear off at the finish and sends the
  // new condition; once it differs from this, the wear is already in it and must not be taken off twice.
  const startRef = useRef(condition);
  if (!live) startRef.current = condition; // no race running: keep it current
  const counted = live !== null && !sameCondition(condition, startRef.current);
  const shown = live && !counted ? wornCondition(condition, live) : condition; // tiles tick down as you drive

  return (
    <>
      <GarageCard condition={shown} lastWear={live ?? lastWear} heat={liveHeat ?? heat} busy={busy} onRepair={shop.open} />
      <RepairDialog
        part={shop.part}
        carName={carById(carId).displayName}
        condition={condition}
        credits={bank.credits}
        onConfirm={shop.buy}
        onClose={shop.close}
      />
    </>
  );
};