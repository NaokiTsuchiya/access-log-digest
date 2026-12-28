# Properties

What the property tests check with random input, taken from the test names in `src/*.property.test.ts`. Don't edit this file: run `npm run snapshot` after changing a test, and review the diff.

## parseAsnDatabase

- finds the same AS as a search through every range

## describeError

- never shows a 12-digit account ID or a code fence, and stays short

## IPv4

- reads every dotted quad as its 32-bit value
- rejects dotted quads with an octet over 255
- puts every IPv4 address in the /24 of its first three octets

## IPv6

- reads every full IPv6 address, in any case and padding, as its 128-bit value
- reads a compressed IPv6 address as the same value as its full form
- gives the same /48 for every way the query can write the first three groups

## mapLimit

- keeps the order of the items and never runs more than the limit at once

## previousDays

- covers the requested number of whole local days that end where today starts

## cell

- writes text with nothing but spaces as a dash
- writes any text as one code span on one line that cannot end the cell
- cuts long text at 200 characters and marks the cut
