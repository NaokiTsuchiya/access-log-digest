import type { Address } from "./ip.ts";
import { parseAddress } from "./ip.ts";

const NOT_ROUTED = 0;

function parseLine(line: string): Range | undefined {
  const [startText, endText, asnText, country, description] = line.split("\t");
  if (startText === undefined || endText === undefined || description === undefined) {
    return undefined;
  }
  const start = parseAddress(startText);
  const end = parseAddress(endText);
  const asn = Number(asnText);
  if (!(start && end) || start.family !== end.family || asn === NOT_ROUTED || Number.isNaN(asn)) {
    return undefined;
  }
  return {
    family: start.family,
    start: start.value,
    end: end.value,
    record: { asn, country: country as string, description: description.trim() },
  };
}

function* ranges(text: string): Generator<Range | undefined> {
  let from = 0;
  while (from < text.length) {
    const newline = text.indexOf("\n", from);
    const to = newline === -1 ? text.length : newline;
    yield parseLine(text.slice(from, to));
    from = to + 1;
  }
}

// Reads the iptoasn.com TSV format: range_start, range_end, AS_number, country_code, AS_description.
// The table has hundreds of thousands of rows and a digest looks up a handful of networks, so each
// lookup scans the text once and keeps only the matching rows instead of building an index in memory.
function contains(range: Range, address: Address): boolean {
  return address.family === range.family && address.value >= range.start && address.value <= range.end;
}

function parseAsnDatabase(tsv: string): AsnDatabase {
  return {
    lookupAll(addresses) {
      const found: (AsnRecord | undefined)[] = addresses.map(() => undefined);
      for (const range of addresses.length === 0 ? [] : ranges(tsv)) {
        for (const [index, address] of addresses.entries()) {
          if (range && found[index] === undefined && contains(range, address)) {
            found[index] = range.record;
          }
        }
      }
      return found;
    },
  };
}

interface Range {
  family: Address["family"];
  start: bigint;
  end: bigint;
  record: AsnRecord;
}

export interface AsnRecord {
  asn: number;
  country: string;
  description: string;
}

export interface AsnDatabase {
  lookupAll: (addresses: Address[]) => (AsnRecord | undefined)[];
}

export { parseAsnDatabase };
