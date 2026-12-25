import { describe, expect, it } from 'vitest';
import { generateAdaptiveHarmony } from '../../src/index';

const relativeLuminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
};

describe('yellow hue shift', () => {
  it('turns dark yellow shades warm instead of olive', () => {
    const { shades } = generateAdaptiveHarmony({ primary: '#FFFF00' });
    expect(shades[50]).toBe('#FFFF00');
    expect(shades[500]).toBe('#A99600');
    expect(shades[900]).toBe('#332000');
  });

  it('leaves non-yellow colors unchanged', () => {
    const { shades } = generateAdaptiveHarmony({ primary: '#3B82F6' });
    expect(shades[900]).toBe('#00215A');
  });
});

describe('contrast guarantee', () => {
  it.each(['#068316', '#0FA340', '#FFFF00', '#3B82F6', '#000000', '#FFFFFF'])(
    '700 on 50 and 800 on 100 pass 4.5:1 for %s',
    (primary) => {
      const { shades } = generateAdaptiveHarmony({ primary });
      expect(contrast(shades[700], shades[50])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(shades[800], shades[100])).toBeGreaterThanOrEqual(4.5);
    },
  );
});
