import { activeRoster, canDrive, type Tier } from "@redline/shared";
import { useAccount } from "../hooks/useAccount";

type TierCarSelectProps = {
  readonly tier: Tier;
  readonly carId: string;
  readonly disabled: boolean;
  readonly onPick: (carId: string) => void;
};

// Cars of one tier only, A to Z: what you can race in this room.
// The host browsing another tier in the pit lane isn't in one of these cars yet: "Pick a car…" shows until they do.
// It's always live, so a rank-locked car shows its lock and can't be picked.
export const TierCarSelect = ({ tier, carId, disabled, onPick }: TierCarSelectProps) => {
  const peak = useAccount((s) => s.me?.peak ?? "ROOKIE");
  const cars = activeRoster.filter((c) => c.tier === tier).sort((a, b) => a.displayName.localeCompare(b.displayName));
  const inList = cars.some((c) => c.id === carId);
  return (
    <select
      value={inList ? carId : ""}
      disabled={disabled}
      onChange={(e) => {
        e.currentTarget.blur(); // Space shifts, it doesn't reopen the dropdown
        if (e.currentTarget.value) onPick(e.currentTarget.value);
      }}
    >
      {!inList && <option value="" disabled>Pick a car…</option>}
      {cars.map((car) => (
        <option key={car.id} value={car.id} disabled={!canDrive(car, peak)}>
          {canDrive(car, peak) ? `${car.displayName} · ${car.engineName}` : `${car.displayName} · 🔒 ${car.unlock ?? ""}`}
        </option>
      ))}
    </select>
  );
};