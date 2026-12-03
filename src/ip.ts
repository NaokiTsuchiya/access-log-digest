export type Family = 4 | 6;

export interface Address {
  family: Family;
  value: bigint;
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HEXTET = /^[0-9a-f]{1,4}$/i;

export function parseIpv4(text: string): bigint | undefined {
  const match = IPV4.exec(text);
  if (!match) {
    return undefined;
  }
  let value = 0n;
  for (const part of match.slice(1)) {
    const octet = Number(part);
    if (octet > 255) {
      return undefined;
    }
    value = (value << 8n) | BigInt(octet);
  }
  return value;
}

function hextets(text: string): string[] | undefined {
  if (text === "") {
    return [];
  }
  const parts = text.split(":");
  return parts.every((part) => HEXTET.test(part)) ? parts : undefined;
}

export function parseIpv6(text: string): bigint | undefined {
  const halves = text.split("::");
  if (halves.length > 2) {
    return undefined;
  }
  const head = hextets(halves[0] as string);
  const tail = halves.length === 2 ? hextets(halves[1] as string) : [];
  if (!(head && tail)) {
    return undefined;
  }
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) {
    return undefined;
  }
  const parts = [...head, ...Array<string>(missing).fill("0"), ...tail];
  return parts.reduce((value, part) => (value << 16n) | BigInt(Number.parseInt(part, 16)), 0n);
}

export function parseAddress(text: string): Address | undefined {
  const v4 = parseIpv4(text);
  if (v4 !== undefined) {
    return { family: 4, value: v4 };
  }
  const v6 = parseIpv6(text);
  return v6 === undefined ? undefined : { family: 6, value: v6 };
}

export interface Network {
  cidr: string;
  address: Address;
}

// The log query rounds addresses to "a.b.c" (IPv4 /24) or "x:y:z" (IPv6 /48). See queries.ts.
export function networkFromPrefix(prefix: string): Network | undefined {
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(prefix)) {
    const cidr = `${prefix}.0/24`;
    const value = parseIpv4(`${prefix}.0`);
    return value === undefined ? undefined : { cidr, address: { family: 4, value } };
  }
  if (/^[0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/i.test(prefix)) {
    const lower = prefix.toLowerCase();
    return { cidr: `${lower}::/48`, address: { family: 6, value: parseIpv6(`${lower}::`) as bigint } };
  }
  return undefined;
}
