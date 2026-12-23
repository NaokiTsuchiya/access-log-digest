import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import { localDate, previousDays } from "./period.ts";

// Zones with daylight saving time, offsets that are not whole hours, and both sides of the date line.
const timeZone = fc.constantFrom(
  "UTC",
  "Asia/Tokyo",
  "America/New_York",
  "America/St_Johns",
  "Europe/London",
  "Australia/Lord_Howe",
  "Asia/Kathmandu",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
  "Pacific/Chatham",
);
const now = fc.date({
  min: new Date("2000-01-01T00:00:00Z"),
  max: new Date("2100-01-01T00:00:00Z"),
  noInvalidDate: true,
});

describe("previousDays properties", () => {
  it("covers the requested number of whole local days that end where today starts", async () => {
    await fc.assert(
      fc.property(now, fc.integer({ min: 1, max: 31 }), timeZone, (date, days, zone) => {
        const period = previousDays(date, days, zone);
        assert.equal(period.days.length, days);
        assert.ok(period.start < period.end && period.end <= date);
        assert.equal(localDate(period.end, zone), localDate(date, zone));
        assert.equal(localDate(new Date(period.end.getTime() - 1), zone), period.days.at(-1));
        assert.equal(localDate(period.start, zone), period.days[0]);
        assert.notEqual(localDate(new Date(period.start.getTime() - 1), zone), period.days[0]);
        assert.equal(new Set(period.days).size, days);
        assert.deepEqual(period.days, period.days.toSorted());
      }),
    );
  });
});
