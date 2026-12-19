import { describe, expect, it } from "vitest";
import { roster } from "./roster";
import { canDrive, canDriveId, higherRank, unlockRankOf } from "./unlocks";

describe("Kami unlocks", () => {
  it("every Kami car is locked, and outside Kami only the boosted versions are, all at OUTLAW", () => {
    expect(roster.filter((c) => c.tier === "kami").every((c) => c.unlock)).toBe(true);
    const lockedOutsideKami = roster.filter((c) => c.unlock && c.tier !== "kami");
    expect(lockedOutsideKami.length).toBeGreaterThanOrEqual(5);
    expect(lockedOutsideKami.every((c) => c.unlock === "OUTLAW" && c.induction !== undefined)).toBe(true);
    const kamiLocks = roster.filter((c) => c.tier === "kami");
    expect(kamiLocks.filter((c) => c.unlock === "WANTED").length).toBeGreaterThan(kamiLocks.filter((c) => c.unlock === "OUTLAW").length / 2);
  });

  it("your best rank ever opens a car; below it, it stays shut", () => {
    expect(canDriveId("mclaren-720s", "OUTLAW")).toBe(true);
    expect(canDriveId("mclaren-720s", "KINGPIN")).toBe(false);
    expect(canDriveId("ferrari-enzo", "OUTLAW")).toBe(false);
    expect(canDriveId("ferrari-enzo", "WANTED")).toBe(true);
    expect(canDrive(roster[0]!, "ROOKIE")).toBe(true); // everything else is open
    expect(unlockRankOf("supra-mk4-10s")).toBe("WANTED");
  });

  it("peak only goes up", () => {
    expect(higherRank("OUTLAW", "HOTSHOT")).toBe("OUTLAW");
    expect(higherRank("KINGPIN", "WANTED")).toBe("WANTED");
  });

  it("boosted classics: only in Kami, a little over the tier", () => {
    for (const c of roster.filter((r) => r.boost !== undefined)) {
      expect(c.tier).toBe("kami");
      expect(c.boost!).toBeGreaterThan(1);
      expect(c.boost!).toBeLessThan(1.1);
    }
  });
});
