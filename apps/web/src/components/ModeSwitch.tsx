import type { MatchMode } from "../hooks/useMatchmaking";
import "../styles/modeSwitch.css";

type ModeSwitchProps = {
  readonly mode: MatchMode; // "open" is RANKED, "private" is PRIVATE
  readonly onChange: (mode: MatchMode) => void;
};

// The trophy (RANKED) and the add-a-friend mark (PRIVATE): they take their word's colour.
const Trophy = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16" />
    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
  </svg>
);

const AddFriend = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M19 8v6M22 11h-6" />
  </svg>
);

// RANKED ◯ PRIVATE on the RACE tab: tap a word, or the switch to flip between them.
export const ModeSwitch = ({ mode, onChange }: ModeSwitchProps) => {
  const ranked = mode === "open";
  return (
    <div className="mode-switch">
      <button type="button" className={ranked ? "mode-word ranked" : "mode-word"} aria-pressed={ranked} onClick={() => onChange("open")}>
        <Trophy />
        RANKED
      </button>
      <button
        type="button"
        role="switch"
        className={ranked ? "mode-knob" : "mode-knob private"}
        aria-checked={!ranked}
        aria-label="Private race"
        onClick={() => onChange(ranked ? "private" : "open")}
      >
        <i />
      </button>
      <button type="button" className={ranked ? "mode-word" : "mode-word private"} aria-pressed={!ranked} onClick={() => onChange("private")}>
        <AddFriend />
        PRIVATE
      </button>
    </div>
  );
};
