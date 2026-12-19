import { roster } from "./roster";
import type { CarProfile } from "./types";

// The cars in the game today: the roster less the retired ones. Pickers, rivals, crews and dailies draw from
// this; anything that loads a saved race looks in the whole roster, so a retired car's old races still play.
export const activeRoster: readonly CarProfile[] = roster.filter((c) => !c.retired);
