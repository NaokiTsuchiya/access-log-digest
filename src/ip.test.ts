import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { networkFromPrefix, parseAddress, parseIpv4, parseIpv6 } from "./ip.ts";

describe("parseIpv4", () => {
  it("reads dotted quads", () => {
    assert.equal(parseIpv4("192.0.2.1"), 0xc0000201n);
  });
  it("rejects octets over 255 and other text", () => {
    assert.equal(parseIpv4("192.0.2.256"), undefined);
    assert.equal(parseIpv4("2001:db8::1"), undefined);
  });
});

describe("parseIpv6", () => {
  it("reads full and compressed forms", () => {
    assert.equal(parseIpv6("2001:db8:0:0:0:0:0:1"), 0x20010db8000000000000000000000001n);
    assert.equal(parseIpv6("2001:db8::1"), 0x20010db8000000000000000000000001n);
    assert.equal(parseIpv6("::"), 0n);
    assert.equal(parseIpv6("::1"), 1n);
    assert.equal(parseIpv6("fe80::"), 0xfe80n * 2n ** 112n);
  });
  it("rejects malformed addresses", () => {
    assert.equal(parseIpv6("1::2::3"), undefined);
    assert.equal(parseIpv6("2001:db8::g"), undefined);
    assert.equal(parseIpv6("1:2:3:4:5:6:7"), undefined);
    assert.equal(parseIpv6("1:2:3:4::5:6:7:8"), undefined);
  });
});

describe("parseAddress", () => {
  it("tells the family", () => {
    assert.deepEqual(parseAddress("10.0.0.1"), { family: 4, value: 0x0a000001n });
    assert.deepEqual(parseAddress("::1"), { family: 6, value: 1n });
    assert.equal(parseAddress("example"), undefined);
  });
});

describe("networkFromPrefix", () => {
  it("expands IPv4 and IPv6 prefixes from the query", () => {
    assert.deepEqual(networkFromPrefix("192.0.2"), {
      cidr: "192.0.2.0/24",
      address: { family: 4, value: 0xc0000200n },
    });
    assert.deepEqual(networkFromPrefix("2001:DB8:1"), {
      cidr: "2001:db8:1::/48",
      address: { family: 6, value: 0x20010db80001n * 2n ** 80n },
    });
  });
  it("expands compressed IPv6 prefixes", () => {
    const cidr = (prefix: string) => networkFromPrefix(prefix)?.cidr;
    assert.equal(cidr("2001:db8::"), "2001:db8:0::/48");
    assert.equal(cidr("2400::"), "2400:0:0::/48");
    assert.equal(cidr("::"), "0:0:0::/48");
    assert.equal(cidr("2001:0db8::"), "2001:db8:0::/48");
    assert.equal(networkFromPrefix("2001:db8::")?.address.value, 0x20010db8n * 2n ** 96n);
    assert.equal(networkFromPrefix("2001:db8:1::"), undefined);
  });
  it("leaves anything else alone", () => {
    assert.equal(networkFromPrefix("unknown"), undefined);
    assert.equal(networkFromPrefix("999.0.2"), undefined);
  });
});
