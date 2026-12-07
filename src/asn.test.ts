import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAsnDatabase } from "./asn.ts";
import { parseAddress } from "./ip.ts";

const TSV = [
  "198.51.100.0\t198.51.100.255\t64501\tJP\tEXAMPLE-NET Example Networks",
  "192.0.2.0\t192.0.2.255\t64500\tUS\tDOC-NET Documentation",
  "203.0.113.0\t203.0.113.255\t0\tNone\tNot routed",
  "2001:db8::\t2001:db8:ffff:ffff:ffff:ffff:ffff:ffff\t64502\tDE\tV6-NET\r",
  "10.0.0.0\t::1\t1\tXX\tmixed",
  "192.0.2.0\t192.0.2.255\t64500\tUS\tDOC-NET Documentation",
  "bad line",
  "",
].join("\n");

const database = parseAsnDatabase(TSV);
const lookup = (text: string) =>
  database.lookupAll([parseAddress(text) as NonNullable<ReturnType<typeof parseAddress>>])[0];

describe("parseAsnDatabase", () => {
  it("finds the AS for an address", () => {
    assert.deepEqual(lookup("192.0.2.10"), { asn: 64_500, country: "US", description: "DOC-NET Documentation" });
    assert.deepEqual(lookup("198.51.100.0"), {
      asn: 64_501,
      country: "JP",
      description: "EXAMPLE-NET Example Networks",
    });
    assert.deepEqual(lookup("2001:db8:1::"), { asn: 64_502, country: "DE", description: "V6-NET" });
  });
  it("skips unrouted ranges and unknown addresses", () => {
    assert.equal(lookup("203.0.113.1"), undefined);
    assert.equal(lookup("8.8.8.8"), undefined);
    assert.equal(lookup("1.1.1.1"), undefined);
    assert.equal(lookup("2001:db9::"), undefined);
  });
  it("handles rows without a country", () => {
    const sparse = parseAsnDatabase("192.0.2.0\t192.0.2.255\t64500\t\tX\n192.0.2.0\t192.0.2.255\tx\tUS\tX");
    assert.deepEqual(sparse.lookupAll([{ family: 4, value: 0xc0000201n }]), [
      { asn: 64_500, country: "", description: "X" },
    ]);
  });
  it("looks up several addresses in one pass and handles none", () => {
    const addresses = ["192.0.2.1", "8.8.8.8", "2001:db8::1"].map(
      (text) => parseAddress(text) as NonNullable<ReturnType<typeof parseAddress>>,
    );
    assert.deepEqual(
      database.lookupAll(addresses).map((record) => record?.asn),
      [64_500, undefined, 64_502],
    );
    assert.deepEqual(database.lookupAll([]), []);
    assert.deepEqual(parseAsnDatabase("192.0.2.0\t192.0.2.255\t64500\tUS\tX\n").lookupAll(addresses.slice(0, 1)), [
      { asn: 64_500, country: "US", description: "X" },
    ]);
  });
});
