import { activeRoster, canDrive, type Tier } from "@redline/shared";
import { useLiveMode } from "../../hooks/useLiveMode";
import { TIER_LABELS } from "../../game/races";
import { useAccount } from "../../hooks/useAccount";
import { pick, type PickerProps } from "./pick";

const TIERS: readonly Tier[] = ["street", "sport", "elite", "kami"];

// Cars grouped by tier, A to Z inside each group. Built once: the roster never changes.
const CARS_BY_TIER = TIERS.map((tier) => ({
  tier,
  cars: activeRoster.filter((c) => c.tier === tier).sort((a, b) => a.displayName.localeCompare(b.displayName)),
}));

type CarSelectProps = PickerProps & {
  readonly short?: boolean; // names only (the RACE tab, where the wrench sits beside it); otherwise name · engine
  readonly allOpen?: boolean; // Beat My Run: every car open, LIVE on or off (no money, wear or rank on it)
};

// Every car, by tier. Offline every car is open. With LIVE on, rank-locked cars (Kami, boosted versions) open with
// your best rank ever: the ones you haven't opened are greyed out and can't be picked, with the rank that opens
// them ("Ferrari Enzo · 🔒 WANTED"). It's the phone's own picker, so a lock is words, not colours.
// Beat My Run passes allOpen: anyone can race a run in any car.
export const CarSelect = ({ config, onChange, disabled, short = false, allOpen = false }: CarSelectProps) => {
  const peak = useAccount((s) => s.me?.peak ?? "ROOKIE");
  const live = useLiveMode((s) => s.live); // locks are for live races only
  return (
    <select
      value={config.carId}
      disabled={disabled}
      onChange={(e) => pick(e, { ...config, carId: e.currentTarget.value }, onChange)}
    >
      {CARS_BY_TIER.map(({ tier, cars }) => (
        <optgroup key={tier} label={TIER_LABELS[tier]}>
          {cars.map((car) => {
            const open = allOpen || !live || canDrive(car, peak);
            const name = short ? car.displayName : `${car.displayName} · ${car.engineName}`;
            return (
              <option key={car.id} value={car.id} disabled={!open}>
                {open ? name : `${car.displayName} · 🔒 ${car.unlock ?? ""}`}
              </option>
            );
          })}
        </optgroup>
      ))}
    </select>
  );
};
