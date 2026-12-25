import type { PrimaryAnalysis } from '../../src/adaptive-harmony/analyze-primary';
import { analyzePrimary } from '../../src/adaptive-harmony/analyze-primary';
import type { Shade } from '../../src/adaptive-harmony/constants';
import { generateShades } from '../../src/adaptive-harmony/shade-generation';
import type { ShadeScale } from '../../src/adaptive-harmony/shade-generation';
import { getShadePosition } from '../../src/adaptive-harmony/shade-position';
import { parseHex } from '../../src/core/color-parser';
import type { ParsedHex } from '../../src/core/color-types';

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

export function hexByte(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, '0');
}

export interface Case {
  hex: string;
  parsed: ParsedHex;
  analysis: PrimaryAnalysis;
  slot: Shade;
  scale: ShadeScale;
}

export function buildCase(hex: string): Case | undefined {
  const parsed = parseHex(hex);
  if (!parsed.ok) return undefined;
  const analysis = analyzePrimary(parsed.value);
  const slot = getShadePosition(analysis.oklch.l);
  const scale = generateShades(parsed.value, analysis, slot);
  return { hex: parsed.value.normalized, parsed: parsed.value, analysis, slot, scale };
}

/** Uniform histogram over [0, max] used for exact-ish streaming quantiles. */
export class Histogram {
  readonly bins: Uint32Array;
  readonly max: number;
  readonly binWidth: number;
  count = 0;
  min = Number.POSITIVE_INFINITY;
  maxValue = 0;
  overflow = 0;

  constructor(max: number, binCount: number) {
    this.max = max;
    this.binWidth = max / binCount;
    this.bins = new Uint32Array(binCount);
  }

  add(value: number): void {
    if (!Number.isFinite(value)) return;
    this.count += 1;
    if (value < this.min) this.min = value;
    if (value > this.maxValue) this.maxValue = value;
    // Uint32Array caps at 4,294,967,295; 184M outputs per distribution is safe.
    const index = Math.floor(value / this.binWidth);
    if (index >= this.bins.length) this.overflow += 1;
    else this.bins[index] = (this.bins[index] ?? 0) + 1;
  }

  quantile(p: number): number {
    if (this.count === 0) return Number.NaN;
    const target = Math.max(1, Math.ceil(p * this.count));
    let cumulative = 0;
    for (let i = 0; i < this.bins.length; i += 1) {
      cumulative += this.bins[i] ?? 0;
      if (cumulative >= target) {
        return i === 0 ? 0 : (i + 0.5) * this.binWidth;
      }
    }
    return this.maxValue;
  }
}

export class TopK<T> {
  private readonly items: T[] = [];
  constructor(
    private readonly limit: number,
    private readonly compare: (a: T, b: T) => number,
  ) {}

  add(item: T): void {
    if (this.items.length < this.limit) {
      this.items.push(item);
      this.items.sort(this.compare);
      return;
    }
    const last = this.items[this.limit - 1];
    if (last !== undefined && this.compare(item, last) < 0) {
      this.items[this.limit - 1] = item;
      this.items.sort(this.compare);
    }
  }

  values(): T[] {
    return this.items;
  }
}

export function printProgress(done: number, total: number, startMs: number): void {
  const elapsed = (performance.now() - startMs) / 1000;
  const pct = ((done / total) * 100).toFixed(1);
  console.log(`  progress ${done.toLocaleString('en-US')}/${total.toLocaleString('en-US')} (${pct}%) elapsed=${elapsed.toFixed(1)}s`);
}
