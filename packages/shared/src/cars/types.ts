// packages/shared/src/cars/types.ts

import type { Rank } from "../ranks/ranks";

export type Drivetrain = "RWD" | "AWD" | "FWD";
export type TransmissionKind = "manual" | "dct" | "automatic";
export type Tier = "street" | "sport" | "elite" | "kami"; // kami: the top tier, unlocked by rank
export type Induction = "turbo" | "supercharged"; // what the engine breathes through; absent: naturally aspirated
export type BodyStyle = "coupe" | "muscle" | "hatch";

export type Transmission = {
  readonly kind: TransmissionKind;
  readonly gearCount: number;
  readonly shiftTimeSeconds: number;
};

// What the boost sounds like. Leave it off and the induction picks: turbo → twinScroll, supercharged → roots.
// Turbos: garrett (a big single: loud whistle, long "stu-tu-tu"), twinScroll (quick spool, short crisp flutter),
// oemTwin (a factory twin-turbo: softer whistle, a quick muted flutter), diesel (deep whoosh, a low puff per shift),
// surge (a big turbo's compressor surge: a long heavy "stu-tu-tu-tu", a loud "vrrr" spool, again every shift),
// sneeze (a sharp "pssht-chu" blow-off on each shift), darkTurbo (a deep low whistle and a low slow flutter).
// Superchargers, all smooth (no harsh buzz): hellcat (the big aggressive whine), twinScrew (Whipple / Eaton TVS:
// a clear singing whine), roots (a classic blower: a low round hum), luxury (Audi 3.0T, Range Rover 5.0, CT5-V:
// a muted hum you feel more than hear), darkBlower (a big blower down low: a deep, smooth hum),
// procharger (belt-driven centrifugal: the whine screams up a gear, then "kishhhh" just after each shift).
// Every car also gets its own slight pitch, so no two cars of a kind sound the same.
export type BoostSound =
  | "garrett" | "twinScroll" | "oemTwin" | "diesel" | "surge" | "sneeze" | "darkTurbo"
  | "hellcat" | "twinScrew" | "roots" | "luxury" | "darkBlower" | "procharger";

export type CarProfile = {
  readonly id: string;
  readonly displayName: string;
  readonly engineName: string;
  readonly redlineRpm: number;
  readonly revLimiterRpm: number;
  readonly cylinderCount: number;
  readonly soundTimbre: number; // 0 (deep) to 1 (bright)
  readonly drivetrain: Drivetrain;
  readonly transmission: Transmission;
  readonly tier: Tier;
  readonly induction?: Induction; // turbo: spool and blow-off flutter; supercharged: the whine
  readonly boostSound?: BoostSound; // how the boost sounds; off: the induction's default (see BoostSound)
  readonly unlock?: Rank; // live races only: the best rank ever reached that opens it (OUTLAW or WANTED). Offline is open
  readonly retired?: boolean; // taken out of the game: no picker, rival, crew or daily shows it, but old races in it still load
  readonly boost?: number; // boosted classics: × the tier's pace, so a 60s legend runs with hypercars
  readonly look: {
    readonly color: string;
    readonly bodyStyle: BodyStyle;
  };
};