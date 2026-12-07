const IPV4 = /^(?<a>\d{1,3})\.(?<b>\d{1,3})\.(?<c>\d{1,3})\.(?<d>\d{1,3})$/u;
const HEXTET = /^[0-9a-f]{1,4}$/iu;
const IPV4_PREFIX = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/u;
const IPV6_PREFIX = /^[0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/iu;
const IPV6_COMPRESSED_PREFIX = /^(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})?)?::$/iu;
const IPV6_PREFIX_GROUPS = 3;
const LEADING_ZEROS = /^0+(?=.)/u;
const OCTET = 256n;
const HEXTET_SIZE = 65_536n;

function parseIpv4(text: string): bigint | undefined {
  const octets = IPV4.exec(text)?.slice(1).map(Number);
  if (!octets || octets.some((octet) => octet > 255)) {
    return undefined;
  }
  return octets.reduce((value, octet) => value * OCTET + BigInt(octet), 0n);
}

function hextets(text: string): string[] | undefined {
  if (text === "") {
    return [];
  }
  const parts = text.split(":");
  return parts.every((part) => HEXTET.test(part)) ? parts : undefined;
}

function parseIpv6(text: string): bigint | undefined {
  const halves = text.split("::");
  if (halves.length > 2) {
    return undefined;
  }
  const compressed = halves.length === 2;
  const head = hextets(halves[0] as string);
  const tail = compressed ? hextets(halves[1] as string) : [];
  if (!(head && tail)) {
    return undefined;
  }
  const missing = 8 - head.length - tail.length;
  if (compressed ? missing < 1 : missing !== 0) {
    return undefined;
  }
  const parts = [...head, ...new Array<string>(missing).fill("0"), ...tail];
  return parts.reduce((value, part) => value * HEXTET_SIZE + BigInt(Number.parseInt(part, 16)), 0n);
}

function parseAddress(text: string): Address | undefined {
  const v4 = parseIpv4(text);
  if (v4 !== undefined) {
    return { family: 4, value: v4 };
  }
  const v6 = parseIpv6(text);
  return v6 === undefined ? undefined : { family: 6, value: v6 };
}

// The log query rounds addresses to "a.b.c" (IPv4 /24), "x:y:z" (IPv6 /48), or a compressed IPv6
// prefix such as "x:y::", "x::" or "::". See queries.ts.
function networkFromPrefix(prefix: string): Network | undefined {
  if (IPV4_PREFIX.test(prefix)) {
    const value = parseIpv4(`${prefix}.0`);
    return value === undefined ? undefined : { cidr: `${prefix}.0/24`, address: { family: 4, value } };
  }
  if (IPV6_PREFIX.test(prefix) || IPV6_COMPRESSED_PREFIX.test(prefix)) {
    const groups = prefix
      .toLowerCase()
      .split(":")
      .filter((group) => group !== "")
      .map((group) => group.replace(LEADING_ZEROS, ""));
    const padded = [...groups, ...new Array<string>(IPV6_PREFIX_GROUPS - groups.length).fill("0")].join(":");
    return { cidr: `${padded}::/48`, address: { family: 6, value: parseIpv6(`${padded}::`) as bigint } };
  }
  return undefined;
}

export type Family = 4 | 6;

export interface Address {
  family: Family;
  value: bigint;
}

export interface Network {
  cidr: string;
  address: Address;
}

export { networkFromPrefix, parseAddress, parseIpv4, parseIpv6 };
