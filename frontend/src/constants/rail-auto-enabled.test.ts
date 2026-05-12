import { describe, expect, it } from "vitest";
import { AUTO_ENABLED_ANGLES_BY_RAIL, isAngleActiveByDefaultForRail } from "./rail-auto-enabled";

describe("rail-auto-enabled (public demo)", () => {
  it("includes seven angles for each rail", () => {
    for (const key of Object.keys(AUTO_ENABLED_ANGLES_BY_RAIL) as (keyof typeof AUTO_ENABLED_ANGLES_BY_RAIL)[]) {
      expect(AUTO_ENABLED_ANGLES_BY_RAIL[key]).toHaveLength(7);
    }
  });

  it("reports angles active for rails", () => {
    expect(isAngleActiveByDefaultForRail("model", "retrieval_integrity")).toBe(true);
    expect(isAngleActiveByDefaultForRail("endpoint", "model_identity_integrity")).toBe(true);
  });
});
