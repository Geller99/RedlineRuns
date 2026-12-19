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
// garrett: a big single, loud whistle and a long "stu-tu-tu" flutter · twinScroll: quick spool, short crisp flutter
// procharger: a belt-driven centrifugal whine that screams with the revs, and a "pssh" blow-off on each shift
// diesel: a deep whoosh as it spools and a low puff on each shift · roots: the blower's belt whine, no blow-off
export type BoostSound = "garrett" | "twinScroll" | "procharger" | "diesel" | "roots";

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
  readonly unlock?: Rank; // Kami cars: the best rank ever reached that opens them (OUTLAW or WANTED)
  readonly boost?: number; // boosted classics: × the tier's pace, so a 60s legend runs with hypercars
  readonly look: {
    readonly color: string;
    readonly bodyStyle: BodyStyle;
  };
};