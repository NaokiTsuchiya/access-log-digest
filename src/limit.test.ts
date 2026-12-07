import assert from "node:assert/strict";
import { it } from "node:test";
import { mapLimit } from "./limit.ts";

it("keeps order and never runs more than the limit at once", async () => {
  let running = 0;
  let peak = 0;
  const results = await mapLimit([5, 1, 3, 2, 4], 2, async (item) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, item));
    running -= 1;
    return item * 10;
  });
  assert.deepEqual(results, [50, 10, 30, 20, 40]);
  assert.equal(peak, 2);
  assert.deepEqual(await mapLimit([], 3, () => Promise.resolve(0)), []);
});
