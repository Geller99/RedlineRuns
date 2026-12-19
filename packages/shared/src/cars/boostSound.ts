import type { BoostSound, CarProfile } from "./types";

// The boost sound a car plays: its own pick, else the induction's default. Null: naturally aspirated.
export const boostSoundOf = (car: CarProfile): BoostSound | null =>
  car.boostSound ?? (car.induction === "turbo" ? "twinScroll" : car.induction === "supercharged" ? "roots" : null);
