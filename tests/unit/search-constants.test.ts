import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatDistance,
  formatSalary,
  milesToMeters,
} from "@/lib/search/constants";

describe("distance formatting", () => {
  it("converts miles to meters", () => {
    assert.equal(milesToMeters(1), 1609.344);
  });

  it("formats short and long distances", () => {
    assert.equal(formatDistance(null), null);
    assert.equal(formatDistance(Number.NaN), null);
    assert.equal(formatDistance(10), "< 0.1 mi");
    assert.equal(formatDistance(1609.344), "1.0 mi");
    assert.equal(formatDistance(16093.44), "10 mi");
  });
});

describe("formatSalary", () => {
  it("formats a range, a minimum, a maximum, and a missing salary", () => {
    assert.equal(formatSalary(10, 20, "hourly"), "£10–£20 / hourly");
    assert.equal(formatSalary(10, null), "From £10");
    assert.equal(formatSalary(null, 20), "Up to £20");
    assert.equal(formatSalary(null, null), null);
  });
});
