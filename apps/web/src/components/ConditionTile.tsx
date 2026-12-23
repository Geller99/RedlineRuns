import type { ReactNode } from "react";
import { healthBand } from "../game/condition";
import { useDrop } from "../hooks/useDrop";

type ConditionTileProps = {
  readonly label: string;
  readonly health: number;
  readonly icon: ReactNode;
  readonly live: boolean; // a race is running: show each drop as it happens
  readonly disabled: boolean;
  readonly note?: string; // live: the repair's price ("FIX · 33 CR"); one tap pays it
  readonly onClick: () => void;
};

// A tile that fills from the bottom like a gauge. Tap it to get a repair quote.
// Moved out of GarageCard now that it has behaviour of its own (the drop pop).
export const ConditionTile = ({ label, health, icon, live, disabled, note, onClick }: ConditionTileProps) => {
  const drop = useDrop(health, live);

  return (
    <button type="button" className={`condition ${healthBand(health)}`} disabled={disabled} onClick={onClick}>
      <i style={{ height: `${health}%` }} />
      {/* Red flash over the tile; the key makes it replay for each new pop */}
      {drop && <b key={`flash-${drop.key}`} className="condition-hit" />}
      <span className="condition-body">
        {icon}
        <strong>{Math.floor(health)}%</strong>
        <small>{label}</small>
        {note && <em className="condition-note">{note}</em>}
      </span>
      {/* "−0.8%" floating up out of the corner */}
      {drop && (
        <span key={`drop-${drop.key}`} className="condition-drop">
          −{drop.amount.toFixed(1)}%
        </span>
      )}
    </button>
  );
};