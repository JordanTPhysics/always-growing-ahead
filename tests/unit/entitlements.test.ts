import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canCreateWorkerProfile,
  canPostJobs,
  canPostMarketplace,
  canViewContactInfo,
  marketplaceDailyPostLimit,
  type Tier,
} from "@/lib/entitlements";

const tiers: Tier[] = ["none", "basic", "advanced"];

describe("entitlements", () => {
  it("reveals contact details on basic and advanced", () => {
    assert.deepEqual(tiers.map(canViewContactInfo), [false, true, true]);
  });

  it("allows job posts only on advanced", () => {
    assert.deepEqual(tiers.map(canPostJobs), [false, false, true]);
  });

  it("allows a worker profile and marketplace posts on basic and advanced", () => {
    assert.deepEqual(tiers.map(canCreateWorkerProfile), [false, true, true]);
    assert.deepEqual(tiers.map(canPostMarketplace), [false, true, true]);
  });

  it("sets the daily marketplace limit from the tier", () => {
    assert.deepEqual(tiers.map(marketplaceDailyPostLimit), [0, 1, 5]);
  });
});
