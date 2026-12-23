import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import { networkFromPrefix, parseAddress, parseIpv4, parseIpv6 } from "./ip.ts";

const octet = fc.integer({ min: 0, max: 255 });
const hextet = fc.integer({ min: 0, max: 0xff_ff });
const hextets = fc.array(hextet, { minLength: 8, maxLength: 8 });

function ipv4Value(octets: number[]): bigint {
  return octets.reduce((value, part) => value * 256n + BigInt(part), 0n);
}

function ipv6Value(groups: number[]): bigint {
  return groups.reduce((value, group) => value * 65_536n + BigInt(group), 0n);
}

function hex(group: number, upper: boolean, pad: boolean): string {
  const text = group.toString(16);
  const padded = pad ? text.padStart(4, "0") : text;
  return upper ? padded.toUpperCase() : padded;
}

// Groups with a run of zeros, written with that run as "::".
const compressed = fc
  .record({
    groups: hextets,
    start: fc.integer({ min: 0, max: 7 }),
    length: fc.integer({ min: 1, max: 8 }),
    upper: fc.boolean(),
    pad: fc.boolean(),
  })
  .map(({ groups, start, length, upper, pad }) => {
    const end = Math.min(8, start + length);
    const zeroed = groups.map((group, index) => (index >= start && index < end ? 0 : group));
    const write = (part: number[]): string => part.map((group) => hex(group, upper, pad)).join(":");
    return { groups: zeroed, text: `${write(zeroed.slice(0, start))}::${write(zeroed.slice(end))}` };
  });

describe("IPv4 properties", () => {
  it("reads every dotted quad as its 32-bit value", async () => {
    await fc.assert(
      fc.property(fc.array(octet, { minLength: 4, maxLength: 4 }), (octets) => {
        assert.equal(parseIpv4(octets.join(".")), ipv4Value(octets));
        assert.deepEqual(parseAddress(octets.join(".")), { family: 4, value: ipv4Value(octets) });
      }),
    );
  });

  it("rejects dotted quads with an octet over 255", async () => {
    await fc.assert(
      fc.property(
        fc.array(octet, { minLength: 4, maxLength: 4 }),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 256, max: 999 }),
        (octets, index, large) => {
          const parts = octets.map((part, position) => (position === index ? large : part));
          assert.equal(parseIpv4(parts.join(".")), undefined);
        },
      ),
    );
  });
  it("puts every IPv4 address in the /24 of its first three octets", async () => {
    await fc.assert(
      fc.property(fc.array(octet, { minLength: 4, maxLength: 4 }), (octets) => {
        const network = networkFromPrefix(octets.slice(0, 3).join("."));
        const address = ipv4Value(octets);
        assert.ok(network);
        assert.equal(network.cidr, `${octets.slice(0, 3).join(".")}.0/24`);
        assert.equal(network.address.family, 4);
        assert.ok(network.address.value <= address && address < network.address.value + 256n);
      }),
    );
  });
});

describe("IPv6 properties", () => {
  it("reads every full IPv6 address, in any case and padding, as its 128-bit value", async () => {
    await fc.assert(
      fc.property(hextets, fc.boolean(), fc.boolean(), (groups, upper, pad) => {
        const text = groups.map((group) => hex(group, upper, pad)).join(":");
        assert.equal(parseIpv6(text), ipv6Value(groups));
      }),
    );
  });

  it("reads a compressed IPv6 address as the same value as its full form", async () => {
    await fc.assert(
      fc.property(compressed, ({ groups, text }) => {
        assert.equal(parseIpv6(text), ipv6Value(groups));
        assert.deepEqual(parseAddress(text), { family: 6, value: ipv6Value(groups) });
      }),
    );
  });

  it("gives the same /48 for every way the query can write the first three groups", async () => {
    await fc.assert(
      fc.property(hextets, fc.boolean(), fc.boolean(), (groups, upper, pad) => {
        const [first, second, third] = groups as [number, number, number];
        const expected = networkFromPrefix([first, second, third].map((group) => group.toString(16)).join(":"));
        const written = [first, second, third].map((group) => hex(group, upper, pad));
        const forms = [written.join(":")];
        if (third === 0) {
          forms.push(`${written[0]}:${written[1]}::`);
          if (second === 0) {
            forms.push(`${written[0]}::`);
            if (first === 0) {
              forms.push("::");
            }
          }
        }
        assert.ok(expected);
        assert.equal(expected.address.value, (ipv6Value(groups) / 2n ** 80n) * 2n ** 80n);
        assert.equal(expected.cidr, `${[first, second, third].map((group) => group.toString(16)).join(":")}::/48`);
        for (const form of forms) {
          assert.deepEqual(networkFromPrefix(form), expected);
        }
      }),
    );
  });
});
