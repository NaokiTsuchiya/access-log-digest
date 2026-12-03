import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { localDate, previousDays, startOfDay } from "./period.ts";

describe("period", () => {
  it("finds midnight in a time zone", () => {
    assert.equal(startOfDay("2026-12-01", "Asia/Tokyo").toISOString(), "2026-11-30T15:00:00.000Z");
    assert.equal(startOfDay("2026-12-01", "UTC").toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(startOfDay("2026-03-08", "America/New_York").toISOString(), "2026-03-08T05:00:00.000Z");
    assert.equal(startOfDay("2026-03-09", "America/New_York").toISOString(), "2026-03-09T04:00:00.000Z");
  });

  it("formats local dates", () => {
    assert.equal(localDate(new Date("2026-11-30T15:00:00Z"), "Asia/Tokyo"), "2026-12-01");
  });

  it("covers the previous complete days", () => {
    const period = previousDays(new Date("2026-12-07T01:00:00Z"), 7, "Asia/Tokyo");
    assert.equal(period.start.toISOString(), "2026-11-29T15:00:00.000Z");
    assert.equal(period.end.toISOString(), "2026-12-06T15:00:00.000Z");
    assert.deepEqual(period.days, [
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });

  it("spans a daylight saving change", () => {
    const period = previousDays(new Date("2026-03-10T12:00:00Z"), 2, "America/New_York");
    assert.deepEqual(period.days, ["2026-03-08", "2026-03-09"]);
    assert.equal(period.end.getTime() - period.start.getTime(), 47 * 3_600_000);
  });
});
