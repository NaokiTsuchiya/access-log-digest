import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fc from "fast-check";
import { mapLimit } from "./limit.ts";

async function yieldTimes(count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each yield lets the other workers run in between
    await Promise.resolve();
  }
}

describe("mapLimit properties", () => {
  it("keeps the order of the items and never runs more than the limit at once", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 5 }), { maxLength: 30 }),
        fc.integer({ min: 1, max: 8 }),
        async (delays, limit) => {
          let running = 0;
          let peak = 0;
          const results = await mapLimit(delays, limit, async (delay) => {
            running += 1;
            peak = Math.max(peak, running);
            await yieldTimes(delay);
            running -= 1;
            return delay * 2;
          });
          assert.deepEqual(
            results,
            delays.map((delay) => delay * 2),
          );
          assert.ok(peak <= limit);
          assert.equal(peak, Math.min(limit, delays.length));
        },
      ),
    );
  });
});
