import { hexToOklch, oklchToHex } from '../src/core/color-conversion.ts';

function toHex(channel: number): string {
  return channel.toString(16).toUpperCase().padStart(2, '0');
}

let mismatches = 0;
let total = 0;

for (let r = 0; r <= 255; r += 1) {
  for (let g = 0; g <= 255; g += 1) {
    for (let b = 0; b <= 255; b += 1) {
      const hex = `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
      const parsed = hexToOklch(hex);
      if (!parsed.ok) {
        mismatches += 1;
        total += 1;
        continue;
      }
      const roundTripped = oklchToHex(parsed.value);
      if (roundTripped !== hex) {
        mismatches += 1;
        if (mismatches <= 20) {
          console.error(`Mismatch: ${hex} -> ${roundTripped}`);
        }
      }
      total += 1;
    }
  }
}

console.log(`Round-trip checked ${total} colors, mismatches: ${mismatches}`);
if (mismatches !== 0) {
  process.exitCode = 1;
}
