import { performance } from 'node:perf_hooks';

import {
  ANCHOR_LIGHTNESS,
  POSITION_THRESHOLDS,
  SHADES,
} from '../../src/adaptive-harmony/constants.ts';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position.ts';
import { hexToOklch } from '../../src/core/color-conversion.ts';

// Independent reference rebuilt from the documented threshold table.
// It deliberately hardcodes the values instead of importing production constants.
const REFERENCE_THRESHOLDS = [
  { shade: 50, min: 0.955, milli: 955 },
  { shade: 100, min: 0.915, milli: 915 },
  { shade: 200, min: 0.86, milli: 860 },
  { shade: 300, min: 0.79, milli: 790 },
  { shade: 400, min: 0.71, milli: 710 },
  { shade: 500, min: 0.625, milli: 625 },
  { shade: 600, min: 0.53, milli: 530 },
  { shade: 700, min: 0.425, milli: 425 },
  { shade: 800, min: 0.315, milli: 315 },
  { shade: 900, min: 0.22, milli: 220 },
] as const;
const REFERENCE_DARKEST = 950;
const REFERENCE_EPSILON = 1e-9;

function referencePosition(l: number): number {
  if (!Number.isFinite(l)) {
    throw new RangeError('Lightness must be a finite number.');
  }
  for (const threshold of REFERENCE_THRESHOLDS) {
    if (l + REFERENCE_EPSILON >= threshold.min) {
      return threshold.shade;
    }
  }
  return REFERENCE_DARKEST;
}

/** Previous thousandths-rounding behavior, used only for the change histogram. */
function legacyPosition(l: number): number {
  const rounded = Math.round(l * 1000);
  for (const threshold of REFERENCE_THRESHOLDS) {
    if (rounded >= threshold.milli) {
      return threshold.shade;
    }
  }
  return REFERENCE_DARKEST;
}

const HEX_BYTES = Array.from({ length: 256 }, (_, index) =>
  index.toString(16).toUpperCase().padStart(2, '0'),
);

function format(value: number, digits = 6): string {
  return Number.isFinite(value) ? value.toFixed(digits) : String(value);
}

function printHistogram(label: string, counts: Map<number, number>, total: number): void {
  console.log(`${label} (total=${total.toLocaleString('en-US')}):`);
  for (const shade of SHADES) {
    const count = counts.get(shade) ?? 0;
    console.log(
      `  ${String(shade).padStart(3)}: ${count.toLocaleString('en-US')} (${((count / total) * 100).toFixed(3)}%)`,
    );
  }
}

function exhaustiveItem(): void {
  console.log('=== Items 1/2: exhaustive 16.7M sweep vs independent reference ===');
  const started = performance.now();
  let mismatches = 0;
  const firstMismatches: string[] = [];
  const slotCounts = new Map<number, number>(SHADES.map((shade) => [shade, 0]));
  const transitionCounts = new Map<string, number>();
  let changedSlots = 0;
  const thresholdCounts = new Map<number, number>(REFERENCE_THRESHOLDS.map((t) => [t.shade, 0]));
  let onThresholdTotal = 0;
  const graySlots = new Array<number>(256);
  const grayLs = new Array<number>(256);
  const closestBelow = REFERENCE_THRESHOLDS.map(() => ({ hex: '', l: Number.NEGATIVE_INFINITY }));
  const closestAbove = REFERENCE_THRESHOLDS.map(() => ({ hex: '', l: Number.POSITIVE_INFINITY }));

  for (let r = 0; r < 256; r += 1) {
    const rh = HEX_BYTES[r] as string;
    for (let g = 0; g < 256; g += 1) {
      const gh = HEX_BYTES[g] as string;
      for (let b = 0; b < 256; b += 1) {
        const bh = HEX_BYTES[b] as string;
        const hex = `#${rh}${gh}${bh}`;
        const converted = hexToOklch(hex);
        if (!converted.ok) {
          mismatches += 1;
          if (firstMismatches.length < 10) firstMismatches.push(`${hex}: parse failed`);
          continue;
        }
        const l = converted.value.l;
        const actual = getShadePosition(l);
        const expected = referencePosition(l);
        if (actual !== expected) {
          mismatches += 1;
          if (firstMismatches.length < 10) {
            firstMismatches.push(`${hex}: L=${format(l, 12)} actual=${actual} expected=${expected}`);
          }
        }
        slotCounts.set(actual, (slotCounts.get(actual) ?? 0) + 1);
        const previousSlot = legacyPosition(l);
        const transition = `${previousSlot}->${actual}`;
        transitionCounts.set(transition, (transitionCounts.get(transition) ?? 0) + 1);
        if (previousSlot !== actual) changedSlots += 1;
        const roundedMilli = Math.round(l * 1000);
        for (const threshold of REFERENCE_THRESHOLDS) {
          if (roundedMilli === threshold.milli) {
            thresholdCounts.set(threshold.shade, (thresholdCounts.get(threshold.shade) ?? 0) + 1);
            onThresholdTotal += 1;
          }
          const below = closestBelow[REFERENCE_THRESHOLDS.indexOf(threshold)]!;
          if (l < threshold.min && l > below.l) {
            closestBelow[REFERENCE_THRESHOLDS.indexOf(threshold)] = { hex, l };
          }
          const above = closestAbove[REFERENCE_THRESHOLDS.indexOf(threshold)]!;
          if (l > threshold.min && l < above.l) {
            closestAbove[REFERENCE_THRESHOLDS.indexOf(threshold)] = { hex, l };
          }
        }
        if (r === g && g === b) {
          graySlots[r] = actual;
          grayLs[r] = l;
        }
      }
    }
  }

  console.log(`Sweep: 16,777,216 colors in ${(performance.now() - started).toFixed(1)} ms`);
  console.log(`Mismatches: ${mismatches.toLocaleString('en-US')}`);
  if (firstMismatches.length > 0) {
    console.log('First mismatches:');
    for (const entry of firstMismatches) console.log(`  ${entry}`);
  }
  printHistogram('Slot histogram over full RGB cube', slotCounts, 256 ** 3);
  console.log(`Slot changes vs previous behavior: ${changedSlots.toLocaleString('en-US')}`);
  console.log('Old slot -> new slot histogram:');
  for (const [transition, count] of [...transitionCounts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${transition}: ${count.toLocaleString('en-US')}`);
  }
  console.log(`Colors whose rounded L lies exactly on a threshold: ${onThresholdTotal.toLocaleString('en-US')}`);
  for (const threshold of REFERENCE_THRESHOLDS) {
    console.log(
      `  threshold ${format(threshold.min, 3)} -> shade ${threshold.shade}: ${(thresholdCounts.get(threshold.shade) ?? 0).toLocaleString('en-US')}`,
    );
  }

  console.log('Real boundary colors (closest raw L strictly below/above each threshold):');
  for (let index = 0; index < REFERENCE_THRESHOLDS.length; index += 1) {
    const threshold = REFERENCE_THRESHOLDS[index]!;
    const belowEntry = closestBelow[index]!;
    const aboveEntry = closestAbove[index]!;
    const belowSlot = belowEntry.hex === '' ? 'none' : getShadePosition(belowEntry.l);
    const aboveSlot = aboveEntry.hex === '' ? 'none' : getShadePosition(aboveEntry.l);
    const belowRounded =
      belowEntry.hex === '' ? 'none' : format(Math.round(belowEntry.l * 1000) / 1000, 3);
    const aboveRounded =
      aboveEntry.hex === '' ? 'none' : format(Math.round(aboveEntry.l * 1000) / 1000, 3);
    const belowGap =
      belowEntry.hex === '' ? 'none' : format(Math.abs(belowEntry.l - threshold.min), 12);
    const aboveGap =
      aboveEntry.hex === '' ? 'none' : format(Math.abs(aboveEntry.l - threshold.min), 12);
    console.log(
      `  threshold=${format(threshold.min, 3)} below: ${belowEntry.hex || '(none)'} L=${belowEntry.hex === '' ? 'none' : format(belowEntry.l, 12)} roundedL=${belowRounded} slot=${belowSlot} gap=${belowGap}`,
    );
    console.log(
      `  threshold=${format(threshold.min, 3)} above: ${aboveEntry.hex || '(none)'} L=${aboveEntry.hex === '' ? 'none' : format(aboveEntry.l, 12)} roundedL=${aboveRounded} slot=${aboveSlot} gap=${aboveGap}`,
    );
    console.log(`  threshold=${format(threshold.min, 3)} different slots: ${belowSlot !== aboveSlot}`);
  }

  console.log('Gray ramp slot transitions (256 steps):');
  let previousSlot = -1;
  for (let level = 0; level < 256; level += 1) {
    const slot = graySlots[level];
    if (slot === undefined || slot === previousSlot) continue;
    const hex = `#${HEX_BYTES[level]}${HEX_BYTES[level]}${HEX_BYTES[level]}`;
    console.log(
      `  slot ${String(slot).padStart(3)} starts at gray ${String(level).padStart(3)} (${hex}) L=${format(grayLs[level] ?? Number.NaN, 9)}`,
    );
    previousSlot = slot;
  }
}

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkSequence(label: string, values: Float64Array | number[]): void {
  let throws = 0;
  let violations = 0;
  const examples: string[] = [];
  let previousIndex: number | null = null;
  for (let index = 0; index < values.length; index += 1) {
    const l = values[index] as number;
    let slot: number;
    try {
      slot = getShadePosition(l);
    } catch {
      throws += 1;
      continue;
    }
    const slotIndex = SHADES.indexOf(slot);
    // SHADES runs light -> dark. Scanning L ascending, a larger index means the
    // shade became darker as L increased, i.e. lighter as L decreased.
    if (previousIndex !== null && slotIndex > previousIndex) {
      violations += 1;
      if (examples.length < 5) {
        examples.push(`L=${format(l, 10)} slot=${slot} after L=${format(values[index - 1] as number, 10)} slot=${SHADES[previousIndex]}`);
      }
    }
    previousIndex = slotIndex;
  }
  console.log(`${label}: n=${values.length.toLocaleString('en-US')} throws=${throws} monotonicityViolations=${violations}`);
  for (const example of examples) console.log(`  ${example}`);
}

function nextAfter(value: number, direction: 1 | -1): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0) + BigInt(direction);
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

function monotonicityItem(): void {
  console.log('=== Item 3: monotonicity and float edges ===');
  const gridLength = 11000 - -1000 + 1;
  const grid = new Float64Array(gridLength);
  for (let step = 0; step < gridLength; step += 1) {
    grid[step] = (-1000 + step) / 10000;
  }
  checkSequence('L sweep -0.1..1.1 step 1e-4 (ascending)', grid);

  const seed = 0x5eedc0de;
  const random = mulberry32(seed);
  const randomValues = new Float64Array(1_000_000);
  for (let index = 0; index < randomValues.length; index += 1) {
    randomValues[index] = -0.1 + random() * 1.2;
  }
  console.log(`Random float seed: ${seed} (0x${seed.toString(16)})`);
  randomValues.sort();
  checkSequence('1M seeded random floats (sorted ascending)', randomValues);

  console.log('Threshold neighbors:');
  for (const threshold of REFERENCE_THRESHOLDS) {
    const t = threshold.min;
    const neighbors = [
      ['nextDown', nextAfter(t, -1)],
      ['threshold', t],
      ['nextUp', nextAfter(t, 1)],
      ['x.xxx5', t - 0.0005],
      ['x.xxx4999', t - 0.0005001],
    ] as const;
    const rendered = neighbors
      .map(
        ([name, value]) =>
          `${name}=${value.toPrecision(17)}(delta=${format(value - t, 17)}):${getShadePosition(value)}`,
      )
      .join(' ');
    console.log(`  min=${format(t, 3)} shade=${threshold.shade}: ${rendered}`);
  }
}

function inputDomainItem(): void {
  console.log('=== Item 4: input domain (informational, no assertions) ===');
  const cases: Array<[string, unknown]> = [
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['-0', -0],
    ['1 + 1e-12', 1 + 1e-12],
    ['-1e-12', -1e-12],
    ['"0.5"', '0.5'],
    ['null', null],
    ['undefined', undefined],
    ['{}', {}],
    ['[]', []],
    ['true', true],
  ];
  for (const [name, value] of cases) {
    try {
      const result = getShadePosition(value as number);
      console.log(`  ${name.padEnd(12)} => return ${result}`);
    } catch (error) {
      const type = error instanceof Error ? error.constructor.name : typeof error;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${name.padEnd(12)} => throw ${type}: ${message}`);
    }
  }
}

function tableIntegrityItem(): void {
  console.log('=== Item 5: table integrity ===');
  const documentedShades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  const shadesOrderOk = SHADES.length === 11 && SHADES.every((shade, index) => shade === documentedShades[index]);
  console.log(`SHADES order (11 entries): ${shadesOrderOk ? 'OK' : 'FAIL'} ${JSON.stringify(SHADES)}`);

  let anchorsDescending = true;
  for (let index = 1; index < SHADES.length; index += 1) {
    const current = ANCHOR_LIGHTNESS[SHADES[index] as keyof typeof ANCHOR_LIGHTNESS];
    const previous = ANCHOR_LIGHTNESS[SHADES[index - 1] as keyof typeof ANCHOR_LIGHTNESS];
    if (!(current < previous)) anchorsDescending = false;
  }
  console.log(`Anchors strictly descending: ${anchorsDescending}`);

  let thresholdsDescending = true;
  let thresholdsInsideUnit = true;
  for (let index = 1; index < POSITION_THRESHOLDS.length; index += 1) {
    const current = POSITION_THRESHOLDS[index];
    const previous = POSITION_THRESHOLDS[index - 1];
    if (!current || !previous || !(current.min < previous.min)) thresholdsDescending = false;
  }
  for (const entry of POSITION_THRESHOLDS) {
    if (!(entry.min > 0 && entry.min < 1)) thresholdsInsideUnit = false;
  }
  console.log(`Thresholds strictly descending: ${thresholdsDescending}`);
  console.log(`Thresholds inside (0,1): ${thresholdsInsideUnit}`);

  console.log('Threshold vs midpoint of adjacent anchors (informational):');
  for (let index = 0; index < POSITION_THRESHOLDS.length; index += 1) {
    const entry = POSITION_THRESHOLDS[index]!;
    const nextShade = SHADES[index + 1] as keyof typeof ANCHOR_LIGHTNESS;
    const midpoint = (ANCHOR_LIGHTNESS[entry.shade] + ANCHOR_LIGHTNESS[nextShade]) / 2;
    console.log(
      `  shade ${String(entry.shade).padStart(3)}: threshold=${format(entry.min, 3)} midpoint(${entry.shade},${nextShade})=${format(midpoint, 6)} diff=${format(entry.min - midpoint, 6)}`,
    );
  }

  let anchorsMapToOwnShade = true;
  for (const shade of SHADES) {
    if (getShadePosition(ANCHOR_LIGHTNESS[shade]) !== shade) anchorsMapToOwnShade = false;
  }
  console.log(`Each anchor maps to its own shade: ${anchorsMapToOwnShade}`);

  const anchors = ANCHOR_LIGHTNESS as unknown as Record<number, number>;
  const originalAnchor = anchors[50] as number;
  let anchorMutationSucceeded: boolean;
  try {
    anchors[50] = -1;
    anchorMutationSucceeded = anchors[50] === -1;
  } catch {
    anchorMutationSucceeded = false;
  } finally {
    if (anchorMutationSucceeded) anchors[50] = originalAnchor;
  }
  const shadesMutable = SHADES as unknown as { push(value: number): number; pop(): unknown; length: number };
  const shadesLength = shadesMutable.length;
  let shadesMutationSucceeded: boolean;
  try {
    shadesMutable.push(999);
    shadesMutationSucceeded = shadesMutable.length === shadesLength + 1;
  } catch {
    shadesMutationSucceeded = false;
  } finally {
    while (shadesMutable.length > shadesLength) shadesMutable.pop();
  }
  const thresholdsMutable = POSITION_THRESHOLDS as unknown as {
    push(value: unknown): number;
    pop(): unknown;
    length: number;
  };
  const thresholdsLength = thresholdsMutable.length;
  let thresholdsMutationSucceeded: boolean;
  try {
    thresholdsMutable.push({ shade: 50, min: 0 });
    thresholdsMutationSucceeded = thresholdsMutable.length === thresholdsLength + 1;
  } catch {
    thresholdsMutationSucceeded = false;
  } finally {
    while (thresholdsMutable.length > thresholdsLength) thresholdsMutable.pop();
  }
  console.log(
    `Frozen/mutable: ANCHOR_LIGHTNESS frozen=${Object.isFrozen(ANCHOR_LIGHTNESS)} mutated=${anchorMutationSucceeded}; ` +
      `SHADES frozen=${Object.isFrozen(SHADES)} mutated=${shadesMutationSucceeded}; ` +
      `POSITION_THRESHOLDS frozen=${Object.isFrozen(POSITION_THRESHOLDS)} mutated=${thresholdsMutationSucceeded}`,
  );
}

function printProductGroup(label: string, hexes: readonly string[]): number {
  console.log(`${label}:`);
  const counts = new Map<number, number>();
  for (const hex of hexes) {
    const converted = hexToOklch(hex);
    if (!converted.ok) {
      console.log(`  ${hex} parse failed: ${converted.error.code}`);
      continue;
    }
    const slot = getShadePosition(converted.value.l);
    counts.set(slot, (counts.get(slot) ?? 0) + 1);
    console.log(`  ${hex} L=${format(converted.value.l, 6)} slot=${slot}`);
  }
  printHistogram(`${label} slot histogram`, counts, hexes.length);
  const on500 = counts.get(500) ?? 0;
  console.log(`${label} on slot 500: ${on500}/${hexes.length}`);
  return on500;
}

function productDataItem(): void {
  console.log('=== Item 6: product data (informational) ===');
  const tailwind = [
    '#EF4444', '#F97316', '#F59E0B', '#EAB308', '#84CC16', '#22C55E', '#10B981',
    '#14B8A6', '#06B6D4', '#0EA5E9', '#3B82F6', '#6366F1', '#8B5CF6', '#A855F7',
    '#D946EF', '#EC4899', '#F43F5E', '#64748B', '#6B7280', '#71717A', '#737373',
    '#78716C',
  ] as const;
  const brand = [
    '#6750A4', '#635BFF', '#1DB954', '#1877F2', '#4285F4',
    '#FF0000', '#00FF00', '#0000FF', '#FFFF00',
  ] as const;
  const tailwind500 = printProductGroup('Tailwind 500 family', tailwind);
  const brand500 = printProductGroup('Brand colors', brand);
  console.log(`Total on slot 500: ${tailwind500 + brand500}/${tailwind.length + brand.length}`);
}

function performanceItem(): void {
  console.log('=== Item 7: getShadePosition performance ===');
  const iterations = 10_000_000;
  let sink = 0;
  for (let warmup = 0; warmup < 1_000_000; warmup += 1) {
    sink += getShadePosition(((warmup * 7919) % 10001) / 10000);
  }
  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    sink += getShadePosition(((index * 7919) % 10001) / 10000);
  }
  const elapsed = performance.now() - started;
  console.log(
    `${iterations.toLocaleString('en-US')} calls in ${elapsed.toFixed(1)} ms -> ${Math.round(iterations / (elapsed / 1000)).toLocaleString('en-US')} ops/sec (sink=${sink})`,
  );
}

function purityItem(): void {
  console.log('=== Item 10: determinism and shared-state check ===');
  const anchorSnapshot = JSON.stringify(ANCHOR_LIGHTNESS);
  const thresholdSnapshot = JSON.stringify(POSITION_THRESHOLDS);
  const shadesSnapshot = JSON.stringify(SHADES);
  const results = new Set<number>();
  for (let index = 0; index < 1000; index += 1) {
    results.add(getShadePosition(0.53));
  }
  console.log(`1000 repeated calls at L=0.53 returned: ${[...results].join(', ')}`);
  console.log(
    `Tables unchanged after audit: anchors=${anchorSnapshot === JSON.stringify(ANCHOR_LIGHTNESS)} ` +
      `thresholds=${thresholdSnapshot === JSON.stringify(POSITION_THRESHOLDS)} ` +
      `shades=${shadesSnapshot === JSON.stringify(SHADES)}`,
  );
}

exhaustiveItem();
monotonicityItem();
inputDomainItem();
tableIntegrityItem();
productDataItem();
performanceItem();
purityItem();
