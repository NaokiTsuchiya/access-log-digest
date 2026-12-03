import type { Address, Family } from "./ip.ts";

import { parseAddress } from "./ip.ts";

interface Range extends AsnRecord {
  start: bigint;
  end: bigint;
}

function byFamily(ranges: Range[], family: Family, address: Address): Range | undefined {
  if (address.family !== family) {
    return undefined;
  }
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const range = ranges[middle] as Range;
    if (address.value < range.start) {
      high = middle - 1;
    } else if (address.value > range.end) {
      low = middle + 1;
    } else {
      return range;
    }
  }
  return undefined;
}

function parseLine(line: string): { family: Family; range: Range } | undefined {
  const [startText, endText, asnText, country, description] = line.split("\t");
  if (startText === undefined || endText === undefined || description === undefined) {
    return undefined;
  }
  const start = parseAddress(startText);
  const end = parseAddress(endText);
  const asn = Number(asnText);
  if (!(start && end) || start.family !== end.family || asn === 0 || Number.isNaN(asn)) {
    return undefined;
  }
  return {
    family: start.family,
    range: { start: start.value, end: end.value, asn, country: country as string, description: description.trim() },
  };
}

// Reads the iptoasn.com TSV format: range_start, range_end, AS_number, country_code, AS_description.
function parseAsnDatabase(tsv: string): AsnDatabase {
  const v4: Range[] = [];
  const v6: Range[] = [];
  for (const parsed of tsv.split("\n").map(parseLine)) {
    if (parsed) {
      (parsed.family === 4 ? v4 : v6).push(parsed.range);
    }
  }
  const order = (a: Range, b: Range) => Number(a.start - b.start > 0n) - Number(a.start - b.start < 0n);
  v4.sort(order);
  v6.sort(order);
  return {
    lookup(address) {
      const found = byFamily(v4, 4, address) ?? byFamily(v6, 6, address);
      return found && { asn: found.asn, country: found.country, description: found.description };
    },
  };
}

export interface AsnRecord {
  asn: number;
  country: string;
  description: string;
}

export interface AsnDatabase {
  lookup: (address: Address) => AsnRecord | undefined;
}

export { parseAsnDatabase };
