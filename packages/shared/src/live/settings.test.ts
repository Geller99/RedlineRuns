import { describe, expect, it } from "vitest";
import { parseCreateRoom } from "./settings";

const good = { finishM: 402.336, difficulty: "sport", stake: 100, carId: "corvette-z06" };

describe("parseCreateRoom", () => {
  it("turns the creator's picks into settings, tier from the car", () => {
    expect(parseCreateRoom(good)).toEqual({ finishM: 402.336, difficulty: "sport", tier: "sport", stake: 100, open: false });
    expect(parseCreateRoom({ ...good, carId: "civic-type-r" })).toMatchObject({ tier: "street" });
  });

  it("rejects anything off the menu", () => {
    expect(parseCreateRoom(null)).toBeNull();
    expect(parseCreateRoom({ ...good, carId: "batmobile" })).toBeNull();
    expect(parseCreateRoom({ ...good, difficulty: "easy" })).toBeNull();
    expect(parseCreateRoom({ ...good, finishM: 1000 })).toBeNull();
    expect(parseCreateRoom({ ...good, stake: 99 })).toBeNull(); // not a step of 25
    expect(parseCreateRoom({ ...good, stake: 0 })).toBeNull();
    expect(parseCreateRoom({ ...good, stake: 375 })?.stake).toBe(375); // any step of 25: the slider
    expect(parseCreateRoom({ ...good, stake: "100" })).toBeNull();
  });
});