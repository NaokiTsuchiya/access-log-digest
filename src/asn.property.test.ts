import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import { parseAsnDatabase } from "./asn.ts";

const IPV4_SIZE = 2 ** 32;

function ipv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join(".");
}

// Sorted, non-overlapping ranges, as in the iptoasn.com table.
const table = fc
  .uniqueArray(fc.integer({ min: 0, max: IPV4_SIZE - 1 }), { minLength: 2, maxLength: 40 })
  .map((bounds) => bounds.sort((left, right) => left - right))
  .chain((bounds) =>
    fc.tuple(
      fc.constant(bounds),
      fc.array(fc.integer({ min: 1, max: 400_000 }), { minLength: bounds.length, maxLength: bounds.length }),
    ),
  )
  .map(([bounds, asns]) =>
    Array.from({ length: Math.floor(bounds.length / 2) }, (_, index) => ({
      start: bounds[index * 2] as number,
      end: bounds[index * 2 + 1] as number,
      asn: asns[index] as number,
    })),
  );

describe("parseAsnDatabase properties", () => {
  it("finds the same AS as a search through every range", async () => {
    await fc.assert(
      fc.property(table, fc.array(fc.integer({ min: 0, max: IPV4_SIZE - 1 }), { maxLength: 10 }), (rows, values) => {
        const tsv = rows.map((row) => `${ipv4(row.start)}\t${ipv4(row.end)}\t${row.asn}\tJP\tAS${row.asn}`).join("\n");
        const addresses = values.map((value) => ({ family: 4 as const, value: BigInt(value) }));
        const expected = values.map((value) => {
          const row = rows.find((candidate) => candidate.start <= value && value <= candidate.end);
          return row && { asn: row.asn, country: "JP", description: `AS${row.asn}` };
        });
        assert.deepEqual(parseAsnDatabase(tsv).lookupAll(addresses), expected);
      }),
    );
  });
});
